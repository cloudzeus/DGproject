// Ingest πελατικών απαντήσεων σε tickets από το shared mailbox (pms@dgsmart.gr).
//
// Τα ticket emails γράφουν στον πελάτη «απαντήστε απευθείας σε αυτό το email και
// η απάντησή σας θα καταχωριστεί αυτόματα» (TASK_REPLY_INSTRUCTIONS). Αυτό το
// αρχείο είναι η υλοποίηση αυτής της υπόσχεσης.
//
// Η αντιστοίχιση και το idempotency είναι ΚΑΘΑΡΗ συνάρτηση (planTicketReplyIngest)
// ώστε να ελέγχεται με unit tests· το μόνο που κάνει το route handler είναι
// fetch → plan → γράψε.

import { prisma } from '@/lib/prisma'
import type { TicketStatus } from '@prisma/client'
import { listRecentMessages, isApplicationMailReadMode, type GraphMessage } from '@/lib/graph-mail'
import { recordReporterReply } from '@/lib/tickets/reporter-reply'

// Κωδικός ticket όπως τον παράγει το lib/tickets/codes.ts: TKT-YYYY-NNNN.
// Τα subjects φεύγουν ως «[TKT-2026-0042] …», οπότε τυχόν «Re:»/«Απ:»/«Fwd:»
// prefixes δεν ενοχλούν — ψάχνουμε τον κωδικό οπουδήποτε μέσα στο subject.
const TICKET_CODE_RE = /TKT-(\d{4})-(\d{4,})/i

// Καταστάσεις που δεν δέχονται άλλη απάντηση (ίδιο μοτίβο με το portal reply route).
const CLOSED_STATUSES: TicketStatus[] = ['closed', 'rejected', 'merged']

export function parseTicketCode(subject: string | null | undefined): string | null {
  if (!subject) return null
  const m = subject.match(TICKET_CODE_RE)
  return m ? `TKT-${m[1]}-${m[2]}`.toUpperCase() : null
}

