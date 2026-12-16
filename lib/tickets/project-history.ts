import { prisma } from '@/lib/prisma'
import { richTextToPlain } from '@/lib/rich-text'
import { maskPII } from '@/lib/tickets/mask'

export type TicketProjectReference = {
  originProjectId?: string | null
  task?: { projectId: string } | null
  source: { defaultProjectId: string | null }
}

/** Explicit portal origin wins; converted task and source defaults are fallbacks. */
export function resolveTicketProjectId(ticket: TicketProjectReference): string | null {
  return ticket.originProjectId ?? ticket.task?.projectId ?? ticket.source.defaultProjectId
}

/**
 * Loads project records for relevance ranking before building the AI context.
 * Vault ciphertext and secret values are excluded from the selection.
 */
export async function loadProjectHistory(projectId: string, excludeTicketId?: string) {
  const [project, tasks, tickets] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true, projectCode: true, name: true, description: true,
        technologyStack: true, status: true, startDate: true, dueDate: true,
      },
    }),
    prisma.task.findMany({
      where: { projectId, mergedIntoId: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, title: true, description: true, status: true,
        createdAt: true, updatedAt: true,
        tags: { select: { name: true } },
        comments: { orderBy: { createdAt: 'desc' }, take: 8, select: { content: true, createdAt: true } },
        questions: {
          orderBy: { createdAt: 'desc' }, take: 8,
          select: { question: true, answer: true, createdAt: true, answeredAt: true },
        },
      },
    }),
    prisma.ticket.findMany({
      where: {
        ...(excludeTicketId ? { id: { not: excludeTicketId } } : {}),
        OR: [
          { originProjectId: projectId },
          { originProjectId: null, task: { projectId } },
          { originProjectId: null, taskId: null, source: { defaultProjectId: projectId } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, code: true, subject: true, body: true, status: true, createdAt: true,
        resolutionSummary: true,
        messages: { orderBy: { createdAt: 'desc' }, take: 8, select: { direction: true, body: true, createdAt: true } },
      },
    }),
  ])

  return { project, tasks, tickets }
}

// Τα σώματα μηνυμάτων είναι πλέον HTML από τον editor· το μοντέλο θέλει κείμενο.
const text = (value: string | null, limit: number) =>
  value ? maskPII(richTextToPlain(value)).slice(0, limit) : '—'
const date = (value: Date | null) => value?.toISOString().slice(0, 10) ?? '—'

const words = (value: string) => richTextToPlain(value).toLocaleLowerCase('el').normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/ς/g, 'σ').match(/[\p{L}\p{N}]{4,}/gu) ?? []

export const ticketThreadSelect = {
  orderBy: { createdAt: 'desc' },
  take: 12,
  select: { direction: true, body: true, createdAt: true },
} as const

export function formatTicketThread(messages: readonly {
  direction: string; body: string; createdAt: Date
}[]): string {
  return [...messages].reverse().map((message) =>
    `[${date(message.createdAt)}] ${message.direction === 'outbound' ? 'Ομάδα' : 'Πελάτης'}: ${text(message.body, 900)}`,
  ).join('\n') || '—'
}

export function formatProjectHistory(
  history: Awaited<ReturnType<typeof loadProjectHistory>>,
  query: string,
  excludeTaskIds: readonly string[] = [],
): string {
  const { project, tasks, tickets } = history
  if (!project) return 'Το έργο προέλευσης δεν βρέθηκε.'

  const queryWords = new Set(words(query.slice(0, 20_000)))
  const rank = <T>(records: T[], describe: (record: T) => string, timestamp: (record: T) => Date) =>
    records.map((record) => ({
      record,
      score: new Set(words(describe(record)).filter((word) => queryWords.has(word))).size,
    })).sort((a, b) => b.score - a.score || +timestamp(b.record) - +timestamp(a.record))
      .map(({ record }) => record)

  const excluded = new Set(excludeTaskIds)
  const previousTasks = tasks.filter((task) => !excluded.has(task.id))
  const relevantTasks = rank(previousTasks, (task) => [
    task.title, task.description, ...task.tags.map((tag) => tag.name),
    ...task.comments.map((comment) => comment.content),
    ...task.questions.flatMap((question) => [question.question, question.answer]),
  ].join(' '), (task) => task.updatedAt).slice(0, 8)
  const relevantTickets = rank(tickets, (ticket) => [
    ticket.code, ticket.subject, ticket.body, ticket.resolutionSummary,
    ...ticket.messages.map((message) => message.body),
  ].join(' '), (ticket) => ticket.messages[0]?.createdAt ?? ticket.createdAt).slice(0, 8)
  const taskText = relevantTasks.map((task) => {
    const comments = task.comments.slice(0, 3).reverse().map((comment) =>
      `  - [${date(comment.createdAt)}] ${text(comment.content, 350)}`,
    ).join('\n')
    const questions = task.questions.slice(0, 3).reverse().map((question) =>
      `  - Ε: ${text(question.question, 350)}\n    Α: ${text(question.answer, 500)}${question.answer ? ` (${date(question.answeredAt)})` : ''}`,
    ).join('\n')
    return `TASK [${task.id}] «${text(task.title, 300)}» — ${task.status}, δημιουργία ${date(task.createdAt)}, ενημέρωση ${date(task.updatedAt)}
Περιγραφή: ${text(task.description, 1100)}
Tags: ${task.tags.map((tag) => text(tag.name, 100)).join(', ') || '—'}
Πρόσφατα σχόλια:\n${comments || '  —'}
Πρόσφατες ερωτήσεις/απαντήσεις:\n${questions || '  —'}`
  }).join('\n\n')

  const ticketText = relevantTickets.map((ticket) => {
    const messages = ticket.messages.slice(0, 3).reverse().map((message) =>
      `  - [${date(message.createdAt)}] ${message.direction === 'outbound' ? 'Ομάδα' : 'Πελάτης'}: ${text(message.body, 450)}`,
    ).join('\n')
    return `${ticket.code} «${text(ticket.subject, 300)}» — ${ticket.status}, ${date(ticket.createdAt)}
Αρχικό αίτημα: ${text(ticket.body, 1100)}
Καταγεγραμμένη λύση: ${text(ticket.resolutionSummary, 900)}
Πρόσφατα μηνύματα:\n${messages || '  —'}`
  }).join('\n\n')

  return `ΕΡΓΟ ΠΡΟΕΛΕΥΣΗΣ: ${project.projectCode ?? project.id} — ${text(project.name, 300)}
Κατάσταση: ${project.status} · Έναρξη: ${date(project.startDate)} · Προθεσμία: ${date(project.dueDate)}
Περιγραφή: ${text(project.description, 2500)}
Δηλωμένο stack: ${text(project.technologyStack, 4000)}

ΣΧΕΤΙΚΑ TASKS (${relevantTasks.length} από ${previousTasks.length}):
${taskText || '—'}

ΣΧΕΤΙΚΑ TICKETS (${relevantTickets.length} από ${tickets.length}):
${ticketText || '—'}`
}
