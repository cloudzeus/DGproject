import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canSendReminder, taskFromAnswer, waitingDays } from '../customer-questions'

test('reminder cooldown blocks a second reminder within the hour', () => {
  const now = new Date('2026-12-04T10:00:00Z')
  assert.equal(canSendReminder(null, now), true)
  assert.equal(canSendReminder(new Date('2026-12-04T09:30:00Z'), now), false)
  assert.equal(canSendReminder(new Date('2026-12-04T09:00:00Z'), now), true)
})

test('waitingDays counts whole days and never goes negative', () => {
  const now = new Date('2026-12-04T10:00:00Z')
  assert.equal(waitingDays(new Date('2026-11-28T10:15:00Z'), now), 5)
  assert.equal(waitingDays(new Date('2026-12-05T10:00:00Z'), now), 0)
})

test('taskFromAnswer titles from the first question line and keeps the full Q&A', () => {
  const t = taskFromAnswer({
    question: 'Ποιος εγκρίνει τα κείμενα;\nΑφορά τις κατηγορίες.',
    answer: 'Η Μαρία από το marketing.',
    answeredByName: 'Μ. Γεωργίου',
    answeredAt: new Date('2026-12-02T11:10:00Z'),
  })
  assert.equal(t.title, 'Ποιος εγκρίνει τα κείμενα;')
  assert.match(t.description, /Αφορά τις κατηγορίες\./)
  assert.match(t.description, /Η Μαρία από το marketing\./)
  assert.equal(taskFromAnswer({ question: 'x'.repeat(300), answer: 'a', answeredByName: 'b', answeredAt: new Date() }).title.length, 198)
})
