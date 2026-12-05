import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAcceptanceSnapshot, diffAgainstSnapshot, hashSnapshot } from '../snapshot'
import type { SnapshotInput } from '../snapshot'
import type { ModuleItems } from '../readiness'

const TAKEN_AT = new Date('2026-12-05T10:00:00Z')

function input(partial: Partial<SnapshotInput['items']>, price: number | null = null): SnapshotInput {
  return {
    module: { code: 'REQ-001', title: 'Παραγγελίες' },
    items: { tasks: [], tickets: [], questions: [], meetings: [], ...partial },
    takenAt: TAKEN_AT,
    price,
  }
}

test('shared items appear with their titles', () => {
  const snapshot = buildAcceptanceSnapshot(
    input({
      tasks: [{ id: 't1', title: 'Οθόνη παραγγελιών', status: 'done', visibility: 'shared' }],
      tickets: [{ id: 'k1', code: 'TKT-1', subject: 'Λάθος σύνολο', status: 'closed' }],
      questions: [{ id: 'q1', question: 'Ποιο ΑΦΜ;', answer: '123456789' }],
      meetings: [
        { id: 'm1', subject: 'Εκπαίδευση χρηστών', kind: 'training', startedAt: TAKEN_AT, publishedToPortal: true },
      ],
    }),
  )
  assert.deepEqual(snapshot.tasks, [{ id: 't1', title: 'Οθόνη παραγγελιών', status: 'done' }])
  assert.equal(snapshot.tickets[0].subject, 'Λάθος σύνολο')
  assert.equal(snapshot.questions[0].answer, '123456789')
  assert.equal(snapshot.meetings[0].subject, 'Εκπαίδευση χρηστών')
  assert.equal(snapshot.moduleTitle, 'Παραγγελίες')
  assert.equal(snapshot.takenAt, TAKEN_AT.toISOString())
})

test('internal items are counted but never named', () => {
  const snapshot = buildAcceptanceSnapshot(
    input({
      tasks: [
        { id: 't1', title: 'Οθόνη παραγγελιών', status: 'done', visibility: 'shared' },
        { id: 't2', title: 'ΕΣΩΤΕΡΙΚΟ refactor', status: 'done', visibility: 'internal' },
        { id: 't3', title: 'ΕΣΩΤΕΡΙΚΟ cleanup', status: 'done', visibility: 'internal' },
      ],
      meetings: [
        { id: 'm1', subject: 'ΕΣΩΤΕΡΙΚΗ σύσκεψη', kind: 'meeting', startedAt: TAKEN_AT, publishedToPortal: false },
      ],
    }),
  )
  assert.equal(snapshot.tasks.length, 1)
  assert.equal(snapshot.internalCounts.tasks, 2)
  assert.equal(snapshot.internalCounts.meetings, 1)

  const serialized = JSON.stringify(snapshot)
  assert.equal(serialized.includes('ΕΣΩΤΕΡΙΚΟ'), false, 'no internal task title leaks')
  assert.equal(serialized.includes('ΕΣΩΤΕΡΙΚΗ'), false, 'no unpublished meeting subject leaks')
})

test('price is recorded as net EUR with vat excluded, or null', () => {
  assert.equal(buildAcceptanceSnapshot(input({})).price, null)
  assert.deepEqual(buildAcceptanceSnapshot(input({}, 1250.5)).price, {
    amount: '1250.50',
    currency: 'EUR',
    vat: 'excluded',
  })
})

test('hash is stable across key order and unstable across content', () => {
  const a = buildAcceptanceSnapshot(input({ tasks: [{ id: 't1', title: 'Α', status: 'done', visibility: 'shared' }] }))
  const b = buildAcceptanceSnapshot(input({ tasks: [{ id: 't1', title: 'Α', status: 'done', visibility: 'shared' }] }))
  assert.equal(hashSnapshot(a), hashSnapshot(b))

  // Ίδιο περιεχόμενο, αντίστροφη σειρά κλειδιών στο αντικείμενο.
  const reordered = Object.fromEntries(Object.entries(a).reverse()) as typeof a
  assert.notDeepEqual(Object.keys(reordered), Object.keys(a), 'the key order really differs')
  assert.equal(hashSnapshot(reordered), hashSnapshot(a))

  const changed = buildAcceptanceSnapshot(
    input({ tasks: [{ id: 't1', title: 'Β', status: 'done', visibility: 'shared' }] }),
  )
  assert.notEqual(hashSnapshot(changed), hashSnapshot(a))
})

test('hash is a 64-char hex sha256', () => {
  assert.match(hashSnapshot(buildAcceptanceSnapshot(input({}))), /^[0-9a-f]{64}$/)
})

const accepted = buildAcceptanceSnapshot(
  input({
    tasks: [{ id: 't1', title: 'Οθόνη παραγγελιών', status: 'done', visibility: 'shared' }],
    tickets: [{ id: 'k1', code: 'TKT-1', subject: 'Λάθος σύνολο', status: 'closed' }],
    questions: [{ id: 'q1', question: 'Ποιο ΑΦΜ;', answer: '123456789' }],
  }),
)

function current(partial: Partial<ModuleItems>): ModuleItems {
  return {
    tasks: [{ id: 't1', title: 'Οθόνη παραγγελιών', status: 'done' }],
    tickets: [{ id: 'k1', status: 'closed', convertedTaskId: null }],
    questions: [{ id: 'q1', answeredAt: new Date('2026-12-01') }],
    meetings: [],
    ...partial,
  }
}

test('diff is empty when nothing changed', () => {
  assert.deepEqual(diffAgainstSnapshot(accepted, current({})), [])
})

test('diff reports a task that left done after the snapshot', () => {
  const lines = diffAgainstSnapshot(
    accepted,
    current({ tasks: [{ id: 't1', title: 'Οθόνη παραγγελιών', status: 'in_progress' }] }),
  )
  assert.equal(lines.length, 1)
  assert.match(lines[0], /Οθόνη παραγγελιών/)
})

test('diff reports a reopened ticket', () => {
  const lines = diffAgainstSnapshot(
    accepted,
    current({ tickets: [{ id: 'k1', status: 'new', convertedTaskId: null }] }),
  )
  assert.equal(lines.length, 1)
  assert.match(lines[0], /TKT-1/)
})

test('diff reports an answer that was cleared after the snapshot', () => {
  const lines = diffAgainstSnapshot(accepted, current({ questions: [{ id: 'q1', answeredAt: null }] }))
  assert.equal(lines.length, 1)
  assert.match(lines[0], /ερώτημα/)
})

test('diff reports an item removed from the module after the snapshot', () => {
  const lines = diffAgainstSnapshot(accepted, current({ tasks: [] }))
  assert.equal(lines.length, 1)
  assert.match(lines[0], /αφαιρέθηκε/)
})

test('diff ignores items added after the snapshot', () => {
  // Προσθήκη δεν αλλοιώνει το τεκμήριο: ο πελάτης αποδέχτηκε ΑΥΤΟ που είδε.
  const lines = diffAgainstSnapshot(
    accepted,
    current({
      tasks: [
        { id: 't1', title: 'Οθόνη παραγγελιών', status: 'done' },
        { id: 't9', title: 'Νέα εργασία', status: 'todo' },
      ],
    }),
  )
  assert.deepEqual(lines, [])
})
