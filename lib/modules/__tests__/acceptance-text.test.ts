import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAcceptanceText } from '../acceptance-text'
import { buildAcceptanceSnapshot } from '../snapshot'

const TAKEN_AT = new Date('2026-12-05T10:00:00Z')

function snapshot(price: number | null = null) {
  return buildAcceptanceSnapshot({
    module: { code: 'REQ-003', title: 'Παραγγελίες' },
    items: {
      tasks: [
        { id: 't1', title: 'Οθόνη παραγγελιών', status: 'done', visibility: 'shared' },
        { id: 't2', title: 'ΕΣΩΤΕΡΙΚΟ refactor', status: 'done', visibility: 'internal' },
        { id: 't3', title: 'ΕΣΩΤΕΡΙΚΟ cleanup', status: 'done', visibility: 'internal' },
      ],
      tickets: [{ id: 'k1', code: 'TKT-12', subject: 'Λάθος σύνολο', status: 'closed' }],
      questions: [{ id: 'q1', question: 'Ποιο ΑΦΜ;', answer: '123456789' }],
      meetings: [
        { id: 'm1', subject: 'Εκπαίδευση χρηστών', kind: 'training', startedAt: TAKEN_AT, publishedToPortal: true },
        { id: 'm2', subject: 'ΕΣΩΤΕΡΙΚΗ σύσκεψη', kind: 'meeting', startedAt: TAKEN_AT, publishedToPortal: false },
      ],
    },
    takenAt: TAKEN_AT,
    price,
  })
}

function input(overrides: Partial<Parameters<typeof buildAcceptanceText>[0]> = {}) {
  return {
    projectName: 'Αναβάθμιση e-shop',
    companyName: 'ΑΛΦΑ ΑΕ',
    snapshot: snapshot(),
    trainingDone: true,
    promptNotes: null,
    scope: 'module' as const,
    ...overrides,
  }
}

test('the text carries the snapshot items verbatim and the price when present', () => {
  const plain = buildAcceptanceText(input())
  assert.match(plain, /Οθόνη παραγγελιών/)
  assert.match(plain, /TKT-12/)
  assert.match(plain, /Ποιο ΑΦΜ;/)
  assert.match(plain, /Εκπαίδευση χρηστών/)
  assert.match(plain, /Παραγγελίες/)
  assert.match(plain, /ΑΛΦΑ ΑΕ/, 'the company name is written as it is, never masked')
  assert.equal(/1\.250,50|1250\.50/.test(plain), false, 'no price when there is none')

  const priced = buildAcceptanceText(input({ snapshot: snapshot(1250.5) }))
  assert.match(priced, /1250\.50/)
  assert.match(priced, /EUR/)
  assert.match(priced, /ΦΠΑ/, 'the customer is told VAT is excluded')
})

test('the project manager note is sent verbatim', () => {
  const text = buildAcceptanceText(input({ promptNotes: 'Ανέφερε ρητά τη συμφωνία της 3ης Νοεμβρίου.' }))
  assert.match(text, /<p>Ανέφερε ρητά τη συμφωνία της 3ης Νοεμβρίου\.<\/p>/)
})

test('titles and notes are escaped, so nothing can execute in the portal or the email', () => {
  const text = buildAcceptanceText(input({ promptNotes: '<script>alert(1)</script>' }))
  assert.equal(text.includes('<script>'), false)
  assert.match(text, /&lt;script&gt;/)
})

test('internal item counts appear without any internal title', () => {
  const text = buildAcceptanceText(input())
  assert.match(text, /2 εσωτερικές εργασίες/)
  assert.equal(text.includes('ΕΣΩΤΕΡΙΚΟ'), false, 'no internal task title leaks')
  assert.equal(text.includes('ΕΣΩΤΕΡΙΚΗ'), false, 'no unpublished meeting subject leaks')
})

test('project scope asks for the delivery, module scope for the section', () => {
  const module = buildAcceptanceText(input({ scope: 'module' }))
  const project = buildAcceptanceText(input({ scope: 'project' }))
  assert.match(module, /λειτουργική ενότητα/)
  assert.equal(module.includes('ολοκληρώσαμε το έργο'), false)
  assert.match(project, /ολοκληρώσαμε το έργο/)
})

test('training is mentioned only when it happened', () => {
  assert.match(buildAcceptanceText(input({ trainingDone: true })), /εκπαίδευση των χρηστών/)
  assert.equal(buildAcceptanceText(input({ trainingDone: false })).includes('εκπαίδευση των χρηστών'), false)
})
