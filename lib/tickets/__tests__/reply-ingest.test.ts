import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { GraphMessage } from '@/lib/graph-mail'
import {
  parseTicketCode,
  extractReplyText,
  planTicketReplyIngest,
  type IngestTicket,
} from '../reply-ingest'

const ticket = (overrides: Partial<IngestTicket> = {}): IngestTicket => ({
  id: 'ticket-1',
  code: 'TKT-2026-0042',
  status: 'converted',
  reporterEmail: 'pelatis@example.com',
  updatedAt: new Date('2026-12-01'),
  ...overrides,
})

const message = (overrides: Partial<GraphMessage> = {}): GraphMessage =>
  ({
    id: 'graph-1',
    conversationId: 'conv-1',
    internetMessageId: '<reply-1@example.com>',
    subject: 'RE: [TKT-2026-0042] Σε επεξεργασία',
    bodyPreview: 'Ναι, συμφωνώ.',
    body: { contentType: 'text', content: 'Ναι, συμφωνώ.' },
    from: { emailAddress: { address: 'pelatis@example.com' } },
    toRecipients: [{ emailAddress: { address: 'pms@dgsmart.gr' } }],
    receivedDateTime: '2026-12-04T10:00:00Z',
    ...overrides,
  }) as GraphMessage

// ─── Αντιστοίχιση κωδικού ────────────────────────────────────────────────

test('ο κωδικός βρίσκεται παρά τα prefix απάντησης και προώθησης', () => {
  assert.equal(parseTicketCode('[TKT-2026-0042] Σε επεξεργασία'), 'TKT-2026-0042')
  assert.equal(parseTicketCode('Re: [TKT-2026-0042] Σε επεξεργασία'), 'TKT-2026-0042')
  assert.equal(parseTicketCode('RE: RE: Απ: FW: [TKT-2026-0042] Σε επεξεργασία'), 'TKT-2026-0042')
  assert.equal(parseTicketCode('Σχετικά με το TKT-2026-0042'), 'TKT-2026-0042')
  assert.equal(parseTicketCode('re: [tkt-2026-0042] θέμα'), 'TKT-2026-0042')
})

test('χωρίς κωδικό δεν επινοείται κωδικός', () => {
  assert.equal(parseTicketCode('Re: Το πρόβλημα παραμένει'), null)
  assert.equal(parseTicketCode('TKT-2026'), null)
  assert.equal(parseTicketCode(''), null)
  assert.equal(parseTicketCode(null), null)
})

test('ο κωδικός του subject κερδίζει το ticket, ακόμα κι όταν ο αποστολέας έχει άλλο ανοιχτό', () => {
  const planned = planTicketReplyIngest(
    [message()],
    [
      ticket(),
      ticket({ id: 'ticket-2', code: 'TKT-2026-0099', updatedAt: new Date('2026-12-03') }),
    ],
    [],
  )
  assert.equal(planned.length, 1)
  assert.equal(planned[0].ticketId, 'ticket-1')
  assert.equal(planned[0].matchedBy, 'code')
})

test('χωρίς κωδικό πέφτει στο reporterEmail, στο πιο πρόσφατο ανοιχτό ticket', () => {
  const planned = planTicketReplyIngest(
    [message({ subject: 'Re: Το πρόβλημα παραμένει' })],
    [
      ticket({ id: 'palio', updatedAt: new Date('2026-11-01') }),
      ticket({ id: 'neo', code: 'TKT-2026-0099', updatedAt: new Date('2026-12-03') }),
    ],
    [],
  )
  assert.equal(planned.length, 1)
  assert.equal(planned[0].ticketId, 'neo')
  assert.equal(planned[0].matchedBy, 'reporter_email')
})

test('άγνωστος αποστολέας χωρίς κωδικό δεν καταχωρείται πουθενά', () => {
  const planned = planTicketReplyIngest(
    [
      message({
        subject: 'Προσφορά',
        from: { emailAddress: { address: 'spam@example.net' } },
      }),
    ],
    [ticket()],
    [],
  )
  assert.deepEqual(planned, [])
})

test('κλειστό ticket δεν ξανανοίγει από email', () => {
  for (const status of ['closed', 'rejected', 'merged'] as const) {
    assert.deepEqual(planTicketReplyIngest([message()], [ticket({ status })], []), [])
  }
})

// ─── Idempotency ─────────────────────────────────────────────────────────

test('μήνυμα που έχει καταχωριστεί δεν ξανακαταχωρείται σε δεύτερο πέρασμα', () => {
  const batch = [message()]
  const first = planTicketReplyIngest(batch, [ticket()], [])
  assert.equal(first.length, 1)

  // Δεύτερο πέρασμα του cron: το Message-Id υπάρχει ήδη στη βάση.
  const second = planTicketReplyIngest(batch, [ticket()], [first[0].internetMessageId])
  assert.deepEqual(second, [])
})

test('διπλότυπο Message-Id μέσα στο ίδιο batch περνά μία φορά', () => {
  const planned = planTicketReplyIngest([message(), message()], [ticket()], [])
  assert.equal(planned.length, 1)
})

test('μήνυμα χωρίς Message-Id αγνοείται — δεν υπάρχει κλειδί idempotency', () => {
  const planned = planTicketReplyIngest(
    [message({ internetMessageId: '' })],
    [ticket()],
    [],
  )
  assert.deepEqual(planned, [])
})

// ─── Καθαρό κείμενο απάντησης ────────────────────────────────────────────

test('το quoted ιστορικό του Outlook κόβεται', () => {
  const body = extractReplyText({
    bodyPreview: '',
    body: {
      contentType: 'html',
      content:
        '<div>Ναι, το επιβεβαιώνω.<br>Ευχαριστώ.</div>' +
        '<div id="appendonsend"></div><hr>' +
        '<div><b>Από:</b> pms@dgsmart.gr<br><b>Στάλθηκε:</b> Τρίτη<br>' +
        '<b>Θέμα:</b> [TKT-2026-0042] Σε επεξεργασία</div>' +
        '<div>Το αίτημά σας είναι σε επεξεργασία.</div>',
    },
  })
  assert.equal(body, 'Ναι, το επιβεβαιώνω.\nΕυχαριστώ.')
})

test('το gmail-style quote και οι γραμμές με > κόβονται', () => {
  assert.equal(
    extractReplyText({
      bodyPreview: '',
      body: {
        contentType: 'text',
        content:
          'Λύθηκε, ευχαριστώ.\n\nΣτις 4/12/2026, η ομάδα έγραψε:\n> Το αίτημά σας είναι σε επεξεργασία.',
      },
    }),
    'Λύθηκε, ευχαριστώ.',
  )
})

test('απάντηση χωρίς quoted ιστορικό μένει ακέραιη', () => {
  assert.equal(
    extractReplyText({ bodyPreview: '', body: { contentType: 'text', content: '  Εντάξει.  ' } }),
    'Εντάξει.',
  )
})

test('κενή απάντηση (μόνο quoted ιστορικό) δεν καταχωρείται', () => {
  const planned = planTicketReplyIngest(
    [
      message({
        bodyPreview: '',
        body: { contentType: 'text', content: '> Το αίτημά σας είναι σε επεξεργασία.' },
      }),
    ],
    [ticket()],
    [],
  )
  assert.deepEqual(planned, [])
})
