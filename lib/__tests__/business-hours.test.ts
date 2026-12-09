import test from 'node:test'
import assert from 'node:assert/strict'
import { businessMsBetween } from '../business-hours'

// Δευτέρα 30/11/2026, Παρασκευή 4/12, Σάββατο 5/12, Δευτέρα 7/12 — τοπική ώρα.
const mon = (h: number, m = 0) => new Date(2026, 10, 30, h, m)
const fri = (h: number, m = 0) => new Date(2026, 11, 4, h, m)
const sat = (h: number, m = 0) => new Date(2026, 11, 5, h, m)
const nextMon = (h: number, m = 0) => new Date(2026, 11, 7, h, m)

const H = 3_600_000

test('ίδια μέρα μέσα στο ωράριο', () => {
  assert.equal(businessMsBetween(mon(10), mon(12, 30)), 2.5 * H)
})

test('πριν την έναρξη και μετά τη λήξη κόβονται', () => {
  assert.equal(businessMsBetween(mon(7), mon(20)), 9.5 * H)
})

test('το Σαββατοκύριακο δεν μετράει', () => {
  assert.equal(businessMsBetween(fri(17), nextMon(10)), 2.5 * H)
})

test('ολόκληρο Σαββατοκύριακο είναι μηδέν', () => {
  assert.equal(businessMsBetween(sat(9), sat(18)), 0)
})

test('αντίστροφο ή μηδενικό διάστημα είναι μηδέν', () => {
  assert.equal(businessMsBetween(mon(12), mon(10)), 0)
  assert.equal(businessMsBetween(mon(12), mon(12)), 0)
})

test('πολλές εργάσιμες ημέρες αθροίζονται', () => {
  assert.equal(businessMsBetween(mon(9), fri(18, 30)), 5 * 9.5 * H)
})
