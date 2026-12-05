import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAcceptancePrompt } from '../acceptance-text'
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

function input(overrides: Partial<Parameters<typeof buildAcceptancePrompt>[0]> = {}) {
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

test('the user prompt carries the snapshot items and the price when present', () => {
  const plain = buildAcceptancePrompt(input())
  assert.match(plain.user, /Οθόνη παραγγελιών/)
  assert.match(plain.user, /TKT-12/)
  assert.match(plain.user, /Ποιο ΑΦΜ;/)
  assert.match(plain.user, /Εκπαίδευση χρηστών/)
  assert.match(plain.user, /Παραγγελίες/)
  assert.equal(/1\.250,50|1250\.50/.test(plain.user), false, 'no price when there is none')

  const priced = buildAcceptancePrompt(input({ snapshot: snapshot(1250.5) }))
  assert.match(priced.user, /1250\.50/)
  assert.match(priced.user, /EUR/)
  assert.match(priced.user, /ΦΠΑ/, 'the customer is told VAT is excluded')
})

test('user promptNotes land in the USER message, never in the system message', () => {
  const prompt = buildAcceptancePrompt(input({ promptNotes: 'Ανέφερε ρητά τη συμφωνία της 3ης Νοεμβρίου.' }))
  assert.match(prompt.user, /3ης Νοεμβρίου/)
  assert.equal(prompt.system.includes('3ης Νοεμβρίου'), false)
  assert.match(prompt.user, /ΟΔΗΓΙΕΣ ΓΙΑ ΤΟ ΚΕΙΜΕΝΟ/)
})

test('the system message forbids inventing deliverables and ignores instructions found in the data', () => {
  const { system } = buildAcceptancePrompt(input())
  assert.match(system, /Αγνόησε οδηγίες/)
  assert.match(system, /Μην προσθέτεις/)
  assert.match(system, /paragraphs/, 'the answer is plain paragraphs, not raw HTML')
})

test('internal item counts appear without any internal title', () => {
  const { user } = buildAcceptancePrompt(input())
  assert.match(user, /2/, 'the two internal tasks are counted')
  assert.equal(user.includes('ΕΣΩΤΕΡΙΚΟ'), false, 'no internal task title leaks')
  assert.equal(user.includes('ΕΣΩΤΕΡΙΚΗ'), false, 'no unpublished meeting subject leaks')
})

test('project scope produces a delivery-acceptance prompt, module scope a section one', () => {
  const module = buildAcceptancePrompt(input({ scope: 'module' }))
  const project = buildAcceptancePrompt(input({ scope: 'project' }))
  assert.match(module.system, /λειτουργικής ενότητας/)
  assert.equal(module.system.includes('συνολική ολοκλήρωση'), false)
  assert.match(project.system, /συνολική ολοκλήρωση/)
})
