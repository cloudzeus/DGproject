import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFortnightMetrics, type FortnightInput } from '../metrics'

const H = 3_600_000
const D = 86_400_000

/** Τρίτη 8/12/2026 12:00 — το παράθυρο πιάνει από Δευτέρα 23/11 12:00. */
const NOW = new Date(2026, 11, 8, 12, 0)
const day = (d: number, h = 12) => new Date(2026, 11, d, h, 0)
const nov = (d: number, h = 12) => new Date(2026, 10, d, h, 0)

const input = (over: Partial<FortnightInput> = {}): FortnightInput => ({
  now: NOW,
  tasks: [],
  tickets: [],
  questions: [],
  ...over,
})

const task = (o: Partial<FortnightInput['tasks'][number]> = {}) => ({
  id: o.id ?? 't1',
  title: o.title ?? 'Εργασία',
  visibility: o.visibility ?? ('shared' as const),
  createdAt: o.createdAt ?? day(1),
  completedAt: o.completedAt === undefined ? day(2) : o.completedAt,
  status: o.status ?? 'done',
})

const ticket = (o: Partial<FortnightInput['tickets'][number]> = {}) => ({
  code: o.code ?? 'TKT-1',
  subject: o.subject ?? 'Θέμα',
  createdAt: o.createdAt ?? day(1),
  status: o.status ?? 'resolved',
  resolvedAt: o.resolvedAt === undefined ? day(2) : o.resolvedAt,
  mergedIntoId: o.mergedIntoId ?? null,
  firstHumanActionAt: o.firstHumanActionAt === undefined ? day(1, 14) : o.firstHumanActionAt,
})

const question = (o: Partial<FortnightInput['questions'][number]> = {}) => ({
  id: o.id ?? 'q1',
  question: o.question ?? 'Ερώτημα;',
  createdAt: o.createdAt ?? day(1),
  answeredAt: o.answeredAt === undefined ? null : o.answeredAt,
  askedByName: o.askedByName ?? 'Σ. Λιόντου',
  askedToName: o.askedToName ?? 'κ. Παπαδόπουλος',
  askedToIsCustomer: o.askedToIsCustomer ?? true,
  taskTitle: o.taskTitle === undefined ? 'Εργασία' : o.taskTitle,
  taskIsInternal: o.taskIsInternal ?? false,
})

test('ολοκληρωμένες: μόνο done, μόνο shared, μόνο μέσα στο παράθυρο', () => {
  const m = buildFortnightMetrics(input({
    tasks: [
      task({ id: 'a', title: 'Μέσα', completedAt: day(1) }),
      task({ id: 'b', title: 'Εσωτερική', visibility: 'internal', completedAt: day(1) }),
      task({ id: 'c', title: 'Ανοιχτή', status: 'in_progress', completedAt: null }),
      task({ id: 'd', title: 'Παλιά', completedAt: nov(20) }),
      task({ id: 'e', title: 'Ακυρωμένη', status: 'cancelled', completedAt: day(2) }),
    ],
  }))
  assert.deepEqual(m.completed.map((t) => t.title), ['Μέσα'])
  assert.equal(m.completedCount, 1)
})

test('χρόνος υλοποίησης σε ημερολογιακές ημέρες και κατανομή στα 4 καλάθια', () => {
  const done = day(8, 10)
  const m = buildFortnightMetrics(input({
    tasks: [
      task({ id: '1', createdAt: new Date(done.getTime() - 0.5 * D), completedAt: done }),
      task({ id: '2', createdAt: new Date(done.getTime() - 2 * D), completedAt: done }),
      task({ id: '3', createdAt: new Date(done.getTime() - 5 * D), completedAt: done }),
      task({ id: '4', createdAt: new Date(done.getTime() - 10 * D), completedAt: done }),
    ],
  }))
  assert.deepEqual(m.leadBuckets.map((b) => b.label),
    ['ίδια ημέρα', '1–3 ημέρες', '3–7 ημέρες', '> 7 ημέρες'])
  assert.deepEqual(m.leadBuckets.map((b) => b.count), [1, 1, 1, 1])
  assert.equal(m.averageLeadDays, 4.4)
})

