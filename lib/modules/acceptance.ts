import { prisma } from '@/lib/prisma'
import { moduleReadiness } from './readiness'
import { buildAcceptanceSnapshot, hashSnapshot } from './snapshot'
import { toModuleItems, toSnapshotItems, type LoadedModuleItems } from './items'
import type { AcceptanceScope } from './types'

/**
 * Το αίτημα αποδοχής. Η γραμμή που γράφεται εδώ είναι το τεκμήριο — και μετά την
 * απάντηση δεν ενημερώνεται ποτέ (δες `recordAcceptanceResponse`).
 */

/** Το ελάχιστο που χρειάζεται ο έλεγχος διπλού αιτήματος — ώστε να ελέγχεται χωρίς βάση. */
export type AcceptanceTx = {
  acceptanceRequest: {
    findFirst(args: { where: Record<string, unknown> }): Promise<{ id: string } | null>
  }
}

/**
 * Ένα ανοιχτό αίτημα τη φορά.
 *
 * Ο έλεγχος γίνεται ΜΕΣΑ στο transaction, όχι πριν: δύο tabs που πατούν αποστολή
 * μαζί θα περνούσαν και τα δύο αν ρωτούσαμε νωρίτερα, και η ενότητα θα είχε δύο
 * τεκμήρια για το ίδιο πράγμα.
 */
export async function assertNoOpenRequest(
  tx: AcceptanceTx,
  where: { projectId: string; requirementId: string | null; scope: AcceptanceScope },
): Promise<void> {
  const existing = await tx.acceptanceRequest.findFirst({
    where: {
      projectId: where.projectId,
      requirementId: where.requirementId,
      scope: where.scope,
      status: 'pending',
    },
  })
  if (existing) {
    throw new Error('Υπάρχει ήδη αίτημα αποδοχής σε εκκρεμότητα. Ακύρωσέ το πρώτα ή περίμενε την απάντηση.')
  }
}

async function loadModuleItems(requirementId: string): Promise<LoadedModuleItems> {
  const [tasks, tickets, questions, meetings] = await Promise.all([
    prisma.taskRequirement.findMany({
      where: { requirementId },
      select: { task: { select: { id: true, title: true, status: true, visibility: true } } },
    }),
    prisma.ticketRequirement.findMany({
      where: { requirementId },
      select: { ticket: { select: { id: true, code: true, subject: true, status: true, taskId: true } } },
    }),
    prisma.customerQuestionRequirement.findMany({
      where: { requirementId },
      select: { question: { select: { id: true, question: true, answer: true, answeredAt: true } } },
    }),
    prisma.meetingRequirement.findMany({
      where: { requirementId },
      select: {
        kind: true,
        meetingNote: { select: { id: true, subject: true, startedAt: true, status: true, momVisibility: true } },
      },
    }),
  ])

  return {
    tasks: tasks.map((row) => row.task),
    tickets: tickets.map((row) => ({
      id: row.ticket.id,
      code: row.ticket.code,
      subject: row.ticket.subject,
      status: row.ticket.status,
      convertedTaskId: row.ticket.taskId,
    })),
    questions: questions.map((row) => row.question),
    meetings: meetings.map((row) => ({
      id: row.meetingNote.id,
      subject: row.meetingNote.subject,
      kind: row.kind,
      startedAt: row.meetingNote.startedAt,
      processed: row.meetingNote.status === 'ready',
      publishedToPortal: row.meetingNote.momVisibility === 'shared',
    })),
  }
}

/**
 * Παγώνει το τεκμήριο και στέλνει το αίτημα σε κατάσταση `pending`.
 *
 * Το snapshot φτιάχνεται ΜΕΣΑ στο transaction: αν η ενότητα αλλάζει την ίδια
 * στιγμή, το τεκμήριο δεν πιάνει μισή εικόνα.
 */
export async function createAcceptanceRequest(input: {
  projectId: string
  requirementId: string
  scope: Extract<AcceptanceScope, 'module'>
  requestedById: string
  requestedToId: string
  bodyHtml: string
  promptNotes: string | null
  price: number | null
  overrideReason: string | null
}): Promise<{ id: string }> {
  const loaded = await loadModuleItems(input.requirementId)

  return prisma.$transaction(async (tx) => {
    await assertNoOpenRequest(tx as unknown as AcceptanceTx, {
      projectId: input.projectId,
      requirementId: input.requirementId,
      scope: input.scope,
    })

    const module = await tx.projectRequirement.findFirst({
      where: { id: input.requirementId, projectId: input.projectId },
      select: { id: true, code: true, title: true, requiresTraining: true, systemKind: true },
    })
    if (!module) throw new Error('Η ενότητα δεν βρέθηκε σε αυτό το έργο.')
    if (module.systemKind !== null) {
      throw new Error('Οι μόνιμες ενότητες δεν ζητούν αποδοχή. Συμβασιοποίησε το περιεχόμενο πρώτα.')
    }

    const snapshot = buildAcceptanceSnapshot({
      module: { code: module.code, title: module.title },
      items: toSnapshotItems(loaded),
      takenAt: new Date(),
      price: input.price,
    })

    const { blockers } = moduleReadiness(module, toModuleItems(loaded))
    if (blockers.length > 0 && !input.overrideReason) {
      throw new Error(`Η ενότητα δεν είναι έτοιμη: ${blockers.join(' · ')}`)
    }

    const request = await tx.acceptanceRequest.create({
      data: {
        projectId: input.projectId,
        requirementId: input.requirementId,
        scope: input.scope,
        requestedById: input.requestedById,
        requestedToId: input.requestedToId,
        snapshot: snapshot as unknown as object,
        snapshotHash: hashSnapshot(snapshot),
        openItemsAtRequest: blockers.length > 0 ? blockers : undefined,
        overrideReason: input.overrideReason,
        priceAmount: input.price,
        promptNotes: input.promptNotes,
        bodyHtml: input.bodyHtml,
      },
      select: { id: true },
    })

    await tx.projectRequirement.update({
      where: { id: input.requirementId },
      data: { acceptanceStatus: 'pending' },
    })

    return request
  })
}
