import test from 'node:test'
import assert from 'node:assert/strict'
import { pauseTimerUpdate, resumeTimerUpdate, waitingOnCustomer } from '../waiting'

const T0 = new Date('2026-12-01T10:00:00.000Z')
const at = (h: number) => new Date(T0.getTime() + h * 3_600_000)

const ask = (over: Partial<{ createdAt: Date; answeredAt: Date | null; userType: string }> = {}) => ({
  createdAt: over.createdAt ?? T0,
  answeredAt: over.answeredAt ?? null,
  askedTo: { userType: over.userType ?? 'customer' },
})

test('καμία αναμονή χωρίς ερωτήματα ή χωρίς πελάτη', () => {
  assert.equal(waitingOnCustomer([], at(5)), null)
  assert.equal(waitingOnCustomer(null, at(5)), null)
  assert.equal(waitingOnCustomer([ask({ userType: 'employee' })], at(5)), null)
  assert.equal(waitingOnCustomer([ask({ answeredAt: at(1) })], at(5)), null)
})

test('η αναμονή μετράει από το παλαιότερο αναπάντητο ερώτημα πελάτη', () => {
  const w = waitingOnCustomer(
    [ask({ createdAt: at(3) }), ask({ createdAt: at(1) }), ask({ createdAt: at(0), answeredAt: at(2) })],
    at(5),
  )
  assert.ok(w)
  assert.equal(w.count, 2)
  assert.equal(w.since.toISOString(), at(1).toISOString())
  assert.equal(w.ms, 4 * 3_600_000)
})

test('δέχεται και ημερομηνίες σε μορφή string (serialized props)', () => {
  const w = waitingOnCustomer([{ createdAt: T0.toISOString(), answeredAt: null, askedTo: { userType: 'customer' } }], at(2))
  assert.equal(w?.ms, 2 * 3_600_000)
})

test('η παύση διπλώνει τον χρόνο που πέρασε και σταματά το ρολόι', () => {
  const update = pauseTimerUpdate(
    { status: 'in_progress', inProgressStartedAt: T0, inProgressAccumulatedMs: 1_000n },
    at(2),
  )
  assert.deepEqual(update, { inProgressStartedAt: null, inProgressAccumulatedMs: 1_000n + BigInt(2 * 3_600_000) })
})

test('η παύση δεν αγγίζει εργασία που δεν τρέχει', () => {
  assert.deepEqual(pauseTimerUpdate({ status: 'review', inProgressStartedAt: T0, inProgressAccumulatedMs: 0n }, at(2)), {})
  assert.deepEqual(
    pauseTimerUpdate({ status: 'in_progress', inProgressStartedAt: null, inProgressAccumulatedMs: 5n }, at(2)),
    {},
  )
})

test('η επανεκκίνηση ξαναβάζει μπρος μόνο σταματημένο ρολόι in_progress', () => {
  assert.deepEqual(resumeTimerUpdate({ status: 'in_progress', inProgressStartedAt: null }, at(3)), {
    inProgressStartedAt: at(3),
  })
  assert.deepEqual(resumeTimerUpdate({ status: 'in_progress', inProgressStartedAt: T0 }, at(3)), {})
  assert.deepEqual(resumeTimerUpdate({ status: 'todo', inProgressStartedAt: null }, at(3)), {})
})

test('παύση και επανεκκίνηση δεν χρεώνουν τον χρόνο αναμονής', () => {
  const paused = pauseTimerUpdate({ status: 'in_progress', inProgressStartedAt: T0, inProgressAccumulatedMs: 0n }, at(1))
  assert.ok('inProgressAccumulatedMs' in paused)
  // 4 ώρες αναμονή πελάτη, μετά 2 ώρες δουλειά → 3 ώρες συνολικά, όχι 7.
  const resumed = resumeTimerUpdate({ status: 'in_progress', inProgressStartedAt: null }, at(5))
  assert.ok('inProgressStartedAt' in resumed)
  const finalAccumulated =
    paused.inProgressAccumulatedMs + BigInt(at(7).getTime() - resumed.inProgressStartedAt.getTime())
  assert.equal(finalAccumulated, BigInt(3 * 3_600_000))
})
