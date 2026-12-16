import test from 'node:test'
import assert from 'node:assert/strict'
import { hiddenColumnsFor } from '@/lib/tickets/table-columns'

const hidden = (w: number) => [...hiddenColumnsFor(w)]

test('άγνωστο πλάτος: δεν κρύβει τίποτα', () => {
  assert.deepEqual(hidden(0), [])
})

test('φαρδύς πίνακας: όλες οι στήλες ορατές', () => {
  assert.deepEqual(hidden(1400), [])
})

test('κρύβει πρώτα την Πηγή', () => {
  assert.deepEqual(hidden(1000), ['source'])
})

test('πιο στενά φεύγει και η Κατηγορία', () => {
  assert.deepEqual(hidden(850), ['source', 'category'])
})

test('σε tablet φεύγει και η ημερομηνία, ο κωδικός μένει', () => {
  assert.deepEqual(hidden(700), ['source', 'category', 'createdAt'])
})

test('σε κινητό μένουν μόνο οι υποχρεωτικές στήλες', () => {
  assert.deepEqual(hidden(380), ['source', 'category', 'createdAt', 'code'])
})
