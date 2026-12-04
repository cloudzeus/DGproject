'use server'

import { revalidatePath } from 'next/cache'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { reporterRecipients, sendTicketClarificationEmail, sendTicketEvaluationEmail, senderNameFor } from '@/lib/tickets/emails'
import { notifyTicketReporter } from '@/lib/notifications/customer'
import { parseTicketReminderKind, type TicketReminderKind } from '@/lib/reminders/policy'
import { checkRateLimit } from '@/lib/tickets/source-auth'
import { enrichTicketText } from '@/lib/tickets/enrich'

const OPEN_FOR_CLARIFICATION = ['new', 'analyzing', 'triaged', 'converted', 'resolved', 'needs_info'] as const

async function requireMember(): Promise<string> {
  const session = await auth()
  if (!session?.user?.id || session.user.userType !== 'employee') throw new Error('Απαιτείται σύνδεση μέλους ομάδας.')
  if (session.user.role === 'viewer') throw new Error('Οι χρήστες μόνο ανάγνωσης δεν στέλνουν friendly reminder.')
  return session.user.id
}

/** Εμπλουτίζει ΜΟΝΟ το πρόχειρο κείμενο — δεν αποστέλλει μήνυμα ή email. */
export async function polishClarification(input: { ticketId: string; text: string }) {
  const userId = await requireMember()
  if (input.text.trim().length < 5) return { ok: false as const, error: 'Γράψτε πρώτα το ερώτημα προς τον πελάτη.' }
  if (!checkRateLimit(`polish:${userId}`, 20, 3_600_000)) {
    return { ok: false as const, error: 'Πολλές κλήσεις AI αυτή την ώρα — δοκιμάστε αργότερα.' }
  }
  return enrichTicketText({ ticketId: input.ticketId, kind: 'question', text: input.text })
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
  if (input.message.length > 3000) return { ok: false as const, error: 'Το μήνυμα επιτρέπεται έως 3000 χαρακτήρες.' }
  const message = input.message.trim()
  if (message.length < 5) {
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
  return { ticketId: ticket.id, code: ticket.code, status: ticket.status, messages: ticket.messages }
}
