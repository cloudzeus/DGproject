/**
 * Μετρικές της 15ήμερης αναφοράς έργου.
 *
 * Καθαρές συναρτήσεις: καμία Prisma, κανένα `new Date()` χωρίς όρισμα — το
 * «τώρα» έρχεται πάντα από την είσοδο, ώστε τα tests να είναι ντετερμινιστικά.
 *
 * Ορισμοί (σχεδίαση 2026-12-09):
 * - Χρόνος υλοποίησης / επίλυσης / αναμονής: ΗΜΕΡΟΛΟΓΙΑΚΕΣ ημέρες.
 * - Χρόνος απόκρισης: ΕΡΓΑΣΙΜΟΣ χρόνος (Δευ–Παρ 09:00–18:30).
 * - Σε αναμονή: όλα τα αναπάντητα προς πελάτη, ακόμη κι έξω από το παράθυρο.
 */
import { businessMsBetween } from '@/lib/business-hours'
import { mean, median } from '@/lib/reports/shared'

export const WINDOW_DAYS = 15

/**
 * Πόσο πίσω μπορεί να έχει ανοίξει μια εργασία για να μετρήσει ως έργο του
 * 15ημέρου. Χωρίς αυτό το όριο, οι εργασίες που καταγράφηκαν με τη σύσταση
 * του έργου και έμειναν ανοιχτές όσο ο πελάτης δεν χρησιμοποιούσε το σύστημα
 * εμφανίζονται ως «ολοκληρώθηκαν τώρα», με χρόνο υλοποίησης μηνών.
 */
export const ORIGIN_DAYS = 30

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
/** Μία εργάσιμη ημέρα: 09:00–18:30. */
const WORK_DAY_MS = 9.5 * HOUR_MS

export type FortnightInput = {
  now: Date
  tasks: {
    id: string
    title: string
    visibility: 'internal' | 'shared'
    createdAt: Date
    completedAt: Date | null
    status: string
  }[]
  tickets: {
    code: string
    subject: string
    createdAt: Date
    status: string
    resolvedAt: Date | null
    mergedIntoId: string | null
    firstHumanActionAt: Date | null
  }[]
  questions: {
    id: string
    question: string
    createdAt: Date
    answeredAt: Date | null
    askedByName: string
    askedToName: string
    askedToIsCustomer: boolean
    taskTitle: string | null
    taskIsInternal: boolean
  }[]
}

export type Bucket = { label: string; count: number }

export type ResponseStats = {
  count: number
  averageMs: number | null
  medianMs: number | null
  buckets: Bucket[]
  /** Πόσα δεν έχουν καθόλου απόκριση — δεν μπαίνουν στον μέσο όρο. */
  withoutResponse: number
}

export type CompletedTask = { title: string; completedAt: Date; leadDays: number }
export type TicketRow = {
  code: string
  subject: string
  createdAt: Date
  statusLabel: string
  statusKind: 'recv' | 'prog' | 'wait' | 'ok'
  resolveDays: number | null
}
export type WaitingRow = {
  question: string
  askedByName: string
  askedToName: string
  waitingDays: number
  /** null όταν η εργασία που μπλοκάρει είναι εσωτερική — ο τίτλος δεν φεύγει. */
  blockingTask: string | null
}

export type FortnightMetrics = {
  from: Date
  to: Date
  completed: CompletedTask[]
  completedCount: number
  averageLeadDays: number | null
  /** Πιο αντιπροσωπευτικός από τον μέσο όρο: μία παλιά εργασία δεν τον μετακινεί. */
  medianLeadDays: number | null
  dailyFlow: { label: string; opened: number; closed: number }[]
  leadBuckets: Bucket[]
  tickets: TicketRow[]
  newTickets: number
  resolvedTickets: number
  /** Από τα νέα tickets του διαστήματος, πόσα έχουν ήδη κλείσει. */
  resolvedOfNew: number
  ticketStatusCounts: Bucket[]
  ticketResolveBuckets: Bucket[]
  team: ResponseStats
  customer: ResponseStats
  waiting: WaitingRow[]
  waitingCount: number
  waitingByRecipient: { name: string; count: number; averageDays: number }[]
  answeredByRecipient: { name: string; answered: number; waiting: number }[]
}

const round1 = (n: number): number => Math.round(n * 10) / 10
const nullableRound1 = (n: number | null): number | null => (n === null ? null : round1(n))
const calendarDays = (from: Date, to: Date): number =>
  Math.max(0, (to.getTime() - from.getTime()) / DAY_MS)

