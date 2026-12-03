import assert from 'node:assert/strict'
import test from 'node:test'
import { clarificationMessages } from '../clarification-prompt'
import { maskPII } from '../mask'

test('task clarification sends all three BOX NOW requests verbatim as the only user message', () => {
  const draft = [
    'Ζητήστε από το BOX NOW:',
    'Να ενεργοποιήσουν τον λογαριασμό API για το Partner ID 20113 (τώρα απαντά 403).',
    'Να επιβεβαιώσουν τη διεύθυνση του API παραγωγής για την Ελλάδα. Χρησιμοποιούμε το api-production.boxnow.gr, που δεν αναφέρεται στο ελληνικό εγχειρίδιο.',
    'Να δηλώσουν την αποθήκη από την οποία θα παραλαμβάνουν τα δέματα.',
  ].join('\n')
  const messages = clarificationMessages(maskPII(draft))
  assert.deepEqual(messages.map(m => m.role), ['system', 'user'])
  assert.equal(messages[1].content, draft)
})
