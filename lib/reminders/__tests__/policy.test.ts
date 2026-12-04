import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultFriendlyReminderMessage,
  friendlyReminderNotification,
  friendlyReminderSubject,
  parseFriendlyReminderKind,
  parseTicketReminderKind,
  selectFriendlyReminderRecipients,
} from '../policy'

const people = [
  { id: 'employee-1', name: 'Implementer' },
  { id: 'employee-2', name: 'Requester' },
  { id: 'employee-3', name: 'Creator' },
]

test('task reminder keeps the legacy progress default and rejects unknown kinds', () => {
  assert.equal(parseFriendlyReminderKind(undefined), 'progress')
  assert.equal(parseFriendlyReminderKind('clarification'), 'clarification')
  assert.equal(parseFriendlyReminderKind('evaluation'), 'evaluation')
  assert.equal(parseFriendlyReminderKind('customer-controlled'), null)
})

test('ticket reminder supports only response and evaluation requests', () => {
  assert.equal(parseTicketReminderKind(undefined), 'clarification')
  assert.equal(parseTicketReminderKind('evaluation'), 'evaluation')
  assert.equal(parseTicketReminderKind('progress'), null)
  assert.equal(parseTicketReminderKind('other'), null)
})

test('clarification and progress target implementers, excluding the actor and duplicates', () => {
  const result = selectFriendlyReminderRecipients({
    kind: 'clarification',
    actorId: 'employee-1',
    assignees: [people[0], people[1], people[1]],
    requesters: [people[2]],
    creator: people[2],
  })
  assert.deepEqual(result.map((person) => person.id), ['employee-2'])
})

test('evaluation targets requesters rather than implementers', () => {
  const result = selectFriendlyReminderRecipients({
    kind: 'evaluation',
    actorId: 'employee-1',
    assignees: [people[0]],
    requesters: [people[1], people[2]],
    creator: people[0],
  })
  assert.deepEqual(result.map((person) => person.id), ['employee-2', 'employee-3'])
})

test('evaluation falls back to the creator only when no requester exists', () => {
  const result = selectFriendlyReminderRecipients({
    kind: 'evaluation',
    actorId: 'employee-1',
    assignees: [people[0], people[1]],
    requesters: [],
    creator: people[2],
  })
  assert.deepEqual(result.map((person) => person.id), ['employee-3'])
})

test('an actor cannot send a reminder only to themselves', () => {
  const result = selectFriendlyReminderRecipients({
    kind: 'evaluation',
    actorId: 'employee-3',
    assignees: [],
    requesters: [],
    creator: people[2],
  })
  assert.deepEqual(result, [])
})

test('copy makes the requested response explicit', () => {
  assert.match(defaultFriendlyReminderMessage('clarification'), /απάντηση ή τη διευκρίνισή/)
  assert.match(defaultFriendlyReminderMessage('evaluation'), /αξιολόγησε το αποτέλεσμα/)
  assert.match(friendlyReminderSubject('evaluation', 'Checkout'), /Αξιολόγηση για ολοκλήρωση: Checkout/)
  assert.deepEqual(friendlyReminderNotification('evaluation'), {
    title: 'Friendly reminder — ζητείται αξιολόγηση',
    type: 'approval',
  })
})