test('tickets: εξαιρούνται rejected και merged· οι καταστάσεις διαλογής γίνονται «Παραλήφθηκε»', () => {
  const m = buildFortnightMetrics(input({
    tickets: [
      ticket({ code: 'T1', status: 'new', createdAt: day(1), resolvedAt: null }),
      ticket({ code: 'T2', status: 'triaged', createdAt: day(2), resolvedAt: null }),
      ticket({ code: 'T3', status: 'rejected', createdAt: day(3) }),
      ticket({ code: 'T4', status: 'resolved', createdAt: day(4), mergedIntoId: 'T5' }),
      ticket({ code: 'T5', status: 'resolved', createdAt: day(5), resolvedAt: day(6) }),
    ],
  }))
  assert.deepEqual(m.tickets.map((t) => t.code), ['T1', 'T2', 'T5'])
  assert.deepEqual(m.tickets.map((t) => t.statusLabel),
    ['Παραλήφθηκε', 'Παραλήφθηκε', 'Επιλύθηκε'])
  assert.equal(m.newTickets, 3)
  assert.equal(m.resolvedTickets, 1)
})

test('απόκριση ομάδας: εργάσιμος χρόνος έως firstHumanActionAt', () => {
  // Δευτέρα 30/11 17:00 → Τρίτη 1/12 10:00 = 1,5h + 1h εργάσιμες
  const m = buildFortnightMetrics(input({
    tickets: [ticket({ createdAt: nov(30, 17), firstHumanActionAt: day(1, 10) })],
  }))
  assert.equal(m.team.count, 1)
  assert.equal(m.team.averageMs, 2.5 * H)
  assert.equal(m.team.medianMs, 2.5 * H)
})

test('ticket χωρίς ανθρώπινη ενέργεια δεν μολύνει τον μέσο όρο', () => {
  const m = buildFortnightMetrics(input({
    tickets: [
      ticket({ code: 'A', createdAt: nov(30, 17), firstHumanActionAt: day(1, 10) }),
      ticket({ code: 'B', createdAt: day(2), firstHumanActionAt: null }),
    ],
  }))
  assert.equal(m.team.count, 1)
  assert.equal(m.team.withoutResponse, 1)
  assert.ok(Number.isFinite(m.team.averageMs))
  assert.equal(m.team.averageMs, 2.5 * H)
})

test('απόκριση πελάτη: μόνο ερωτήματα προς πελάτη, μόνο απαντημένα', () => {
  const m = buildFortnightMetrics(input({
    questions: [
      question({ id: 'a', createdAt: day(1, 10), answeredAt: day(1, 13) }),
      question({ id: 'b', askedToIsCustomer: false, createdAt: day(1, 10), answeredAt: day(1, 13) }),
      question({ id: 'c', answeredAt: null }),
    ],
  }))
  assert.equal(m.customer.count, 1)
  assert.equal(m.customer.averageMs, 3 * H)
})

test('σε αναμονή: όλα τα αναπάντητα προς πελάτη, ακόμη κι έξω από το παράθυρο', () => {
  const m = buildFortnightMetrics(input({
    questions: [
      question({ id: 'old', createdAt: nov(1), answeredAt: null }),
      question({ id: 'internal', askedToIsCustomer: false, answeredAt: null }),
      question({ id: 'answered', answeredAt: day(2) }),
    ],
  }))
  assert.equal(m.waitingCount, 1)
  assert.equal(m.waiting[0].waitingDays, 37)
  assert.deepEqual(m.waitingByRecipient,
    [{ name: 'κ. Παπαδόπουλος', count: 1, averageDays: 37 }])
})

test('ερώτημα σε εσωτερική εργασία: μπαίνει, αλλά blockingTask είναι null', () => {
  const m = buildFortnightMetrics(input({
    questions: [question({ taskTitle: 'ΜΥΣΤΙΚΟ ΕΣΩΤΕΡΙΚΟ', taskIsInternal: true })],
  }))
  assert.equal(m.waitingCount, 1)
  assert.equal(m.waiting[0].blockingTask, null)
  assert.ok(!JSON.stringify(m).includes('ΜΥΣΤΙΚΟ'))
})

