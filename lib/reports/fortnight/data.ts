/**
 * Φόρτωση των δεδομένων της 15ήμερης αναφοράς.
 *
 * Μόνο ανάγνωση και καμία λογική: ό,τι αποφασίζεται (παράθυρο, ορατότητα,
 * εξαιρέσεις καταστάσεων) ζει στο metrics.ts, ώστε να ελέγχεται με tests
 * χωρίς βάση.
 */
import { prisma } from '@/lib/prisma'
import { WINDOW_DAYS, type FortnightInput } from './metrics'

export type FortnightProject = { id: string; name: string; code: string | null }

/** Πόσο πίσω φορτώνονται εργασίες: το παράθυρο συν περιθώριο για τον χρόνο υλοποίησης. */
const LOOKBACK_DAYS = WINDOW_DAYS + 90

const earliest = (...dates: (Date | null | undefined)[]): Date | null => {
  const valid = dates.filter((d): d is Date => d instanceof Date)
  if (valid.length === 0) return null
  return valid.reduce((oldest, d) => (d < oldest ? d : oldest))
}

export async function loadFortnightData(
  projectId: string,
  now: Date = new Date(),
): Promise<{ project: FortnightProject; input: FortnightInput } | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, projectCode: true },
  })
  if (!project) return null

  const from = new Date(now.getTime() - WINDOW_DAYS * 86_400_000)
  const lookback = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000)

  const tasks = await prisma.task.findMany({
    where: {
      projectId,
      mergedIntoId: null,
      OR: [{ createdAt: { gte: lookback } }, { completedAt: { gte: from } }],
    },
    select: {
      id: true,
      title: true,
      visibility: true,
      createdAt: true,
      completedAt: true,
      status: true,
    },
  })

  // Ένα ticket ανήκει στο έργο είτε ανοίχτηκε από οθόνη του έργου, είτε
  // μετατράπηκε σε εργασία του.
  const ticketRows = await prisma.ticket.findMany({
    where: {
      OR: [{ originProjectId: projectId }, { task: { projectId } }],
      // Το metrics δέχεται και ticket που άνοιξε παλιά αλλά έκλεισε μέσα στο
      // διάστημα· χωρίς το δεύτερο σκέλος δεν θα έφτανε ποτέ εκεί.
      AND: [{ OR: [{ createdAt: { gte: lookback } }, { resolvedAt: { gte: from } }] }],
    },
    select: {
      code: true,
      subject: true,
      createdAt: true,
      status: true,
      resolvedAt: true,
      mergedIntoId: true,
      events: {
        where: { actorId: { not: null } },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { createdAt: true },
      },
      messages: {
        where: { direction: 'outbound' },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { createdAt: true },
      },
    },
  })

  const tickets: FortnightInput['tickets'] = ticketRows.map((t) => ({
    code: t.code,
    subject: t.subject,
    createdAt: t.createdAt,
    status: t.status,
    resolvedAt: t.resolvedAt,
    mergedIntoId: t.mergedIntoId,
    // Πρώτη ΑΝΘΡΩΠΙΝΗ ενέργεια: γεγονός με actor (διαλογή, μετατροπή, σημείωση)
    // ή γραπτή απάντηση. Τα αυτόματα γεγονότα έχουν actorId = null και δεν
    // μετρούν — αλλιώς ο χρόνος απόκρισης θα έδειχνε δευτερόλεπτα.
    firstHumanActionAt: earliest(t.events[0]?.createdAt, t.messages[0]?.createdAt),
  }))

  const [taskQuestions, customerQuestions] = await Promise.all([
    prisma.taskQuestion.findMany({
      // Τα αναπάντητα όλα· τα απαντημένα μόνο του διαστήματος, όπως τα μετρά
      // το metrics — αλλιώς φορτώνεται όλο το ιστορικό του έργου σε κάθε κλικ.
      where: { task: { projectId }, OR: [{ answeredAt: null }, { answeredAt: { gte: from } }] },
      select: {
        id: true,
        question: true,
        createdAt: true,
        answeredAt: true,
        askedBy: { select: { name: true, email: true } },
        askedTo: { select: { name: true, email: true, userType: true } },
        task: { select: { title: true, visibility: true } },
      },
    }),
    prisma.customerQuestion.findMany({
      where: { projectId, OR: [{ answeredAt: null }, { answeredAt: { gte: from } }] },
      select: {
        id: true,
        question: true,
        createdAt: true,
        answeredAt: true,
        askedBy: { select: { name: true, email: true } },
        askedTo: { select: { name: true, email: true, userType: true } },
        task: { select: { title: true, visibility: true } },
      },
    }),
  ])

  // Το User.name είναι προαιρετικό. Σε έγγραφο που φεύγει στον πελάτη δεν
  // τυπώνεται ποτέ ολόκληρη εσωτερική διεύθυνση: κρατάμε μόνο το όνομα
  // χρήστη πριν το @.
  const displayName = (u: { name: string | null; email: string }): string =>
    u.name?.trim() || u.email.split('@')[0]

  const questions: FortnightInput['questions'] = [...taskQuestions, ...customerQuestions].map((q) => ({
    id: q.id,
    question: q.question,
    createdAt: q.createdAt,
    answeredAt: q.answeredAt,
    askedByName: displayName(q.askedBy),
    askedToName: displayName(q.askedTo),
    askedToIsCustomer: q.askedTo.userType === 'customer',
    taskTitle: q.task?.title ?? null,
    taskIsInternal: q.task?.visibility === 'internal',
  }))

  return {
    project: { id: project.id, name: project.name, code: project.projectCode },
    input: { now, tasks, tickets, questions },
  }
}
