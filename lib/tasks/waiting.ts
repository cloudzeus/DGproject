/**
 * «Σε αναμονή πελάτη»: μια εργασία είναι μπλοκαρισμένη όσο έχει αναπάντητο
 * ερώτημα προς χρήστη-πελάτη. Δεν είναι ξεχωριστό status — προκύπτει από τα
 * ίδια τα ερωτήματα, ώστε να μη χρειάζεται ούτε νέα στήλη ούτε χειροκίνητο
 * βήμα που θα ξεχαστεί.
 *
 * Όσο κρατά η αναμονή, το ρολόι του in_progress σταματά: ο χρόνος που
 * περιμένουμε τον πελάτη δεν είναι δικός μας χρόνος υλοποίησης.
 */

export type WaitingQuestion = {
  answeredAt: Date | string | null
  createdAt: Date | string
  askedTo: { userType?: string | null }
}

export type WaitingState = {
  /** Πότε ξεκίνησε η αναμονή — το παλαιότερο αναπάντητο ερώτημα. */
  since: Date
  /** Διάρκεια αναμονής σε ms, για εμφάνιση. */
  ms: number
  /** Πόσα αναπάντητα ερωτήματα περιμένουν τον πελάτη. */
  count: number
}

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v))

/** null όταν δεν περιμένουμε τίποτα από πελάτη. */
export function waitingOnCustomer(
  questions: readonly WaitingQuestion[] | null | undefined,
  now: Date = new Date(),
): WaitingState | null {
  if (!questions?.length) return null
  const pending = questions.filter((q) => !q.answeredAt && q.askedTo?.userType === 'customer')
  if (pending.length === 0) return null
  const since = pending
    .map((q) => asDate(q.createdAt))
    .reduce((oldest, d) => (d < oldest ? d : oldest))
  return { since, ms: Math.max(0, now.getTime() - since.getTime()), count: pending.length }
}

type TimerState = {
  status: string
  inProgressStartedAt: Date | null
  inProgressAccumulatedMs: bigint | number
}

/**
 * Παύση του ρολογιού όταν η εργασία μπαίνει σε αναμονή πελάτη: διπλώνει τον
 * χρόνο που πέρασε στο accumulated και σβήνει το start. Το status μένει
 * in_progress — αλλάζει μόνο ο χρόνος που χρεώνεται σε εμάς.
 */
export function pauseTimerUpdate(
  task: TimerState,
  now: Date = new Date(),
): { inProgressStartedAt: null; inProgressAccumulatedMs: bigint } | Record<string, never> {
  if (task.status !== 'in_progress' || !task.inProgressStartedAt) return {}
  const accumulated =
    typeof task.inProgressAccumulatedMs === 'bigint'
      ? task.inProgressAccumulatedMs
      : BigInt(task.inProgressAccumulatedMs)
  const delta = Math.max(0, now.getTime() - task.inProgressStartedAt.getTime())
  return { inProgressStartedAt: null, inProgressAccumulatedMs: accumulated + BigInt(delta) }
}

/** Επανεκκίνηση όταν ήρθε η απάντηση και δεν περιμένουμε τίποτε άλλο. */
export function resumeTimerUpdate(
  task: Pick<TimerState, 'status' | 'inProgressStartedAt'>,
  now: Date = new Date(),
): { inProgressStartedAt: Date } | Record<string, never> {
  if (task.status !== 'in_progress' || task.inProgressStartedAt) return {}
  return { inProgressStartedAt: now }
}
