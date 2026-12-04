import { prisma } from '@/lib/prisma'
import { isPortalUser } from '@/lib/portal/scope'

/** Ελάχιστο διάστημα ανάμεσα σε δύο φιλικές υπενθυμίσεις, ώστε ένα διπλό κλικ να μη στέλνει δύο email. */
export const REMINDER_COOLDOWN_MS = 60 * 60 * 1000

export function canSendReminder(lastReminderAt: Date | null, now: Date = new Date()): boolean {
  return !lastReminderAt || now.getTime() - lastReminderAt.getTime() >= REMINDER_COOLDOWN_MS
}

/** Ολόκληρες ημέρες που περιμένει απάντηση ένα ερώτημα. */
export function waitingDays(createdAt: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 86_400_000))
}

/** Task που φτιάχνεται από μια απάντηση: τίτλος από το ερώτημα, περιγραφή με το πλήρες Q&A. */
export function taskFromAnswer(input: {
  question: string
  answer: string
  answeredByName: string
  answeredAt: Date
}): { title: string; description: string } {
  const firstLine = input.question.split('\n')[0].trim()
  const title = firstLine.length > 200 ? `${firstLine.slice(0, 197)}…` : firstLine
  const when = new Intl.DateTimeFormat('el-GR', { dateStyle: 'medium', timeStyle: 'short' }).format(input.answeredAt)
  return {
    title,
    description: `Ερώτημα προς τον πελάτη:\n${input.question}\n\nΑπάντηση (${input.answeredByName}, ${when}):\n${input.answer}`,
  }
}

/**
 * Οι χρήστες portal που μπορούν να λάβουν ερώτημα για το έργο: ίδιος κανόνας με
 * το `getPortalScope` — customer με εταιρία, και η εταιρία είναι ο ΠΕΛΑΤΗΣ του έργου.
 */
export async function listProjectCustomers(projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { primaryCompanyId: true },
  })
  if (!project?.primaryCompanyId) return []
  return prisma.user.findMany({
    where: { userType: 'customer', companyId: project.primaryCompanyId },
    select: { id: true, name: true, email: true },
    orderBy: [{ name: 'asc' }, { email: 'asc' }],
  })
}

export async function isProjectCustomer(projectId: string, userId: string): Promise<boolean> {
  const [project, user] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { primaryCompanyId: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { userType: true, companyId: true } }),
  ])
  return Boolean(
    project?.primaryCompanyId &&
      isPortalUser(user ?? undefined) &&
      user?.companyId === project.primaryCompanyId,
  )
}

/**
 * Τα ερωτήματα του έργου έτοιμα για το UI. Με `customerCompanyId` επιστρέφει μόνο όσα
 * πήγαν σε χρήστες αυτής της εταιρίας, χωρίς σύσκεψη και εσωτερικό task.
 */
export async function loadCustomerQuestions(projectId: string, customerCompanyId?: string) {
  const forCustomer = customerCompanyId !== undefined
  const rows = await prisma.customerQuestion.findMany({
    where: { projectId, ...(forCustomer ? { askedTo: { companyId: customerCompanyId } } : {}) },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      question: true,
      answer: true,
      createdAt: true,
      answeredAt: true,
      reminderCount: true,
      lastReminderAt: true,
      askedToId: true,
      askedTo: { select: { name: true, email: true } },
      askedBy: { select: { name: true, email: true } },
      meetingNote: { select: { subject: true } },
      task: { select: { id: true, title: true } },
    },
  })
  return rows.map((q) => ({
    id: q.id,
    question: q.question,
    answer: q.answer,
    createdAt: q.createdAt.toISOString(),
    answeredAt: q.answeredAt?.toISOString() ?? null,
    reminderCount: q.reminderCount,
    lastReminderAt: q.lastReminderAt?.toISOString() ?? null,
    askedToId: q.askedToId,
    askedToName: q.askedTo.name ?? q.askedTo.email,
    askedByName: q.askedBy.name ?? q.askedBy.email,
    meetingSubject: forCustomer ? null : q.meetingNote?.subject ?? null,
    task: forCustomer ? null : q.task,
  }))
}

export type CustomerQuestionRow = Awaited<ReturnType<typeof loadCustomerQuestions>>[number]
