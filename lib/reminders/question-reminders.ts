import { prisma } from '@/lib/prisma'
import { createNotifications } from '@/lib/notifications'
import { sendTrackedEmail } from '@/lib/email-tracking'
import { emailLayout, quote, appUrl, formatGreekDateTime } from '@/lib/email-templates'
import { defaultFriendlyReminderMessage } from './policy'

/**
 * Αυτόματες υπενθυμίσεις για αναπάντητα ερωτήματα (CustomerQuestion + TaskQuestion).
 *
 * Κανόνας: 2 εργάσιμες χωρίς απάντηση → υπενθύμιση. Το ρολόι ξεκινά από την
 * τελευταία υπενθύμιση, αλλιώς από τη δημιουργία. Μέχρι 3 υπενθυμίσεις· από την
 * 3η και πάνω το ερώτημα ανεβαίνει (escalation) στον υπεύθυνο του έργου και σε
 * όποιον ρώτησε, γιατί πλέον δεν είναι θέμα υπενθύμισης αλλά απόφασης.
 */
export const REMIND_AFTER_BUSINESS_DAYS = 2
export const MAX_REMINDERS = 3
/** Από πόσες σταλμένες υπενθυμίσεις και πάνω η επόμενη ειδοποιεί και την ομάδα. */
export const ESCALATE_AFTER_REMINDERS = 2

/** Ακέραιες εργάσιμες (Δευ–Παρ) που μεσολάβησαν. Αργίες δεν λαμβάνονται υπόψη. */
export function businessDaysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime()
  if (ms <= 0) return 0
  const DAY = 86_400_000
  let days = 0
  // Μετράμε ολοκληρωμένα 24ωρα και κρατάμε μόνο όσα κλείνουν σε εργάσιμη.
  for (let i = 1; i * DAY <= ms; i++) {
    const day = new Date(from.getTime() + i * DAY).getDay()
    if (day !== 0 && day !== 6) days++
  }
  return days
}

export type RemindableQuestion = {
  createdAt: Date
  answeredAt: Date | null
  lastReminderAt: Date | null
  reminderCount: number
}

export function shouldRemind(q: RemindableQuestion, now: Date = new Date()): boolean {
  if (q.answeredAt) return false
  if (q.reminderCount >= MAX_REMINDERS) return false
  const anchor = q.lastReminderAt ?? q.createdAt
  return businessDaysBetween(anchor, now) >= REMIND_AFTER_BUSINESS_DAYS
}

/** Η υπενθύμιση που φεύγει τώρα ειδοποιεί και την ομάδα; */
export function isEscalation(reminderCount: number): boolean {
  return reminderCount >= ESCALATE_AFTER_REMINDERS
}

function reminderEmail(params: {
  recipientName: string
  projectName: string
  projectColor: string | null
  title: string
  question: string
  askedAt: Date
  link: string
  waitingNote: string
}) {
  return emailLayout({
    recipientName: params.recipientName,
    header: {
      kicker: { text: 'Φιλική υπενθύμιση', tone: 'info' },
      eyebrow: { text: params.projectName, color: params.projectColor ?? undefined },
      title: params.title,
    },
    body: `
      <p style="font-size:14px;line-height:1.6;">${defaultFriendlyReminderMessage('clarification')}</p>
      ${quote({ body: params.question, tone: 'info' })}
      <p style="font-size:12px;color:#616161;">Στάλθηκε ${formatGreekDateTime(params.askedAt)} · ${params.waitingNote}</p>`,
    actions: [{ label: 'Απάντηση', url: appUrl(params.link), variant: 'primary' }],
  })
}

function waitingNote(createdAt: Date, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 86_400_000))
  if (days === 0) return 'εκκρεμεί από σήμερα'
  return `εκκρεμεί ${days} ${days === 1 ? 'ημέρα' : 'ημέρες'}`
}

async function escalate(params: {
  recipients: string[]
  title: string
  message: string
  link: string
}) {
  const seen = new Set<string>()
  const targets = params.recipients.filter((id) => id && !seen.has(id) && seen.add(id))
  if (targets.length === 0) return
  await createNotifications(
    targets.map((userId) => ({
      userId,
      title: params.title,
      message: params.message,
      type: 'question' as const,
      link: params.link,
    })),
  )
}

