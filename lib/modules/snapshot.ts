import { createHash } from 'node:crypto'
import type { ModuleItems } from './readiness'

/**
 * Το παγωμένο τεκμήριο: τι ΕΙΔΕ ο πελάτης τη στιγμή που του ζητήθηκε η αποδοχή.
 *
 * Δεν είναι καθρέφτης της ενότητας — είναι φωτογραφία. Αν η ενότητα αλλάξει μετά,
 * αυτό που αποδέχτηκε ο πελάτης παραμένει αυτό, και η απόκλιση φαίνεται με το
 * `diffAgainstSnapshot`.
 *
 * Τα εσωτερικά αντικείμενα μετρούνται χωρίς τίτλο: η εικόνα δεν ψεύδεται για το
 * μέγεθος της δουλειάς, αλλά εσωτερική διατύπωση δεν φεύγει ποτέ προς τον πελάτη.
 *
 * Τα `id` μένουν μέσα για ακριβές diff. Δεν εμφανίζονται πουθενά.
 */

export type SnapshotInput = {
  module: { code: string; title: string }
  items: {
    tasks: Array<{ id: string; title: string; status: string; visibility: string }>
    tickets: Array<{ id: string; code: string; subject: string; status: string }>
    questions: Array<{ id: string; question: string; answer: string | null }>
    meetings: Array<{
      id: string
      subject: string
      kind: string
      startedAt: Date
      publishedToPortal: boolean
    }>
  }
  takenAt: Date
  price: number | null
}

export type AcceptanceSnapshot = {
  moduleCode: string
  moduleTitle: string
  takenAt: string
  tasks: Array<{ id: string; title: string; status: string }>
  tickets: Array<{ id: string; code: string; subject: string; status: string }>
  questions: Array<{ id: string; question: string; answer: string | null }>
  meetings: Array<{ id: string; subject: string; kind: string; startedAt: string }>
  internalCounts: { tasks: number; meetings: number }
  price: { amount: string; currency: 'EUR'; vat: 'excluded' } | null
}

const CLOSED_TASK_STATUSES = new Set(['done', 'cancelled'])
const CLOSED_TICKET_STATUSES = new Set(['resolved', 'closed', 'rejected', 'merged'])

export function buildAcceptanceSnapshot(input: SnapshotInput): AcceptanceSnapshot {
  const sharedTasks = input.items.tasks.filter((task) => task.visibility === 'shared')
  const sharedMeetings = input.items.meetings.filter((meeting) => meeting.publishedToPortal)

  return {
    moduleCode: input.module.code,
    moduleTitle: input.module.title,
    takenAt: input.takenAt.toISOString(),
    tasks: sharedTasks.map((task) => ({ id: task.id, title: task.title, status: task.status })),
    tickets: input.items.tickets.map((ticket) => ({
      id: ticket.id,
      code: ticket.code,
      subject: ticket.subject,
      status: ticket.status,
    })),
    questions: input.items.questions.map((question) => ({
      id: question.id,
      question: question.question,
      answer: question.answer,
    })),
    meetings: sharedMeetings.map((meeting) => ({
      id: meeting.id,
      subject: meeting.subject,
      kind: meeting.kind,
      startedAt: meeting.startedAt.toISOString(),
    })),
    internalCounts: {
      tasks: input.items.tasks.length - sharedTasks.length,
      meetings: input.items.meetings.length - sharedMeetings.length,
    },
    price: input.price === null ? null : { amount: input.price.toFixed(2), currency: 'EUR', vat: 'excluded' },
  }
}

/** Σειριοποίηση με ταξινομημένα κλειδιά, ώστε το hash να μην εξαρτάται από σειρά. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`)
  return `{${entries.join(',')}}`
}

export function hashSnapshot(snapshot: AcceptanceSnapshot): string {
  return createHash('sha256').update(stableStringify(snapshot)).digest('hex')
}

/**
 * Τι άλλαξε ΜΕΤΑ την αποδοχή, στα αντικείμενα που ο πελάτης είχε δει.
 *
 * Προσθήκες αγνοούνται: ο πελάτης αποδέχτηκε αυτό που είδε, και νέα δουλειά
 * ανήκει στην Εκτός σύμβασης, όχι σε κλειδωμένη ενότητα.
 */
export function diffAgainstSnapshot(snapshot: AcceptanceSnapshot, items: ModuleItems): string[] {
  const lines: string[] = []

  const tasksNow = new Map(items.tasks.map((task) => [task.id, task]))
  for (const task of snapshot.tasks) {
    const now = tasksNow.get(task.id)
    if (!now) {
      lines.push(`Η εργασία «${task.title}» αφαιρέθηκε από την ενότητα`)
      continue
    }
    if (CLOSED_TASK_STATUSES.has(task.status) && !CLOSED_TASK_STATUSES.has(now.status)) {
      lines.push(`Η εργασία «${task.title}» δεν είναι πλέον ολοκληρωμένη`)
    }
  }

  const ticketsNow = new Map(items.tickets.map((ticket) => [ticket.id, ticket]))
  for (const ticket of snapshot.tickets) {
    const now = ticketsNow.get(ticket.id)
    if (!now) {
      lines.push(`Το αίτημα ${ticket.code} αφαιρέθηκε από την ενότητα`)
      continue
    }
    if (CLOSED_TICKET_STATUSES.has(ticket.status) && !CLOSED_TICKET_STATUSES.has(now.status)) {
      lines.push(`Το αίτημα ${ticket.code} άνοιξε ξανά`)
    }
  }

  const questionsNow = new Map(items.questions.map((question) => [question.id, question]))
  for (const question of snapshot.questions) {
    const now = questionsNow.get(question.id)
    if (!now) {
      lines.push(`Το ερώτημα «${question.question}» αφαιρέθηκε από την ενότητα`)
      continue
    }
    if (question.answer !== null && now.answeredAt === null) {
      lines.push(`Η απάντηση στο ερώτημα «${question.question}» αφαιρέθηκε`)
    }
  }

  return lines
}
