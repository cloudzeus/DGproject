import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseContractTaskPlan, validateContractTaskInput } from '../task-plan'

const validTask = {
  title: 'Υλοποίηση API',
  description: 'Ανάπτυξη, δοκιμές και παράδοση της σύνδεσης.',
  estimatedHours: 6,
  priority: 'high',
  sourceQuote: 'Η σύνδεση API περιλαμβάνεται στο εύρος.',
}

test('parses grounded tasks and normalizes hour estimates', () => {
  const tasks = parseContractTaskPlan(JSON.stringify({ tasks: [
    { ...validTask, estimatedHours: '6.25' },
    { ...validTask, title: 'x' },
    { ...validTask, title: 'Χωρίς τεκμηρίωση', sourceQuote: '' },
  ] }))
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].estimatedHours, 6.5)
  assert.equal(tasks[0].priority, 'high')
})

test('rejects an AI response without usable tasks', () => {
  assert.throws(() => parseContractTaskPlan('{"tasks":[]}'), /Δεν βρέθηκαν/)
  assert.throws(() => parseContractTaskPlan('not-json'), /έγκυρο JSON/)
})

test('validates edited browser input instead of trusting it', () => {
  assert.equal(validateContractTaskInput([validTask])[0].estimatedHours, 6)
  assert.throws(() => validateContractTaskInput([]), /Δεν επιλέχθηκαν/)
  assert.throws(() => validateContractTaskInput([{ ...validTask, estimatedHours: 0 }]), /Κάθε εργασία/)
  assert.throws(() => validateContractTaskInput([{ ...validTask, sourceQuote: '' }]), /Κάθε εργασία/)
})