/** Στέλνει την υπενθύμιση ενός ερωτήματος πύλης και ενημερώνει τους μετρητές. */
export async function sendCustomerQuestionReminder(questionId: string, now: Date = new Date()): Promise<boolean> {
  const q = await prisma.customerQuestion.findUnique({
    where: { id: questionId },
    select: {
      id: true,
      projectId: true,
      question: true,
      createdAt: true,
      answeredAt: true,
      lastReminderAt: true,
      reminderCount: true,
      askedById: true,
      askedTo: { select: { id: true, name: true, email: true } },
      project: { select: { name: true, color: true, ownerId: true } },
    },
  })
  if (!q || q.answeredAt) return false

  const link = `/portal/projects/${q.projectId}?tab=questions`
  await prisma.customerQuestion.update({
    where: { id: q.id },
    data: { reminderCount: { increment: 1 }, lastReminderAt: now },
  })
  await createNotifications([
    {
      userId: q.askedTo.id,
      title: 'Φιλική υπενθύμιση — ζητείται απάντηση',
      message: `Η ομάδα του έργου ${q.project.name} περιμένει την απάντησή σας.`,
      type: 'question',
      link,
    },
  ])
  if (q.askedTo.email) {
    try {
      await sendTrackedEmail({
        to: q.askedTo.email,
        subject: `[${q.project.name}] Υπενθύμιση: ερώτημα της ομάδας`,
        html: reminderEmail({
          recipientName: q.askedTo.name ?? q.askedTo.email,
          projectName: q.project.name,
          projectColor: q.project.color,
          title: 'Περιμένουμε την απάντησή σας',
          question: q.question,
          askedAt: q.createdAt,
          link,
          waitingNote: waitingNote(q.createdAt, now),
        }),
        projectId: q.projectId,
        userId: q.askedById,
        note: 'customer-question-reminder',
        bodyPreview: q.question,
      })
    } catch (e) {
      console.warn('[question reminder email] failed', e)
    }
  }
  if (isEscalation(q.reminderCount)) {
    await escalate({
      recipients: [q.project.ownerId, q.askedById],
      title: 'Ερώτημα χωρίς απάντηση μετά από υπενθυμίσεις',
      message: `${q.askedTo.name ?? q.askedTo.email} δεν έχει απαντήσει στο έργο ${q.project.name} — χρειάζεται δική μας ενέργεια.`,
      link: `/projects/${q.projectId}?tab=questions`,
    })
  }
  return true
}

/** Ίδιος κανόνας για ερώτημα πάνω σε εργασία. */
export async function sendTaskQuestionReminder(questionId: string, now: Date = new Date()): Promise<boolean> {
  const q = await prisma.taskQuestion.findUnique({
    where: { id: questionId },
    select: {
      id: true,
      question: true,
      createdAt: true,
      answeredAt: true,
      lastReminderAt: true,
      reminderCount: true,
      askedById: true,
      askedTo: { select: { id: true, name: true, email: true } },
      task: {
        select: {
          id: true,
          title: true,
          projectId: true,
          project: { select: { name: true, color: true, ownerId: true } },
        },
      },
    },
  })
  if (!q || q.answeredAt) return false

  const link = '/questions'
  await prisma.taskQuestion.update({
    where: { id: q.id },
    data: { reminderCount: { increment: 1 }, lastReminderAt: now },
  })
  await createNotifications([
    {
      userId: q.askedTo.id,
      title: 'Φιλική υπενθύμιση — ζητείται απάντηση',
      message: `Εκκρεμεί η απάντησή σου στην εργασία "${q.task.title}" του έργου ${q.task.project.name}.`,
      type: 'question',
      link,
    },
  ])
  if (q.askedTo.email) {
    try {
      await sendTrackedEmail({
        to: q.askedTo.email,
        subject: `[${q.task.project.name}] Υπενθύμιση: ${q.task.title}`,
        html: reminderEmail({
          recipientName: q.askedTo.name ?? q.askedTo.email,
          projectName: q.task.project.name,
          projectColor: q.task.project.color,
          title: q.task.title,
          question: q.question,
          askedAt: q.createdAt,
          link,
          waitingNote: waitingNote(q.createdAt, now),
        }),
        projectId: q.task.projectId,
        userId: q.askedById,
        note: 'task-question-reminder',
        bodyPreview: q.question,
      })
    } catch (e) {
      console.warn('[question reminder email] failed', e)
    }
  }
  if (isEscalation(q.reminderCount)) {
    await escalate({
      recipients: [q.task.project.ownerId, q.askedById],
      title: 'Ερώτημα χωρίς απάντηση μετά από υπενθυμίσεις',
      message: `${q.askedTo.name ?? q.askedTo.email} δεν έχει απαντήσει στην εργασία "${q.task.title}" — χρειάζεται δική μας ενέργεια.`,
      link: `/projects/${q.task.projectId}`,
    })
  }
  return true
}

export type ReminderSweepResult = {
  customerQuestions: number
  taskQuestions: number
  escalations: number
}

/**
 * Σαρώνει ό,τι είναι αναπάντητο και στέλνει όσες υπενθυμίσεις οφείλονται.
 * Δεν πετάει: μια αποτυχία σε ένα ερώτημα δεν σταματά τα υπόλοιπα.
 */
export async function runQuestionReminders(now: Date = new Date()): Promise<ReminderSweepResult> {
  const result: ReminderSweepResult = { customerQuestions: 0, taskQuestions: 0, escalations: 0 }
  const where = { answeredAt: null, reminderCount: { lt: MAX_REMINDERS } }
  const select = { id: true, createdAt: true, answeredAt: true, lastReminderAt: true, reminderCount: true }

  const [customer, task] = await Promise.all([
    prisma.customerQuestion.findMany({ where, select, orderBy: { createdAt: 'asc' }, take: 200 }),
    prisma.taskQuestion.findMany({ where, select, orderBy: { createdAt: 'asc' }, take: 200 }),
  ])

  for (const q of customer) {
    if (!shouldRemind(q, now)) continue
    try {
      if (await sendCustomerQuestionReminder(q.id, now)) {
        result.customerQuestions++
        if (isEscalation(q.reminderCount)) result.escalations++
      }
    } catch (e) {
      console.warn('[question reminders] customer question failed', q.id, e)
    }
  }
  for (const q of task) {
    if (!shouldRemind(q, now)) continue
    try {
      if (await sendTaskQuestionReminder(q.id, now)) {
        result.taskQuestions++
        if (isEscalation(q.reminderCount)) result.escalations++
      }
    } catch (e) {
      console.warn('[question reminders] task question failed', q.id, e)
    }
  }
  return result
}
