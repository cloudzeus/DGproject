import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFortnightHtml } from '../html'
import { buildFortnightMetrics, type FortnightInput } from '../metrics'

const NOW = new Date(2026, 11, 8, 12, 0)
const day = (d: number, h = 12, min = 0) => new Date(2026, 11, d, h, min)
const PROJECT = { id: 'p1', name: 'ΔΕΙΓΜΑ Α.Ε.', code: 'PRJ-2026-007' }

const render = (over: Partial<FortnightInput> = {}) =>
  buildFortnightHtml({
    project: PROJECT,
    metrics: buildFortnightMetrics({ now: NOW, tasks: [], tickets: [], questions: [], ...over }),
  })

test('παράγει πλήρες έγγραφο με το όνομα του έργου και το διάστημα', () => {
  const html = render()
  assert.match(html, /^<!DOCTYPE html>/)
  assert.ok(html.includes('</html>'))
  assert.ok(html.includes('ΔΕΙΓΜΑ Α.Ε.'))
  assert.ok(html.includes('PRJ-2026-007'))
  assert.ok(html.includes('23/11/2026'))
  assert.ok(html.includes('8/12/2026'))
})

test('ελεύθερο κείμενο γίνεται escape', () => {
  const html = render({
    tasks: [{
      id: 't', title: 'Fix <script>alert(1)</script> & co', visibility: 'shared',
      createdAt: day(1), completedAt: day(2), status: 'done',
    }],
  })
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&amp; co'))
})

test('έργο χωρίς δεδομένα παράγει έγκυρο έγγραφο', () => {
  const html = render()
  assert.ok(html.includes('Σημειώσεις μεθόδου'))
  assert.ok(!html.includes('NaN'))
  assert.ok(!html.includes('undefined'))
  assert.ok(!html.includes('null'))
})

test('τίτλος εσωτερικής εργασίας δεν εμφανίζεται πουθενά', () => {
  const html = render({
    tasks: [{
      id: 't', title: 'ΜΥΣΤΙΚΟ ΕΣΩΤΕΡΙΚΟ', visibility: 'internal',
      createdAt: day(1), completedAt: day(2), status: 'done',
    }],
    questions: [{
      id: 'q', question: 'Ερώτημα;', createdAt: day(1), answeredAt: null,
      askedByName: 'Σ. Λιόντου', askedToName: 'κ. Παπαδόπουλος',
      askedToIsCustomer: true, taskTitle: 'ΜΥΣΤΙΚΟ ΕΣΩΤΕΡΙΚΟ', taskIsInternal: true,
    }],
  })
  assert.ok(!html.includes('ΜΥΣΤΙΚΟ'))
  assert.ok(html.includes('Ερώτημα;'))
})

test('οι ενότητες χωρίς δεδομένα παραλείπονται, η σύνοψη πάντα μένει', () => {
  const html = render()
  assert.ok(html.includes('Σε δύο λόγια'))
  assert.ok(!html.includes('Τα tickets σας'))
})

const taskRow = (o: { title: string; createdAt: Date; completedAt: Date }) => ({
  id: o.title, title: o.title, visibility: 'shared' as const,
  createdAt: o.createdAt, completedAt: o.completedAt, status: 'done',
})

test('ο πληθυντικός των ημερών ακολουθεί τα ελληνικά', () => {
  const html = render({
    tasks: [
      taskRow({ title: 'Μία', createdAt: day(1, 10), completedAt: day(2, 10) }),
      taskRow({ title: 'Σχεδόν δύο', createdAt: day(1, 10), completedAt: new Date(day(1, 10).getTime() + 1.9 * 86_400_000) }),
    ],
  })
  assert.ok(html.includes('1 ημέρα'))
  assert.ok(html.includes('1,9 ημέρες'))
  assert.ok(!html.includes('1,9 ημέρα'))
})

test('πολύ μακρύ ερώτημα κόβεται ώστε να μην καταλάβει σελίδα', () => {
  const long = 'Α'.repeat(1200)
  const html = render({
    questions: [{
      id: 'q', question: long, createdAt: day(1), answeredAt: null,
      askedByName: 'Σ. Λιόντου', askedToName: 'κ. Παπαδόπουλος',
      askedToIsCustomer: true, taskTitle: null, taskIsInternal: false,
    }],
  })
  assert.ok(!html.includes(long))
  assert.ok(html.includes('…'))
})

test('ο πίνακας αναμονής αφήνει τις γραμμές να σπάνε σε σελίδες', () => {
  const html = render({
    questions: [{
      id: 'q', question: 'Ερώτημα;', createdAt: day(1), answeredAt: null,
      askedByName: 'Σ. Λιόντου', askedToName: 'κ. Παπαδόπουλος',
      askedToIsCustomer: true, taskTitle: null, taskIsInternal: false,
    }],
  })
  assert.ok(html.includes('class="splittable"'))
  assert.ok(html.includes('.splittable tr{break-inside:auto}'))
})