/** Κατανομή τιμών σε καλάθια με ανώτατα όρια· το τελευταίο είναι ανοιχτό. */
function bucketize(values: number[], labels: string[], limits: number[]): Bucket[] {
  const counts = labels.map(() => 0)
  for (const v of values) {
    const i = limits.findIndex((limit) => v < limit)
    counts[i === -1 ? labels.length - 1 : i] += 1
  }
  return labels.map((label, i) => ({ label, count: counts[i] }))
}

function responseStats(
  durations: number[],
  withoutResponse: number,
  labels: string[],
  limits: number[],
): ResponseStats {
  return {
    count: durations.length,
    averageMs: mean(durations),
    medianMs: median(durations),
    buckets: bucketize(durations, labels, limits),
    withoutResponse,
  }
}

const TICKET_STATUS: Record<string, { label: string; kind: TicketRow['statusKind'] }> = {
  new: { label: 'Παραλήφθηκε', kind: 'recv' },
  analyzing: { label: 'Παραλήφθηκε', kind: 'recv' },
  triaged: { label: 'Παραλήφθηκε', kind: 'recv' },
  converted: { label: 'Σε εξέλιξη', kind: 'prog' },
  needs_info: { label: 'Αναμονή διευκρίνισης', kind: 'wait' },
  resolved: { label: 'Επιλύθηκε', kind: 'ok' },
  closed: { label: 'Επιλύθηκε', kind: 'ok' },
}

/** Καταστάσεις που δεν φτάνουν ποτέ στον πελάτη: spam και διπλότυπα. */
const HIDDEN_TICKET_STATUS = new Set(['rejected', 'merged'])

