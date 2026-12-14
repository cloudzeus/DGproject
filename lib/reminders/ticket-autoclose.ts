import { prisma } from '@/lib/prisma'
import { reporterRecipients, sendTicketAutoCloseNoticeEmail } from '@/lib/tickets/emails'
import { businessDaysBetween } from './question-reminders'

/**
 * Αυτόματο κλείσιμο tickets που ολοκληρώθηκαν αλλά ο πελάτης δεν επιβεβαίωσε.
 *
 * Κανόνας: 2 εργάσιμες μετά την ολοκλήρωση χωρίς κίνηση του πελάτη → email
 * «θα κλείσει μόνο του». 3 εργάσιμες μετά το email χωρίς κίνηση → το ticket
 * κλείνει ως ολοκληρωμένο. Αν ο πελάτης απαντήσει, το ρολόι σταματά και το
 * ticket μένει στην ομάδα. Αν επιβεβαιώσει από τη σελίδα /t/{token}, κλείνει αμέσως.
 *
 * Η κατάσταση ζει σε TicketEvent (autoclose_notice, reporter_replied), όχι σε νέα πεδία.
 */
export const NOTICE_AFTER_BUSINESS_DAYS = 2
export const CLOSE_AFTER_NOTICE_BUSINESS_DAYS = 3

export type AutoCloseState = { resolvedAt: Date | null; noticeAt: Date | null; reporterActedAt: Date | null }

/** Τι πρέπει να γίνει τώρα για ένα ολοκληρωμένο ticket. Μετρούν μόνο κινήσεις μετά την ολοκλήρωση. */
export function autoCloseStep(t: AutoCloseState, now: Date = new Date()): 'notice' | 'close' | null {
  if (!t.resolvedAt) return null
  if (t.reporterActedAt && t.reporterActedAt > t.resolvedAt) return null
  const noticeAt = t.noticeAt && t.noticeAt > t.resolvedAt ? t.noticeAt : null
  if (!noticeAt) return businessDaysBetween(t.resolvedAt, now) >= NOTICE_AFTER_BUSINESS_DAYS ? 'notice' : null
  return businessDaysBetween(noticeAt, now) >= CLOSE_AFTER_NOTICE_BUSINESS_DAYS ? 'close' : null
}

/** Η ημέρα που κλείνει μόνο του: n εργάσιμες μετά το `from`. */
export function addBusinessDays(from: Date, n: number): Date {
  const d = new Date(from)
  while (n > 0) {
    d.setDate(d.getDate() + 1)
    if (d.getDay() !== 0 && d.getDay() !== 6) n--
  }
  return d
}

const latest = (events: { type: string; createdAt: Date }[], type: string) =>
  events.filter((e) => e.type === type).reduce<Date | null>((max, e) => (!max || e.createdAt > max ? e.createdAt : max), null)

export type AutoCloseResult = { notices: number; closed: number }

export async function runTicketAutoClose(now: Date = new Date()): Promise<AutoCloseResult> {
  const result: AutoCloseResult = { notices: 0, closed: 0 }
  const tickets = await prisma.ticket.findMany({
    where: { status: 'resolved', resolvedAt: { not: null } },
    select: {
      id: true, code: true, resolvedAt: true,
      events: { where: { type: { in: ['autoclose_notice', 'reporter_replied'] } }, select: { type: true, createdAt: true } },
    },
    orderBy: { resolvedAt: 'asc' },
    take: 200,
  })

  for (const t of tickets) {
    const step = autoCloseStep(
      { resolvedAt: t.resolvedAt, noticeAt: latest(t.events, 'autoclose_notice'), reporterActedAt: latest(t.events, 'reporter_replied') },
      now,
    )
    try {
      if (step === 'notice') {
        const closesOn = addBusinessDays(now, CLOSE_AFTER_NOTICE_BUSINESS_DAYS)
        let sent = false
        for (const r of await reporterRecipients(t.id)) {
          if ((await sendTicketAutoCloseNoticeEmail({ ...r, resolvedAt: t.resolvedAt!, closesOn })).ok) sent = true
        }
        // Χωρίς email που έφυγε δεν ξεκινά το ρολόι: κανένα ticket δεν κλείνει χωρίς προειδοποίηση.
        if (!sent) continue
        await prisma.ticketEvent.create({
          data: { ticketId: t.id, type: 'autoclose_notice', payload: JSON.stringify({ closesOn: closesOn.toISOString() }) },
        })
        result.notices++
      } else if (step === 'close') {
        // updateMany με φίλτρο status: αν στο μεταξύ άλλαξε κάτι, δεν το πειράζουμε.
        const done = await prisma.ticket.updateMany({ where: { id: t.id, status: 'resolved' }, data: { status: 'closed' } })
        if (!done.count) continue
        await prisma.ticketEvent.create({ data: { ticketId: t.id, type: 'closed', payload: JSON.stringify({ auto: true }) } })
        result.closed++
      }
    } catch (e) {
      console.warn('[ticket autoclose] failed', t.code, e)
    }
  }
  return result
}
