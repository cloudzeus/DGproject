import { sendEmail } from '@/lib/mailgun'
import { emailLayout, metaTable, quote, appUrl, escapeHtml } from '@/lib/email-templates'
import { richTextToHtml } from '@/lib/rich-text'

// Reporter-facing ticket emails (Greek). All senders swallow errors —
// email failure must never break the ticket pipeline (spec §9).

type TicketEmailInput = {
  to: string
  reporterName?: string | null
  code: string
  subject: string
  publicToken: string
  /** Το μέλος που πάτησε το κουμπί — υπογράφει το email που φεύγει από το κοινό mailbox. */
  senderName?: string | null
}

/** Ποιος στέλνει: το κοινό mailbox είναι ο αποστολέας, το όνομα μπαίνει στο σώμα. */
function signature(name?: string | null): string {
  if (!name) return ''
  return `<p style="font-size:13px;line-height:1.6;color:#616161;margin-top:18px;">Με εκτίμηση,<br /><strong>${escapeHtml(name)}</strong></p>`
}

/** Το όνομα του μέλους για την υπογραφή — ένα query ανά ενέργεια, όχι ανά παραλήπτη. */
export async function senderNameFor(userId: string): Promise<string | null> {
  const { prisma } = await import('@/lib/prisma')
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } })
  return user?.name ?? user?.email ?? null
}

export const TASK_REPLY_INSTRUCTIONS = 'Μπορείτε να απαντήσετε απευθείας σε αυτό το email: πατήστε «Απάντηση», γράψτε το μήνυμά σας και στείλτε το χωρίς να αλλάξετε το θέμα. Η απάντησή σας θα καταχωριστεί αυτόματα στη συγκεκριμένη εργασία και θα τη δει η ομάδα μας. Δεν χρειάζεται να συνδεθείτε στην πλατφόρμα ή να δημιουργήσετε νέο αίτημα.'

function statusUrl(publicToken: string): string {
  return appUrl(`/t/${publicToken}`)
}

async function safeSend(to: string, subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await sendEmail({ to, subject, html })
    return { ok: true }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    console.error(`[tickets] email to ${to} failed:`, error)
    return { ok: false, error }
  }
}

export async function sendTicketReceivedEmail(input: TicketEmailInput) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: {
      kicker: { text: '🎫 Νέο αίτημα υποστήριξης', tone: 'info' },
      eyebrow: { text: input.code },
      title: input.subject,
    },
    body: `
      <p style="font-size:14px;line-height:1.6;">Λάβαμε το αίτημά σας και η ομάδα μας θα το εξετάσει άμεσα. Θα σας ενημερώνουμε με email για κάθε εξέλιξη.</p>
      ${metaTable([{ label: 'Κωδικός', value: input.code }])}`,
    actions: [{ label: 'Παρακολούθηση αιτήματος', url }],
    footerNote: 'Κρατήστε αυτό το email — περιέχει τον κωδικό και τον σύνδεσμο παρακολούθησης.',
  })
  return safeSend(input.to, `[${input.code}] Λάβαμε το αίτημά σας`, html)
}

export async function sendTicketStatusEmail(
  input: TicketEmailInput & { statusLabel: string; detail?: string; resolutionTime?: string | null }
) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: {
      kicker: { text: '🔄 Ενημέρωση αιτήματος', tone: 'info' },
      eyebrow: { text: input.code },
      title: input.subject,
    },
    body: `
      <p style="font-size:14px;line-height:1.6;">Η κατάσταση του αιτήματός σας άλλαξε σε: <b>${input.statusLabel}</b>.</p>
      ${input.detail ? quote({ body: input.detail, tone: 'info' }) : ''}
      ${input.resolutionTime ? metaTable([{ label: 'Χρόνος επίλυσης', value: input.resolutionTime }]) : ''}
      ${signature(input.senderName)}`,
    actions: [{ label: 'Προβολή εξέλιξης', url }],
    footerNote: TASK_REPLY_INSTRUCTIONS,
  })
  return safeSend(input.to, `[${input.code}] ${input.statusLabel}`, html)
}