export function buildFortnightMetrics(input: FortnightInput): FortnightMetrics {
  const to = input.now
  const from = new Date(to.getTime() - WINDOW_DAYS * DAY_MS)
  const inWindow = (d: Date | null): boolean =>
    d !== null && d.getTime() >= from.getTime() && d.getTime() <= to.getTime()

  // ── Εργασίες ────────────────────────────────────────────────────────
  const originFrom = new Date(to.getTime() - ORIGIN_DAYS * DAY_MS)
  const shared = input.tasks.filter(
    (t) => t.visibility === 'shared' && t.createdAt.getTime() >= originFrom.getTime(),
  )
  const completedTasks = shared.filter((t) => t.status === 'done' && inWindow(t.completedAt))

  const completed: CompletedTask[] = completedTasks
    .map((t) => ({
      title: t.title,
      completedAt: t.completedAt as Date,
      leadDays: round1(calendarDays(t.createdAt, t.completedAt as Date)),
    }))
    .sort((a, b) => a.completedAt.getTime() - b.completedAt.getTime())

  const rawLeads = completedTasks.map((t) => calendarDays(t.createdAt, t.completedAt as Date))

  // ── Ροή ανά εργάσιμη ημέρα ──────────────────────────────────────────
  const dailyFlow: FortnightMetrics['dailyFlow'] = []
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const lastDay = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

  while (cursor.getTime() <= lastDay.getTime()) {
    const weekday = cursor.getDay()
    if (weekday !== 0 && weekday !== 6) {
      const d = new Date(cursor)
      dailyFlow.push({
        label: `${d.getDate()}/${d.getMonth() + 1}`,
        opened: shared.filter((t) => inWindow(t.createdAt) && sameDay(t.createdAt, d)).length,
        closed: completedTasks.filter((t) => sameDay(t.completedAt as Date, d)).length,
      })
    }
    cursor.setDate(cursor.getDate() + 1)
  }

  // ── Tickets ─────────────────────────────────────────────────────────
  const visibleTickets = input.tickets
    .filter((t) => !HIDDEN_TICKET_STATUS.has(t.status) && t.mergedIntoId === null)
    .filter((t) => inWindow(t.createdAt) || inWindow(t.resolvedAt))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())

  const tickets: TicketRow[] = visibleTickets.map((t) => {
    const status = TICKET_STATUS[t.status] ?? { label: 'Παραλήφθηκε', kind: 'recv' as const }
    return {
      code: t.code,
      subject: t.subject,
      createdAt: t.createdAt,
      statusLabel: status.label,
      statusKind: status.kind,
      resolveDays: t.resolvedAt ? round1(calendarDays(t.createdAt, t.resolvedAt)) : null,
    }
  })

  const statusOrder = ['Επιλύθηκε', 'Σε εξέλιξη', 'Αναμονή διευκρίνισης', 'Παραλήφθηκε']
  const ticketStatusCounts = statusOrder
    .map((label) => ({ label, count: tickets.filter((t) => t.statusLabel === label).length }))
    .filter((b) => b.count > 0)

  const resolveDays = visibleTickets
    .filter((t) => inWindow(t.resolvedAt))
    .map((t) => calendarDays(t.createdAt, t.resolvedAt as Date))

  // Δύο διαφορετικοί πληθυσμοί: «επιλύθηκαν» μετράει και παλιά tickets που
  // έκλεισαν τώρα, ενώ «νέα» μόνο όσα άνοιξαν στο διάστημα. Για τη φράση
  // «X από τα Y που ανοίξατε» χρειάζεται η τομή, αλλιώς το X ξεπερνά το Y.
  const newTickets = visibleTickets.filter((t) => inWindow(t.createdAt))
  const resolvedOfNew = newTickets.filter((t) => t.resolvedAt !== null).length

  // ── Απόκριση ομάδας: έως την πρώτη ΑΝΘΡΩΠΙΝΗ ενέργεια ───────────────
  const teamDurations = visibleTickets
    .filter((t) => t.firstHumanActionAt !== null)
    .map((t) => businessMsBetween(t.createdAt, t.firstHumanActionAt as Date))
  const teamWithout = visibleTickets.filter((t) => t.firstHumanActionAt === null).length

  // ── Απόκριση πελάτη ─────────────────────────────────────────────────
  const customerQuestions = input.questions.filter((q) => q.askedToIsCustomer)
  // Οι χρόνοι απόκρισης περιγράφουν το διάστημα, όπως και της ομάδας: μια
  // παλιά αργοπορία δεν βαραίνει για πάντα. Τα αναπάντητα, αντίθετα,
  // εμφανίζονται όλα — εκκρεμούν ανεξάρτητα από το πότε τέθηκαν.
  const answered = customerQuestions.filter((q) => inWindow(q.answeredAt))
  const unanswered = customerQuestions.filter((q) => q.answeredAt === null)
  const customerDurations = answered.map((q) =>
    businessMsBetween(q.createdAt, q.answeredAt as Date),
  )

  const waiting: WaitingRow[] = unanswered
    .map((q) => ({
      question: q.question,
      askedByName: q.askedByName,
      askedToName: q.askedToName,
      waitingDays: Math.floor(calendarDays(q.createdAt, to)),
      blockingTask: q.taskIsInternal ? null : q.taskTitle,
    }))
    .sort((a, b) => b.waitingDays - a.waitingDays)

  const recipients = [...new Set(customerQuestions.map((q) => q.askedToName))]
  const waitingByRecipient = recipients
    .map((name) => {
      const rows = waiting.filter((w) => w.askedToName === name)
      return {
        name,
        count: rows.length,
        averageDays: round1(mean(rows.map((r) => r.waitingDays)) ?? 0),
      }
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || b.averageDays - a.averageDays)

  const answeredByRecipient = recipients
    .map((name) => ({
      name,
      answered: answered.filter((q) => q.askedToName === name).length,
      waiting: waiting.filter((w) => w.askedToName === name).length,
    }))
    .sort((a, b) => b.waiting - a.waiting || b.answered - a.answered)

  return {
    from,
    to,
    completed,
    completedCount: completed.length,
    averageLeadDays: nullableRound1(mean(rawLeads)),
    medianLeadDays: nullableRound1(median(rawLeads)),
    dailyFlow,
    leadBuckets: bucketize(
      rawLeads,
      ['ίδια ημέρα', '1–3 ημέρες', '3–7 ημέρες', '> 7 ημέρες'],
      [1, 3.000001, 7.000001],
    ),
    tickets,
    newTickets: newTickets.length,
    resolvedOfNew,
    resolvedTickets: resolveDays.length,
    ticketStatusCounts,
    ticketResolveBuckets: bucketize(
      resolveDays,
      ['< 1 ημέρα', '1–2 ημέρες', '2–5 ημέρες', '> 5 ημέρες'],
      [1, 2.000001, 5.000001],
    ),
    team: responseStats(teamDurations, teamWithout,
      ['< 2 ώρες', '2–8 ώρες', '8–24 ώρες', '> 24 ώρες'],
      [2 * HOUR_MS, 8 * HOUR_MS, 24 * HOUR_MS]),
    customer: responseStats(customerDurations, unanswered.length,
      ['< 4 ώρες', 'ίδια ημέρα', '1–3 ημέρες', '> 3 ημέρες'],
      [4 * HOUR_MS, WORK_DAY_MS + 1, 3 * WORK_DAY_MS + 1]),
    waiting,
    waitingCount: waiting.length,
    waitingByRecipient,
    answeredByRecipient,
  }
}
