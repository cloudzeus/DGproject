import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moduleReadiness, projectCompletionGate } from '../readiness'
import type { ModuleItems } from '../readiness'

const empty: ModuleItems = { tasks: [], tickets: [], questions: [], meetings: [] }

function items(partial: Partial<ModuleItems>): ModuleItems {
  return { ...empty, ...partial }
}

test('module is ready when every linked item is closed', () => {
  const result = moduleReadiness(
    { requiresTraining: false },
    items({
      tasks: [{ id: 't1', title: 'Α', status: 'done' }],
      tickets: [{ id: 'k1', status: 'closed', convertedTaskId: null }],
      questions: [{ id: 'q1', answeredAt: new Date('2026-12-01') }],
    }),
  )
  assert.deepEqual(result, { ready: true, blockers: [] })
})

test('an empty module is ready', () => {
  assert.equal(moduleReadiness({ requiresTraining: false }, empty).ready, true)
})

test('open task, open ticket and unanswered question each produce their own blocker', () => {
  const result = moduleReadiness(
    { requiresTraining: false },
    items({
      tasks: [{ id: 't1', title: 'Α', status: 'in_progress' }],
      tickets: [{ id: 'k1', status: 'new', convertedTaskId: null }],
      questions: [{ id: 'q1', answeredAt: null }],
    }),
  )
  assert.equal(result.ready, false)
  assert.equal(result.blockers.length, 3)
})

test('blockers keep a stable order: tasks, tickets, questions, training', () => {
  const result = moduleReadiness(
    { requiresTraining: true },
    items({
      tasks: [{ id: 't1', title: 'Α', status: 'todo' }],
      tickets: [{ id: 'k1', status: 'new', convertedTaskId: null }],
      questions: [{ id: 'q1', answeredAt: null }],
    }),
  )
  assert.equal(result.blockers.length, 4)
  assert.match(result.blockers[0], /εργασί/)
  assert.match(result.blockers[1], /αιτήματα υποστήριξης/)
  assert.match(result.blockers[2], /ερωτήματα/)
  assert.match(result.blockers[3], /εκπαίδευση/)
})

test('cancelled tasks and rejected or merged tickets count as closed', () => {
  const result = moduleReadiness(
    { requiresTraining: false },
    items({
      tasks: [{ id: 't1', title: 'Α', status: 'cancelled' }],
      tickets: [
        { id: 'k1', status: 'rejected', convertedTaskId: null },
        { id: 'k2', status: 'merged', convertedTaskId: null },
        { id: 'k3', status: 'resolved', convertedTaskId: null },
      ],
    }),
  )
  assert.deepEqual(result, { ready: true, blockers: [] })
})

test('a converted ticket is judged through its task, not twice', () => {
  const ready = moduleReadiness(
    { requiresTraining: false },
    items({
      tasks: [{ id: 't1', title: 'Α', status: 'done' }],
      tickets: [{ id: 'k1', status: 'converted', convertedTaskId: 't1' }],
    }),
  )
  assert.deepEqual(ready, { ready: true, blockers: [] })

  const blocked = moduleReadiness(
    { requiresTraining: false },
    items({
      tasks: [{ id: 't1', title: 'Α', status: 'in_progress' }],
      tickets: [{ id: 'k1', status: 'converted', convertedTaskId: 't1' }],
    }),
  )
  assert.equal(blocked.blockers.length, 1, 'the open work is reported once, as a task')
})

test('a converted ticket whose task is not linked here is judged on its own status', () => {
  const result = moduleReadiness(
    { requiresTraining: false },
    items({ tickets: [{ id: 'k1', status: 'converted', convertedTaskId: 'elsewhere' }] }),
  )
  assert.equal(result.ready, false)
})

