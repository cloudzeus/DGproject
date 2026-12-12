import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ESCALATE_AFTER_REMINDERS,
  MAX_REMINDERS,
  businessDaysBetween,
  isEscalation,
  shouldRemind,
} from '../question-reminders'

// Δευτέρα 30/11/2026 10:00 — όλες οι ημερομηνίες του αρχείου πατούν πάνω της.
const MON = new Date('2026-11-30T10:00:00.000Z')
const d = (days: number, from: Date = MON) => new Date(from.getTime() + days * 86_400_000)

const q = (over: Partial<Parameters<typeof shouldRemind>[0]> = {}) => ({
  createdAt: MON,
  answeredAt: null,
  lastReminderAt: null,
  reminderCount: 0,
  ...over,
})

test('business days skip the weekend', () => {
  assert.equal(businessDaysBetween(MON, MON), 0)
  assert.equal(businessDaysBetween(MON, d(1)), 1) // Τρίτη
  assert.equal(businessDaysBetween(MON, d(4)), 4) // Παρασκευή
  assert.equal(businessDaysBetween(MON, d(6)), 4) // Κυριακή — το ΣΚ δεν μετράει
  assert.equal(businessDaysBetween(MON, d(7)), 5) // Δευτέρα
  assert.equal(businessDaysBetween(d(1), MON), 0) // ανάποδα: ποτέ αρνητικό
})

test('περιμένει 2 εργάσιμες πριν την πρώτη υπενθύμιση', () => {
  assert.equal(shouldRemind(q(), d(1)), false)
  assert.equal(shouldRemind(q(), d(2)), true)
})

test('το Σαββατοκύριακο δεν φέρνει υπενθύμιση νωρίτερα', () => {
  const friday = new Date('2026-12-04T10:00:00.000Z') // Παρασκευή
  // Σάββατο + Κυριακή: καμία εργάσιμη, άρα τίποτα μέχρι την Τρίτη.
  assert.equal(shouldRemind(q({ createdAt: friday }), d(2, friday)), false)
  assert.equal(shouldRemind(q({ createdAt: friday }), d(3, friday)), false)
  assert.equal(shouldRemind(q({ createdAt: friday }), d(4, friday)), true)
})

test('το ρολόι ξαναρχίζει από την τελευταία υπενθύμιση', () => {
  const sent = q({ lastReminderAt: d(2), reminderCount: 1 })
  assert.equal(shouldRemind(sent, d(3)), false)
  assert.equal(shouldRemind(sent, d(4)), true)
})

test('απαντημένο ερώτημα δεν ξαναενοχλεί', () => {
  assert.equal(shouldRemind(q({ answeredAt: d(1) }), d(10)), false)
})

test('σταματά στο όριο υπενθυμίσεων', () => {
  assert.equal(shouldRemind(q({ reminderCount: MAX_REMINDERS - 1, lastReminderAt: MON }), d(5)), true)
  assert.equal(shouldRemind(q({ reminderCount: MAX_REMINDERS, lastReminderAt: MON }), d(30)), false)
})

test('από τη δεύτερη σταλμένη υπενθύμιση και πάνω ανεβαίνει στην ομάδα', () => {
  assert.equal(isEscalation(0), false)
  assert.equal(isEscalation(ESCALATE_AFTER_REMINDERS - 1), false)
  assert.equal(isEscalation(ESCALATE_AFTER_REMINDERS), true)
})
