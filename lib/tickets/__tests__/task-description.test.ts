import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTicketTaskDescription } from '../task-description'

test('η μετατροπή κρατά αυτούσια την αρχική περιγραφή του πελάτη', () => {
  const body = 'Η παραγγελία 1042 εμφανίζεται δύο φορές.\nΘέλουμε να ελεγχθεί η αρίθμηση.'
  const result = buildTicketTaskDescription({
    code: 'TKT-2026-0042',
    body,
    reporterEmail: 'customer@example.com',
    originUrl: '/portal/projects/project-1',
  })

  assert.ok(result.startsWith(body))
  assert.ok(result.includes('Από ticket TKT-2026-0042'))
  assert.ok(!result.includes('Έργο προέλευσης:'))
  assert.ok(!result.includes('πιθανές αιτίες'))
})

test('το αυθεντικό κείμενο δεν αντικαθίσταται από τεχνική ανάλυση', () => {
  const result = buildTicketTaskDescription({
    code: 'TKT-1', body: 'Ακριβές αίτημα πελάτη', reporterEmail: 'a@b.gr', originUrl: 'portal',
  })
  assert.equal(result.split('\n\n---')[0], 'Ακριβές αίτημα πελάτη')
})