test('κενή είσοδος δεν παράγει NaN ούτε Infinity', () => {
  const m = buildFortnightMetrics(input())
  assert.equal(m.averageLeadDays, null)
  assert.equal(m.team.averageMs, null)
  assert.equal(m.customer.medianMs, null)
  assert.deepEqual(m.leadBuckets.map((b) => b.count), [0, 0, 0, 0])
  assert.equal(m.dailyFlow.length, 12)
  assert.ok(!JSON.stringify(m).includes('null,"count":null'))
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(m)))
})

test('διάμεσος χρόνος υλοποίησης, ανθεκτικός σε παλιές εργασίες', () => {
  const done = day(8, 10)
  const lead = (d: number) => task({
    id: String(d), createdAt: new Date(done.getTime() - d * D), completedAt: done,
  })
  // Τρεις γρήγορες και μία εργασία που περίμενε σχεδόν έναν μήνα: ο μέσος όρος
  // εκτοξεύεται, ο διάμεσος μένει αντιπροσωπευτικός.
  const m = buildFortnightMetrics(input({ tasks: [lead(0), lead(1), lead(2), lead(25)] }))
  assert.equal(m.medianLeadDays, 1.5)
  assert.equal(m.averageLeadDays, 7)
})

test('χωρίς ολοκληρωμένες, ο διάμεσος είναι null', () => {
  assert.equal(buildFortnightMetrics(input()).medianLeadDays, null)
})

test('εργασία που άνοιξε πριν από τον τελευταίο μήνα δεν μετριέται ως ολοκληρωμένη', () => {
  // Οι εργασίες της αρχικής πρότασης έμειναν ανοιχτές όσο ο πελάτης δεν
  // χρησιμοποιούσε το σύστημα· αν κλείσουν τώρα, δεν είναι έργο του 15ημέρου.
  const m = buildFortnightMetrics(input({
    tasks: [
      task({ id: 'old', title: 'Αρχική καταγραφή', createdAt: new Date(NOW.getTime() - 120 * D), completedAt: day(5) }),
      task({ id: 'new', title: 'Αίτημα του 15ημέρου', createdAt: day(1), completedAt: day(5) }),
    ],
  }))
  assert.equal(m.completedCount, 1)
  assert.equal(m.completed[0].title, 'Αίτημα του 15ημέρου')
  assert.equal(m.medianLeadDays, 4)
})

test('το όριο προέλευσης είναι ο ένας μήνας', () => {
  const justInside = new Date(NOW.getTime() - 29 * D)
  const m = buildFortnightMetrics(input({
    tasks: [task({ id: 'edge', createdAt: justInside, completedAt: day(5) })],
  }))
  assert.equal(m.completedCount, 1)
})

test('«επιλύθηκαν από τα νέα» δεν ξεπερνά ποτέ τα νέα', () => {
  const m = buildFortnightMetrics(input({
    tickets: [
      // Παλιό ticket που έκλεισε τώρα: μετράει στα επιλυμένα, όχι στα νέα.
      ticket({ code: 'T1', createdAt: new Date(NOW.getTime() - 60 * D), resolvedAt: day(5), status: 'resolved' }),
      ticket({ code: 'T2', createdAt: day(2), resolvedAt: day(4), status: 'resolved' }),
    ],
  }))
  assert.equal(m.newTickets, 1)
  assert.equal(m.resolvedTickets, 2)
  assert.equal(m.resolvedOfNew, 1)
})

test('οι χρόνοι απόκρισης πελάτη αφορούν μόνο το διάστημα', () => {
  const m = buildFortnightMetrics(input({
    questions: [
      // Απαντήθηκε πριν από μήνες: δεν περιγράφει το 15ήμερο.
      question({ id: 'old', createdAt: new Date(NOW.getTime() - 90 * D), answeredAt: new Date(NOW.getTime() - 89 * D) }),
      question({ id: 'now', createdAt: day(4, 10), answeredAt: day(4, 12) }),
    ],
  }))
  assert.equal(m.customer.count, 1)
})

test('αναπάντητα ερωτήματα εμφανίζονται όσο παλιά κι αν είναι', () => {
  const m = buildFortnightMetrics(input({
    questions: [question({ id: 'old', createdAt: new Date(NOW.getTime() - 90 * D), answeredAt: null })],
  }))
  assert.equal(m.waitingCount, 1)
})
