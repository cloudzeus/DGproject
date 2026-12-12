import test from 'node:test'
import assert from 'node:assert/strict'
import { addBusinessDays, autoCloseStep } from '../ticket-autoclose'

// Δευτέρα 30/11/2026 10:00
const MON = new Date('2026-11-30T10:00:00.000Z')
const d = (days: number) => new Date(MON.getTime() + days * 86_400_000)
const t = (over: Partial<Parameters<typeof autoCloseStep>[0]> = {}) => ({ resolvedAt: MON, noticeAt: null, reporterActedAt: null, ...over })

test('notice after 2 business days, not before', () => {
  assert.equal(autoCloseStep(t(), d(1)), null)
  assert.equal(autoCloseStep(t(), d(2)), 'notice')
  assert.equal(autoCloseStep(t({ resolvedAt: null }), d(30)), null)
})

test('close 3 business days after the notice, weekend does not count', () => {
  const notice = d(2) // Τετάρτη
  assert.equal(autoCloseStep(t({ noticeAt: notice }), d(4)), null) // Παρασκευή: 2 εργάσιμες
  assert.equal(autoCloseStep(t({ noticeAt: notice }), d(6)), null) // Κυριακή
  assert.equal(autoCloseStep(t({ noticeAt: notice }), d(7)), 'close') // Δευτέρα: 3 εργάσιμες
})

test('a customer reply after resolution stops everything', () => {
  assert.equal(autoCloseStep(t({ reporterActedAt: d(1) }), d(10)), null)
  assert.equal(autoCloseStep(t({ noticeAt: d(2), reporterActedAt: d(3) }), d(20)), null)
  // απάντηση ΠΡΙΝ την ολοκλήρωση δεν μετρά
  assert.equal(autoCloseStep(t({ reporterActedAt: d(-3) }), d(2)), 'notice')
})

test('a notice from an earlier resolution is ignored after a re-resolution', () => {
  assert.equal(autoCloseStep(t({ resolvedAt: d(10), noticeAt: d(2) }), d(11)), null)
  assert.equal(autoCloseStep(t({ resolvedAt: d(10), noticeAt: d(2) }), d(14)), 'notice')
})

test('addBusinessDays skips the weekend', () => {
  assert.equal(addBusinessDays(d(2), 3).getDay(), 1) // Τετάρτη + 3 εργάσιμες = Δευτέρα
})
