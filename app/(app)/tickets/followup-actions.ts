'use server'

import { revalidatePath } from 'next/cache'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { reporterRecipients, sendTicketClarificationEmail, sendTicketEvaluationEmail, sendTicketReplyEmail, senderNameFor } from '@/lib/tickets/emails'
import { notifyTicketReporter } from '@/lib/notifications/customer'
import { parseTicketReminderKind, type TicketReminderKind } from '@/lib/reminders/policy'
import { RICH_TEXT_MAX_LENGTH, richTextToHtml, richTextToPlain, sanitizeRichText } from '@/lib/rich-text'

const OPEN_FOR_CLARIFICATION = ['new', 'analyzing', 'triaged', 'converted', 'resolved', 'needs_info'] as const

async function requireMember(): Promise<string> {
  const session = await auth()
  if (!session?.user?.id || session.user.userType !== 'employee') throw new Error('Απαιτείται σύνδεση μέλους ομάδας.')
  if (session.user.role === 'viewer') throw new Error('Οι χρήστες μόνο ανάγνωσης δεν στέλνουν μηνύματα σε πελάτες.')
  return session.user.id
}

/**
 * Απάντηση της ομάδας στον πελάτη: μήνυμα στο νήμα + email, ΧΩΡΙΣ αλλαγή
 * κατάστασης. Διαφέρει από το friendly reminder, που βάζει το ticket σε
 * «Αναμονή πελάτη» επειδή περιμένει απάντηση.
 */
export async function replyToReporter(input: { ticketId: string; message: string }) {
  const userId = await requireMember()
  if (input.message.length > RICH_TEXT_MAX_LENGTH) return { ok: false as const, error: 'Το μήνυμα είναι πολύ μεγάλο.' }
  const message = sanitizeRichText(input.message)
  if (richTextToPlain(message).length < 5) return { ok: false as const, error: 'Γράψτε την απάντηση προς τον πελάτη.' }

  const ticket = await prisma.ticket.findUnique({
    where: { id: input.ticketId },
    select: { id: true, code: true, status: true },
  })
  if (!ticket) return { ok: false as const, error: 'Το ticket δεν βρέθηκε.' }
  if (!OPEN_FOR_CLARIFICATION.includes(ticket.status as (typeof OPEN_FOR_CLARIFICATION)[number])) {
    return { ok: false as const, error: 'Το ticket δεν είναι ανοιχτό για επικοινωνία.' }
  }

  await prisma.$transaction([
    prisma.ticketMessage.create({ data: { ticketId: ticket.id, direction: 'outbound', body: message, authorId: userId } }),
    prisma.ticketEvent.create({ data: { ticketId: ticket.id, type: 'team_replied', actorId: userId } }),
  ])

  const senderName = await senderNameFor(userId)
  for (const recipient of await reporterRecipients(ticket.id)) {
    await sendTicketReplyEmail({ ...recipient, senderName, message })
  }

  await notifyTicketReporter(ticket.id, {
    title: 'Απάντηση από την ομάδα',
    message: `Η ομάδα απάντησε στο αίτημα ${ticket.code}.`,
    type: 'answer',
    link: `/portal/tickets/${ticket.id}`,
  })

  revalidatePath('/tickets')
  revalidatePath(`/tickets/${ticket.id}`)
  return { ok: true as const }
}

/** Στέλνει friendly reminder στον reporter και βάζει το ticket σε «Αναμονή πελάτη». */
export async function requestClarification(input: {
  ticketId: string
  message: string
  kind?: TicketReminderKind
}) {
  const userId = await requireMember()
  const kind = parseTicketReminderKind(input.kind)
  if (!kind) return { ok: false as const, error: 'Μη έγκυρος σκοπός υπενθύμισης.' }
  if (input.message.length > RICH_TEXT_MAX_LENGTH) return { ok: false as const, error: 'Το μήνυμα είναι πολύ μεγάλο.' }
  const message = sanitizeRichText(input.message)
  if (richTextToPlain(message).length < 5) {
    return {
      ok: false as const,
      error: kind === 'evaluation' ? 'Γράψτε το μήνυμα αξιολόγησης προς τον πελάτη.' : 'Γράψτε το ερώτημα προς τον πελάτη.',
    }
  }

  const ticket = await prisma.ticket.findUnique({
    where: { id: input.ticketId },
    select: { id: true, status: true },
  })
  if (!ticket) return { ok: false as const, error: 'Το ticket δεν βρέθηκε.' }
  if (!OPEN_FOR_CLARIFICATION.includes(ticket.status as (typeof OPEN_FOR_CLARIFICATION)[number])) {
    return { ok: false as const, error: 'Το ticket δεν είναι ανοιχτό για επικοινωνία.' }
  }

  await prisma.$transaction([
    prisma.ticketMessage.create({ data: { ticketId: ticket.id, direction: 'outbound', body: message, authorId: userId } }),
    prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        ...(ticket.status !== 'needs_info' ? { statusBeforeInfo: ticket.status, status: 'needs_info' } : {}),
        events: {
          create: {
            type: kind === 'evaluation' ? 'evaluation_requested' : 'clarification_requested',
            payload: JSON.stringify({ kind, reminder: true }),
            actorId: userId,
          },
        },
      },
    }),
  ])

  const senderName = await senderNameFor(userId)
  for (const recipient of await reporterRecipients(ticket.id)) {
    if (kind === 'evaluation') await sendTicketEvaluationEmail({ ...recipient, senderName, message })
    else await sendTicketClarificationEmail({ ...recipient, senderName, question: message })
  }

  // Το email φεύγει στον αναφέροντα· η ειδοποίηση πάει σε ΟΛΗ την εταιρία, γιατί
  // το portal δείχνει τα αιτήματα ανά εταιρία.
  await notifyTicketReporter(ticket.id, {
    title: kind === 'evaluation' ? 'Friendly reminder — αξιολόγηση για ολοκλήρωση' : 'Friendly reminder — ζητείται απάντηση',
    message: kind === 'evaluation'
      ? 'Παρακαλώ αξιολόγησε το αποτέλεσμα και επιβεβαίωσε αν μπορούμε να ολοκληρώσουμε το αίτημα.'
      : 'Η ομάδα χρειάζεται μια απάντηση ή διευκρίνιση για να συνεχίσει.',
    type: kind === 'evaluation' ? 'approval' : 'question',
    link: `/portal/tickets/${ticket.id}`,
  })

  revalidatePath('/tickets')
  revalidatePath(`/tickets/${ticket.id}`)
  return { ok: true as const }
}

/** Νήμα + στοιχεία ticket για το task detail (read-only). */
export async function getTicketThreadForTask(taskId: string) {
  await requireMember()
  const ticket = await prisma.ticket.findUnique({
    where: { taskId },
    select: {
      id: true, code: true, status: true,
      messages: { orderBy: { createdAt: 'asc' }, select: { id: true, direction: true, body: true, createdAt: true } },
    },
  })
  if (!ticket) return null
  return {
    ticketId: ticket.id,
    code: ticket.code,
    status: ticket.status,
    messages: ticket.messages.map((m) => ({
      id: m.id, direction: m.direction, createdAt: m.createdAt, bodyHtml: richTextToHtml(m.body),
    })),
  }
}
