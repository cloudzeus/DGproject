import type { ModuleSystemKind } from './types'

/**
 * Πότε μια Λειτουργική Ενότητα είναι έτοιμη να ζητηθεί η αποδοχή της, και πότε
 * ένα έργο είναι έτοιμο για τελική ολοκλήρωση.
 *
 * Καθαρές συναρτήσεις, χωρίς Prisma: η απόφαση «έτοιμο ή όχι» είναι ο κανόνας
 * που θα αμφισβητηθεί σε διαφωνία με πελάτη, και πρέπει να ελέγχεται χωρίς βάση.
 *
 * Τα `blockers` είναι ελληνικά κείμενα έτοιμα για την οθόνη: ο χρήστης πρέπει να
 * βλέπει ΤΙ λείπει, όχι ένα «δεν επιτρέπεται».
 */

export type ModuleItems = {
  tasks: Array<{ id: string; title: string; status: string }>
  tickets: Array<{ id: string; status: string; convertedTaskId: string | null }>
  questions: Array<{ id: string; answeredAt: Date | null }>
  meetings: Array<{ id: string; kind: 'meeting' | 'training'; processed: boolean; publishedToPortal: boolean }>
}

const CLOSED_TASK_STATUSES = new Set(['done', 'cancelled'])
const CLOSED_TICKET_STATUSES = new Set(['resolved', 'closed', 'rejected', 'merged'])

export function moduleReadiness(
  module: { requiresTraining: boolean },
  items: ModuleItems,
): { ready: boolean; blockers: string[] } {
  const blockers: string[] = []

  const openTasks = items.tasks.filter((task) => !CLOSED_TASK_STATUSES.has(task.status))
  if (openTasks.length > 0) blockers.push(`Ανοιχτές εργασίες: ${openTasks.length}`)

  // Ένα converted ticket παρακολουθεί το task του. Όταν το task είναι συνδεδεμένο
  // στην ίδια ενότητα, η ανοιχτή δουλειά αναφέρεται ΜΙΑ φορά — ως εργασία.
  const linkedTaskIds = new Set(items.tasks.map((task) => task.id))
  const openTickets = items.tickets.filter((ticket) => {
    if (CLOSED_TICKET_STATUSES.has(ticket.status)) return false
    if (ticket.convertedTaskId !== null && linkedTaskIds.has(ticket.convertedTaskId)) return false
    return true
  })
  if (openTickets.length > 0) blockers.push(`Ανοιχτά αιτήματα υποστήριξης: ${openTickets.length}`)

  const openQuestions = items.questions.filter((question) => question.answeredAt === null)
  if (openQuestions.length > 0) blockers.push(`Αναπάντητα ερωτήματα πελάτη: ${openQuestions.length}`)

  if (module.requiresTraining) {
    const trainingDone = items.meetings.some(
      (meeting) => meeting.kind === 'training' && meeting.processed && meeting.publishedToPortal,
    )
    if (!trainingDone) blockers.push('Εκκρεμεί εκπαίδευση με δημοσιευμένη αποδελτίωση')
  }

  return { ready: blockers.length === 0, blockers }
}

export function projectCompletionGate(input: {
  modules: Array<{ title: string; systemKind: ModuleSystemKind | null; acceptanceStatus: string }>
  outOfContractItemCount: number
  unlinkedItemCount: number
}): { ready: boolean; blockers: string[] } {
  const blockers: string[] = []

  const realModules = input.modules.filter((module) => module.systemKind === null)
  if (realModules.length === 0) {
    blockers.push('Το έργο δεν έχει λειτουργικές ενότητες')
  }
  for (const module of realModules) {
    if (module.acceptanceStatus !== 'accepted') {
      blockers.push(`Η ενότητα «${module.title}» δεν έχει αποδοχή`)
    }
  }

  // Η Εκτός σύμβασης είναι ουρά εργασίας: γεμάτη σημαίνει δουλειά πάνω από τα
  // συμφωνημένα που δεν συμβασιοποιήθηκε. Η Εκτός scope δεν μπλοκάρει ποτέ.
  if (input.outOfContractItemCount > 0) {
    blockers.push(`Εκτός σύμβασης: ${input.outOfContractItemCount} αντικείμενα χωρίς συμβασιοποίηση`)
  }

  if (input.unlinkedItemCount > 0) {
    blockers.push(`Αντικείμενα χωρίς ενότητα: ${input.unlinkedItemCount}`)
  }

  return { ready: blockers.length === 0, blockers }
}