test('requiresTraining blocks until a processed training meeting is published to the portal', () => {
  const notPublished = moduleReadiness(
    { requiresTraining: true },
    items({ meetings: [{ id: 'm1', kind: 'training', processed: true, publishedToPortal: false }] }),
  )
  assert.equal(notPublished.ready, false)

  const notProcessed = moduleReadiness(
    { requiresTraining: true },
    items({ meetings: [{ id: 'm1', kind: 'training', processed: false, publishedToPortal: true }] }),
  )
  assert.equal(notProcessed.ready, false)

  const plainMeeting = moduleReadiness(
    { requiresTraining: true },
    items({ meetings: [{ id: 'm1', kind: 'meeting', processed: true, publishedToPortal: true }] }),
  )
  assert.equal(plainMeeting.ready, false, 'a discussion is not a training session')

  const done = moduleReadiness(
    { requiresTraining: true },
    items({ meetings: [{ id: 'm1', kind: 'training', processed: true, publishedToPortal: true }] }),
  )
  assert.deepEqual(done, { ready: true, blockers: [] })
})

test('requiresTraining false ignores missing training', () => {
  assert.equal(moduleReadiness({ requiresTraining: false }, empty).ready, true)
})

test('project gate needs all non-system modules accepted', () => {
  const blocked = projectCompletionGate({
    modules: [
      { title: 'Παραγγελίες', systemKind: null, acceptanceStatus: 'accepted' },
      { title: 'Τιμολόγηση', systemKind: null, acceptanceStatus: 'pending' },
    ],
    outOfContractItemCount: 0,
    unlinkedItemCount: 0,
  })
  assert.equal(blocked.ready, false)
  assert.equal(blocked.blockers.length, 1)
  assert.match(blocked.blockers[0], /Τιμολόγηση/)

  const ready = projectCompletionGate({
    modules: [{ title: 'Παραγγελίες', systemKind: null, acceptanceStatus: 'accepted' }],
    outOfContractItemCount: 0,
    unlinkedItemCount: 0,
  })
  assert.deepEqual(ready, { ready: true, blockers: [] })
})

test('project gate blocks while out-of-contract has items', () => {
  const result = projectCompletionGate({
    modules: [{ title: 'Παραγγελίες', systemKind: null, acceptanceStatus: 'accepted' }],
    outOfContractItemCount: 3,
    unlinkedItemCount: 0,
  })
  assert.equal(result.ready, false)
  assert.match(result.blockers[0], /3/)
  assert.match(result.blockers[0], /σύμβασης/)
})

test('project gate blocks while unlinked items exist', () => {
  const result = projectCompletionGate({
    modules: [{ title: 'Παραγγελίες', systemKind: null, acceptanceStatus: 'accepted' }],
    outOfContractItemCount: 0,
    unlinkedItemCount: 2,
  })
  assert.equal(result.ready, false)
  assert.match(result.blockers[0], /2/)
  assert.match(result.blockers[0], /ενότητα/)
})

test('project gate ignores the acceptance status of both system modules', () => {
  const result = projectCompletionGate({
    modules: [
      { title: 'Παραγγελίες', systemKind: null, acceptanceStatus: 'accepted' },
      { title: 'Εκτός σύμβασης', systemKind: 'out_of_contract', acceptanceStatus: 'open' },
      { title: 'Εκτός scope έργου', systemKind: 'out_of_scope', acceptanceStatus: 'open' },
    ],
    outOfContractItemCount: 0,
    unlinkedItemCount: 0,
  })
  assert.deepEqual(result, { ready: true, blockers: [] })
})

test('project gate blockers name the module, the out-of-contract count and the unlinked count', () => {
  const result = projectCompletionGate({
    modules: [{ title: 'Τιμολόγηση', systemKind: null, acceptanceStatus: 'open' }],
    outOfContractItemCount: 4,
    unlinkedItemCount: 5,
  })
  assert.equal(result.blockers.length, 3)
  assert.match(result.blockers[0], /Τιμολόγηση/)
  assert.match(result.blockers[1], /4/)
  assert.match(result.blockers[2], /5/)
})

test('a project with no modules at all is not completable', () => {
  const result = projectCompletionGate({ modules: [], outOfContractItemCount: 0, unlinkedItemCount: 0 })
  assert.equal(result.ready, false)
})
