import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseContractSectionPlan, validateContractSectionInput } from '../section-plan'

const validTask = {
  title: 'Υλοποίηση API',
  description: 'Ανάπτυξη, δοκιμές και παράδοση της σύνδεσης.',
  estimatedHours: 6,
  priority: 'high',
  sourceQuote: 'Η σύνδεση API περιλαμβάνεται στο εύρος.',
}

const validSection = {
  title: 'Διασύνδεση με ERP',
  description: 'Η ενότητα παραδίδει τη σύνδεση με το ERP.',
  sourceQuote: 'Ο ανάδοχος υλοποιεί τη διασύνδεση με το ERP.',
  requiresTraining: false,
  tasks: [validTask],
}

function plan(sections: unknown[]): string {
  return JSON.stringify({ sections })
}

test('parses sections with their tasks from fenced JSON', () => {
  const sections = parseContractSectionPlan('```json\n' + plan([validSection]) + '\n```')
  assert.equal(sections.length, 1)
  assert.equal(sections[0].title, 'Διασύνδεση με ERP')
  assert.equal(sections[0].requiresTraining, false)
  assert.equal(sections[0].tasks.length, 1)
  assert.equal(sections[0].tasks[0].estimatedHours, 6)
})

test('drops a section without a sourceQuote', () => {
  const sections = parseContractSectionPlan(
    plan([validSection, { ...validSection, title: 'Επινοημένη ενότητα', sourceQuote: '' }]),
  )
  assert.equal(sections.length, 1)
  assert.equal(sections[0].title, 'Διασύνδεση με ERP')
})

test('drops a task without a sourceQuote but keeps its section', () => {
  const sections = parseContractSectionPlan(
    plan([{ ...validSection, tasks: [validTask, { ...validTask, title: 'Επινοημένη', sourceQuote: '' }] }]),
  )
  assert.equal(sections.length, 1)
  assert.equal(sections[0].tasks.length, 1)
})

test('a grounded section with no usable task survives', () => {
  // Η ενότητα είναι το εύρος· οι εργασίες της συμπληρώνονται από τον χρήστη.
  const sections = parseContractSectionPlan(plan([{ ...validSection, tasks: [] }]))
  assert.equal(sections.length, 1)
  assert.deepEqual(sections[0].tasks, [])
})

test('throws a clear Greek error when no grounded section survives', () => {
  assert.throws(() => parseContractSectionPlan(plan([])), /Δεν βρέθηκαν τεκμηριωμένες/)
  assert.throws(() => parseContractSectionPlan(plan([{ ...validSection, sourceQuote: '' }])), /Δεν βρέθηκαν τεκμηριωμένες/)
  assert.throws(() => parseContractSectionPlan('not-json'), /έγκυρο JSON/)
  assert.throws(() => parseContractSectionPlan('{"tasks":[]}'), /λίστα ενοτήτων/)
})

test('rejects more than 20 sections or more than 50 tasks in total', () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ ...validSection, title: `Ενότητα ${i + 1}` }))
  assert.throws(() => parseContractSectionPlan(plan(many)), /20 ενότητες/)

  const heavy = Array.from({ length: 6 }, (_, i) => ({
    ...validSection,
    title: `Ενότητα ${i + 1}`,
    tasks: Array.from({ length: 9 }, (_, t) => ({ ...validTask, title: `Εργασία ${i}-${t}` })),
  }))
  assert.throws(() => parseContractSectionPlan(plan(heavy)), /50 εργασίες/)
})

test('validateContractSectionInput rejects an edited section with an empty title', () => {
  assert.equal(validateContractSectionInput([validSection])[0].tasks.length, 1)
  assert.throws(() => validateContractSectionInput([]), /Δεν επιλέχθηκαν/)
  assert.throws(() => validateContractSectionInput([{ ...validSection, title: '  ' }]), /Κάθε ενότητα/)
  assert.throws(() => validateContractSectionInput([{ ...validSection, sourceQuote: '' }]), /Κάθε ενότητα/)
})

test('validateContractSectionInput keeps requiresTraining as the user set it', () => {
  assert.equal(validateContractSectionInput([{ ...validSection, requiresTraining: true }])[0].requiresTraining, true)
  assert.equal(validateContractSectionInput([{ ...validSection, requiresTraining: 'ναι' }])[0].requiresTraining, false)
})