// Σημάδια έναρξης του quoted ιστορικού. Ό,τι ακολουθεί είναι το email μας, όχι
// η απάντηση του πελάτη.
const QUOTE_MARKERS: RegExp[] = [
  /^-{2,}\s*(Original Message|Αρχικό μήνυμα|Προωθημένο μήνυμα|Forwarded message)/im,
  /^_{10,}/m,
  /^\s*(From|Από|Sent|Στάλθηκε|To|Προς|Subject|Θέμα)\s*:\s.*$/im,
  // Χωρίς \b γύρω από τα ελληνικά: το \b της JS είναι ASCII-only και δεν
  // αναγνωρίζει σύνορο λέξης πριν από «έγραψε».
  /^.*\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}.*(?:wrote|έγραψε|έγραψες)\s*:\s*$/im,
  /^\s*(?:On|Στις)\s.*(?:wrote|έγραψε)\s*:\s*$/im,
  /^\s*>/m,
]

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    // Τα block boundaries γίνονται newlines ΠΡΙΝ πέσουν τα tags, αλλιώς το
    // «Από:» του quoted header κολλάει στο κείμενο και δεν το πιάνει το regex.
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/** Το καθαρό κείμενο της απάντησης: HTML → text, χωρίς το quoted ιστορικό. */
export function extractReplyText(message: Pick<GraphMessage, 'body' | 'bodyPreview'>): string {
  const raw = message.body?.content
    ? message.body.contentType === 'html'
      ? htmlToText(message.body.content)
      : message.body.content
    : (message.bodyPreview ?? '')

  let cut = raw.length
  for (const marker of QUOTE_MARKERS) {
    const m = raw.match(marker)
    if (m?.index !== undefined && m.index < cut) cut = m.index
  }

  return raw
    .slice(0, cut)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export type IngestTicket = {
  id: string
  code: string
  status: TicketStatus
  reporterEmail: string
  updatedAt: Date
}

export type PlannedReply = {
  ticketId: string
  ticketCode: string
  internetMessageId: string
  body: string
  receivedAt: Date
  matchedBy: 'code' | 'reporter_email'
}

/**
 * Αντιστοίχιση εισερχομένων σε tickets + idempotency, χωρίς καθόλου I/O.
 *
 * - Κωδικός στο subject → ακριβές ticket (τα «Re:» δεν τον χαλούν).
 * - Χωρίς κωδικό → fallback στο reporterEmail του αποστολέα, στο πιο πρόσφατα
 *   ενημερωμένο ανοιχτό ticket του. Μόνο αν είναι ένα το ταίριασμα θα ήταν πιο
 *   «ασφαλές», αλλά ο πελάτης που απαντά σε ένα email απαντά στο τελευταίο νήμα.
 * - `existingMessageIds`: ό,τι έχει ήδη καταχωριστεί. Είναι το ένα από τα δύο
 *   επίπεδα idempotency — το άλλο είναι το unique index στο TicketMessage.
 * - Διπλότυπα ΜΕΣΑ στο ίδιο batch κόβονται επίσης (ίδιο Message-Id δύο φορές).
 */
export function planTicketReplyIngest(
  messages: GraphMessage[],
  tickets: IngestTicket[],
  existingMessageIds: Iterable<string>,
): PlannedReply[] {
  const seen = new Set(existingMessageIds)
  const byCode = new Map(tickets.map((t) => [t.code.toUpperCase(), t]))

  const openByReporter = new Map<string, IngestTicket>()
  for (const t of tickets) {
    if (CLOSED_STATUSES.includes(t.status)) continue
    const key = t.reporterEmail.trim().toLowerCase()
    const current = openByReporter.get(key)
    if (!current || current.updatedAt < t.updatedAt) openByReporter.set(key, t)
  }

  const planned: PlannedReply[] = []
  for (const message of messages) {
    const messageId = message.internetMessageId
    if (!messageId || seen.has(messageId)) continue

    const code = parseTicketCode(message.subject)
    const sender = message.from?.emailAddress?.address?.trim().toLowerCase() ?? ''
    let ticket = code ? byCode.get(code) : undefined
    const matchedBy: PlannedReply['matchedBy'] = ticket ? 'code' : 'reporter_email'
    if (!ticket && sender) ticket = openByReporter.get(sender)
    if (!ticket) continue
    // Κλειστό ticket: η απάντηση δεν χάνεται σιωπηλά από το ingest, απλώς δεν
    // ανοίγει ξανά κάτι που έκλεισε — το ίδιο κάνει και το portal reply route.
    if (CLOSED_STATUSES.includes(ticket.status)) continue

    const body = extractReplyText(message)
    if (!body) continue

    seen.add(messageId)
    planned.push({
      ticketId: ticket.id,
      ticketCode: ticket.code,
      internetMessageId: messageId,
      body: body.slice(0, 3000),
      receivedAt: new Date(message.receivedDateTime),
      matchedBy,
    })
  }
  return planned
}

/** Πόσο πίσω κοιτάζει το ingest σε κάθε πέρασμα. */
const LOOKBACK_HOURS = 48

/**
 * Διαβάζει το shared mailbox και καταχωρεί τις απαντήσεις πελατών. Καλείται από
 * το cron route. Απαιτεί application read mode — χωρίς session δεν υπάρχει
 * delegated token να χρησιμοποιηθεί.
 */
export async function ingestTicketReplies(): Promise<{
  scanned: number
  ingested: number
  codes: string[]
}> {
  if (!isApplicationMailReadMode()) {
    throw new Error('MICROSOFT_MAIL_READ_MODE=application is required for ticket reply ingest')
  }

  const since = new Date(Date.now() - LOOKBACK_HOURS * 3600_000)
  const messages = await listRecentMessages('', since, { top: 100 })
  if (messages.length === 0) return { scanned: 0, ingested: 0, codes: [] }

  const messageIds = messages.map((m) => m.internetMessageId).filter(Boolean)
  const [tickets, existing] = await Promise.all([
    prisma.ticket.findMany({
      where: { createdAt: { gte: new Date(Date.now() - 365 * 24 * 3600_000) } },
      select: { id: true, code: true, status: true, reporterEmail: true, updatedAt: true },
    }),
    prisma.ticketMessage.findMany({
      where: { inboundMessageId: { in: messageIds } },
      select: { inboundMessageId: true },
    }),
  ])

  const planned = planTicketReplyIngest(
    messages,
    tickets,
    existing.map((e) => e.inboundMessageId!).filter(Boolean),
  )

  const codes: string[] = []
  for (const reply of planned) {
    const written = await recordReporterReply({
      ticketId: reply.ticketId,
      body: reply.body,
      inboundMessageId: reply.internetMessageId,
    })
    if (written) codes.push(reply.ticketCode)
  }

  return { scanned: messages.length, ingested: codes.length, codes }
}
