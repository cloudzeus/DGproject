import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeByProject, type HoursEntry } from '../hours'

function entry(projectId: string, hours: number, name = projectId): HoursEntry {
  return {
    taskId: `${projectId}-${hours}`,
    projectId,
    projectName: name,
    projectColor: '#0078D4',
    title: 'Εργασία',
    ticketCode: null,
    completedAt: '2026-12-01T10:00:00.000Z',
    hours,
    completedBy: 'Γιάννης',
  }
}

test('αθροίζει ανά έργο και ταξινομεί φθίνουσα', () => {
  const rows = summarizeByProject([
    entry('a', 2, 'Άλφα'),
    entry('b', 5, 'Βήτα'),
    entry('a', 1.5, 'Άλφα'),
  ])
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map((r) => r.projectId), ['b', 'a'])
  assert.equal(rows[1].hours, 3.5)
  assert.equal(rows[1].entries, 2)
})

test('στρογγυλοποιεί στο ένα δεκαδικό χωρίς floating-point σκουπίδια', () => {
  const [row] = summarizeByProject([entry('a', 0.1), entry('a', 0.2)])
  assert.equal(row.hours, 0.3)
})

test('καμία καταχώριση ⇒ κανένα έργο', () => {
  assert.deepEqual(summarizeByProject([]), [])
})
