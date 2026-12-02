import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatProjectHistory, formatTicketThread, type loadProjectHistory, resolveTicketProjectId } from '../project-history'

const reference = (overrides: Partial<Parameters<typeof resolveTicketProjectId>[0]> = {}) => ({
  originProjectId: null,
  task: null,
  source: { defaultProjectId: null },
  ...overrides,
})

test('το ρητό project προέλευσης υπερέχει των fallbacks', () => {
  assert.equal(resolveTicketProjectId(reference({
    originProjectId: 'origin',
    task: { projectId: 'converted' },
    source: { defaultProjectId: 'source' },
  })), 'origin')
})

test('το project του converted task είναι το επόμενο fallback', () => {
  assert.equal(resolveTicketProjectId(reference({
    task: { projectId: 'converted' },
    source: { defaultProjectId: 'source' },
  })), 'converted')
})

test('το default project της πηγής είναι το τελευταίο fallback', () => {
  assert.equal(resolveTicketProjectId(reference({ source: { defaultProjectId: 'source' } })), 'source')
  assert.equal(resolveTicketProjectId(reference()), null)
})

test('η περιγραφή του έργου και τα παλαιότερα συναφή tickets προηγούνται του άσχετου ιστορικού', () => {
  const createdAt = new Date('2025-01-01')
  const history: Awaited<ReturnType<typeof loadProjectHistory>> = {
    project: {
      id: 'project', name: 'Διαχείριση αποθήκης', projectCode: 'PRJ-2025-001',
      description: 'Παρακολούθηση αποθέματος ανά κατάστημα.',
      technologyStack: null, status: 'active', startDate: null, dueDate: null,
    },
    tasks: [],
    tickets: [
      {
        id: 'matching', code: 'TKT-001', subject: 'Ενημέρωση αποθέματος', body: 'Αποθέματος ανά κατάστημα',
        status: 'resolved', createdAt, resolutionSummary: 'Διορθώθηκε η αντιστοίχιση.', messages: [],
      },
      ...Array.from({ length: 10 }, (_, index) => ({
        id: `other-${index}`, code: `OTHER-${index}`, subject: 'Άσχετο',
        body: '', status: 'resolved' as const, createdAt: new Date('2026-01-01'),
        resolutionSummary: null, messages: [],
      })),
    ],
  }

  const context = formatProjectHistory(history, 'Ενημερωση αποθεματος')
  assert.match(context, /Παρακολούθηση αποθέματος ανά κατάστημα/)
  assert.match(context, /ΣΧΕΤΙΚΑ TICKETS \(8 από 11\)/)
  assert.ok(context.indexOf('TKT-001') < context.indexOf('OTHER-0'))
})

test('το πρόσφατο νήμα παρουσιάζεται με χρονολογική σειρά και καλυμμένα στοιχεία επικοινωνίας', () => {
  const thread = formatTicketThread([
    { direction: 'outbound', body: 'Απαντήσαμε στο user@example.com', createdAt: new Date('2026-01-02') },
    { direction: 'inbound', body: 'Το πρόβλημα παραμένει', createdAt: new Date('2026-01-01') },
  ])
  assert.match(thread, /Πελάτης: Το πρόβλημα παραμένει\n.*Ομάδα: Απαντήσαμε στο \[email\]/)
})
