// Η καταχώριση μιας απάντησης πελάτη σε ticket — ΕΝΑ σημείο για τα δύο κανάλια
// που φτάνουν εδώ: η φόρμα της δημόσιας σελίδας (/api/tickets/[code]/reply) και
// το email ingest από το shared mailbox (lib/tickets/reply-ingest.ts).

import { prisma } from '@/lib/prisma'
import { createNotifications } from '@/lib/notifications'
import { RICH_TEXT_MAX_LENGTH, richTextToPlain, sanitizeRichText } from '@/lib/rich-text'

/**
 * Γράφει TicketMessage(inbound) + TicketEvent('reporter_replied'), επιστρέφει το
 * ticket από `needs_info` στην προηγούμενη κατάστασή του, και ειδοποιεί την ομάδα.
 *
 * Επιστρέφει false αν η ίδια απάντηση έχει ήδη καταχωριστεί (idempotency μέσω
 * του unique `inboundMessageId`) — το ingest μπορεί να ξανατρέξει ελεύθερα.
 */
export async function recordReporterReply(input: {
  ticketId: string
  body: string
  /** RFC 5322 Message-Id, μόνο για απαντήσεις που ήρθαν με email. */
  inboundMessageId?: string
}): Promise<boolean> {
  // Το σώμα έρχεται από έξω — και από τη φόρμα και από email πελάτη, που μπορεί
  // να είναι HTML. Καθαρίζεται ΕΔΩ, στο ένα σημείο που τα γράφει και τα δύο.
  const body = sanitizeRichText(input.body).slice(0, RICH_TEXT_MAX_LENGTH)

  const ticket = await prisma.ticket.findUnique({
    where: { id: input.ticketId },
    select: { id: true, code: true, status: true, statusBeforeInfo: true, taskId: true },
  })
  if (!ticket) return false

  if (input.inboundMessageId) {
    const already = await prisma.ticketMessage.findUnique({
      where: { inboundMessageId: input.inboundMessageId },
      select: { id: true },
    })
    if (already) return false
  }

  try {
    await prisma.$transaction([
      prisma.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          direction: 'inbound',
          body,
          inboundMessageId: input.inboundMessageId ?? null,
        },
      }),
      prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          ...(ticket.status === 'needs_info'
            ? { status: ticket.statusBeforeInfo ?? 'converted', statusBeforeInfo: null }
            : {}),
          events: {
            create: {
              type: 'reporter_replied',
              payload: input.inboundMessageId ? JSON.stringify({ channel: 'email' }) : null,
            },
          },
        },
      }),
    ])
  } catch (err) {
    // Δύο ταυτόχρονα περάσματα του ingest: το unique index είναι το τελευταίο
    // δικτυωτό προστασίας — το δεύτερο πέφτει σε P2002 και δεν είναι σφάλμα.
    if (input.inboundMessageId && (err as { code?: string }).code === 'P2002') return false
    throw err
  }

  // Ειδοποίηση ομάδας: assignees του task, αλλιώς όλοι οι admin/manager.
  let userIds: string[] = []
  if (ticket.taskId) {
    const assignees = await prisma.taskAssignee.findMany({
      where: { taskId: ticket.taskId },
      select: { userId: true },
    })
    userIds = assignees.map((a) => a.userId)
  }
  if (userIds.length === 0) {
    const managers = await prisma.user.findMany({
      where: { role: { in: ['admin', 'manager'] } },
      select: { id: true },
    })
    userIds = managers.map((u) => u.id)
  }
  await createNotifications(
    userIds.map((userId) => ({
      userId,
      title: `Απάντηση πελάτη — ${ticket.code}`,
      message: richTextToPlain(body).slice(0, 140),
      type: 'ticket' as const,
      link: `/tickets/${ticket.id}`,
    })),
  )

  return true
}