export async function sendTicketResolvedEmail(
  input: TicketEmailInput & { resolutionTime?: string | null; solution?: string | null }
) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: {
      kicker: { text: '✅ Ολοκληρώθηκε', tone: 'success' },
      eyebrow: { text: input.code },
      title: input.subject,
    },
    body: `
      <p style="font-size:14px;line-height:1.6;">Το αίτημά σας ολοκληρώθηκε. Αν το πρόβλημα επιμένει ή έχετε νέες ερωτήσεις, απαντήστε σε αυτό το email ή υποβάλετε νέο αίτημα.</p>
      ${input.solution ? quote({ body: richTextToHtml(input.solution), tone: 'success', caption: 'Η λύση', html: true }) : ''}
      ${input.resolutionTime ? metaTable([{ label: 'Χρόνος επίλυσης', value: input.resolutionTime }]) : ''}
      ${signature(input.senderName)}`,
    actions: [{ label: 'Προβολή αιτήματος', url }],
    footerNote: TASK_REPLY_INSTRUCTIONS,
  })
  return safeSend(input.to, `[${input.code}] Το αίτημά σας ολοκληρώθηκε`, html)
}

/** Προειδοποίηση πριν το αυτόματο κλείσιμο: ο πελάτης δεν επιβεβαίωσε την ολοκλήρωση. */
export async function sendTicketAutoCloseNoticeEmail(input: TicketEmailInput & { resolvedAt: Date; closesOn: Date }) {
  const url = statusUrl(input.publicToken)
  const day = new Intl.DateTimeFormat('el-GR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Athens' })
  const html = emailLayout({
    recipientName: input.reporterName,
    header: {
      kicker: { text: 'Χρειαζόμαστε την επιβεβαίωσή σας', tone: 'info' },
      eyebrow: { text: input.code },
      title: input.subject,
    },
    body: `
      <p style="font-size:14px;line-height:1.6;">Το αίτημά σας ολοκληρώθηκε την ${day.format(input.resolvedAt)} και δεν έχουμε λάβει ακόμη την επιβεβαίωσή σας.</p>
      <p style="font-size:14px;line-height:1.6;">Αν όλα είναι εντάξει, πατήστε «Επιβεβαίωση ολοκλήρωσης». Αν το πρόβλημα επιμένει, απαντήστε σε αυτό το email και το αίτημα μένει ανοιχτό.</p>
      ${metaTable([{ label: 'Κλείνει αυτόματα', value: day.format(input.closesOn) }])}
      <p style="font-size:14px;line-height:1.6;">Αν δεν λάβουμε νέα σας ως τότε, το αίτημα θα κλείσει αυτόματα ως ολοκληρωμένο.</p>`,
    actions: [{ label: 'Επιβεβαίωση ολοκλήρωσης', url }],
    footerNote: TASK_REPLY_INSTRUCTIONS,
  })
  return safeSend(input.to, `[${input.code}] Επιβεβαιώστε την ολοκλήρωση του αιτήματός σας`, html)
}

/** Reporters που πρέπει να ενημερώνονται για το ticket: ο δικός του + των merged children. */
export async function reporterRecipients(ticketId: string): Promise<TicketEmailInput[]> {
  const { prisma } = await import('@/lib/prisma')
  const primary = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { code: true, subject: true, reporterEmail: true, reporterName: true, publicToken: true },
  })
  if (!primary) return []
  const merged = await prisma.ticket.findMany({
    where: { mergedIntoId: ticketId, status: 'merged' },
    select: { code: true, subject: true, reporterEmail: true, reporterName: true, publicToken: true },
  })
  return [primary, ...merged].map((t) => ({
    to: t.reporterEmail, reporterName: t.reporterName, code: t.code, subject: t.subject, publicToken: t.publicToken,
  }))
}

export async function sendTicketClarificationEmail(input: TicketEmailInput & { question: string }) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: { kicker: { text: '💬 Χρειαζόμαστε μια διευκρίνιση', tone: 'info' }, eyebrow: { text: input.code }, title: input.subject },
    body: `
      <p style="font-size:14px;line-height:1.6;">Για να προχωρήσουμε το αίτημά σας, χρειαζόμαστε την απάντησή σας:</p>
      ${quote({ body: richTextToHtml(input.question), tone: 'info', html: true })}
      <p style="font-size:14px;line-height:1.6;">Απαντήστε από τη σελίδα παρακολούθησης — δεν χρειάζεται σύνδεση.</p>
      ${signature(input.senderName)}`,
    actions: [{ label: 'Απάντηση', url }],
  })
  return safeSend(input.to, `[${input.code}] Χρειαζόμαστε μια διευκρίνιση`, html)
}

export async function sendTicketReplyEmail(input: TicketEmailInput & { message: string }) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: { kicker: { text: '💬 Απάντηση από την ομάδα', tone: 'info' }, eyebrow: { text: input.code }, title: input.subject },
    body: `
      ${quote({ body: richTextToHtml(input.message), tone: 'info', caption: 'Μήνυμα της ομάδας', html: true })}
      <p style="font-size:14px;line-height:1.6;">Αν χρειάζεστε κάτι ακόμη, απαντήστε σε αυτό το email ή από τη σελίδα παρακολούθησης.</p>
      ${signature(input.senderName)}`,
    actions: [{ label: 'Άνοιγμα αιτήματος', url }],
    footerNote: TASK_REPLY_INSTRUCTIONS,
  })
  return safeSend(input.to, `[${input.code}] Απάντηση από την ομάδα`, html)
}

export async function sendTicketEvaluationEmail(input: TicketEmailInput & { message: string }) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: { kicker: { text: '✅ Αξιολόγηση για ολοκλήρωση', tone: 'success' }, eyebrow: { text: input.code }, title: input.subject },
    body: `
      <p style="font-size:14px;line-height:1.6;">Μια μικρή υπενθύμιση: παρακαλούμε αξιολογήστε το αποτέλεσμα και επιβεβαιώστε αν μπορούμε να ολοκληρώσουμε το αίτημα.</p>
      ${quote({ body: richTextToHtml(input.message), tone: 'success', caption: 'Μήνυμα της ομάδας', html: true })}
      <p style="font-size:14px;line-height:1.6;">Απαντήστε με την αξιολόγησή σας ή με ό,τι χρειάζεται να διορθωθεί.</p>
      ${signature(input.senderName)}`,
    actions: [{ label: 'Απάντηση και αξιολόγηση', url }],
    footerNote: TASK_REPLY_INSTRUCTIONS,
  })
  return safeSend(input.to, `[${input.code}] Αξιολόγηση για ολοκλήρωση`, html)
}

export async function sendTicketMergedEmail(input: TicketEmailInput & { primaryCode: string }) {
  const url = statusUrl(input.publicToken)
  const html = emailLayout({
    recipientName: input.reporterName,
    header: { kicker: { text: 'ℹ️ Ενημέρωση αιτήματος', tone: 'neutral' }, eyebrow: { text: input.code }, title: input.subject },
    body: `<p style="font-size:14px;line-height:1.6;">Το αίτημά σας αφορά το ίδιο θέμα με άλλο ανοιχτό αίτημα (${input.primaryCode}) και συγχωνεύθηκε με αυτό. Θα συνεχίσετε να λαμβάνετε όλες τις ενημερώσεις εξέλιξης στον ίδιο σύνδεσμο παρακολούθησης.</p>`,
    actions: [{ label: 'Παρακολούθηση', url }],
  })
  return safeSend(input.to, `[${input.code}] Το αίτημά σας συγχωνεύθηκε`, html)
}

export async function sendTicketRejectedEmail(
  input: TicketEmailInput & { reason?: string | null }
) {
  const html = emailLayout({
    recipientName: input.reporterName,
    header: {
      kicker: { text: 'ℹ️ Ενημέρωση αιτήματος', tone: 'neutral' },
      eyebrow: { text: input.code },
      title: input.subject,
    },
    body: `
      <p style="font-size:14px;line-height:1.6;">Το αίτημά σας δεν μπορεί να προχωρήσει στην παρούσα μορφή.</p>
      ${input.reason ? quote({ body: richTextToHtml(input.reason), tone: 'warning', caption: 'Αιτιολογία', html: true }) : ''}
      <p style="font-size:14px;line-height:1.6;">Αν πιστεύετε ότι πρόκειται για λάθος, υποβάλετε νέο αίτημα με περισσότερες λεπτομέρειες.</p>`,
  })
  return safeSend(input.to, `[${input.code}] Ενημέρωση για το αίτημά σας`, html)
}
