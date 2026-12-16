/**
 * Αναλυτική αναφορά χρεώσιμων ωρών — μία γραμμή ανά εργασία/ticket.
 *
 * Οι ώρες καταχωρούνται στο Task.billableHours (διάλογος «Χρεώσιμες ώρες
 * πελάτη» στην ολοκλήρωση). Οι υπόλοιπες αναφορές δείχνουν μόνο αθροίσματα —
 * εδώ φαίνεται ΑΠΟ ΠΟΥ βγαίνει το άθροισμα, ώστε να ελέγχεται και να τιμολογείται.
 *
 * Όπως και στην αναφορά έργων, μετράνε μόνο οι εργασίες που ολοκληρώθηκαν ΜΕΣΑ
 * στην περίοδο (completedAt): η ώρα ανήκει στην περίοδο που κλείστηκε η εργασία.
 */
import { prisma } from '@/lib/prisma'
import type { ReportScope } from './shared'

export type HoursEntry = {
  taskId: string
  projectId: string
  projectName: string
  projectColor: string
  title: string
  /** Κωδικός του ticket από το οποίο προέκυψε η εργασία, αν προέκυψε έτσι. */
  ticketCode: string | null
  completedAt: string
  hours: number
  completedBy: string
}

export type HoursProjectTotal = {
  projectId: string
  projectName: string
  projectColor: string
  hours: number
  entries: number
}

export type HoursReport = {
  entries: HoursEntry[]
  byProject: HoursProjectTotal[]
  totalHours: number
  ticketHours: number
}

export const round1 = (n: number) => Math.round(n * 10) / 10

export async function buildHoursReport(scope: ReportScope): Promise<HoursReport> {
  const { range, userId, isPrivileged } = scope

  const tasks = await prisma.task.findMany({
    where: {
      mergedIntoId: null,
      status: { not: 'cancelled' },
      billableHours: { gt: 0 },
      completedAt: { gte: range.from, lte: range.to },
      ...(isPrivileged
        ? {}
        : { project: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] } }),
    },
    orderBy: { completedAt: 'desc' },
    select: {
      id: true,
      title: true,
      billableHours: true,
      completedAt: true,
      project: { select: { id: true, name: true, color: true } },
      ticket: { select: { code: true } },
      // Ποιος πάτησε «ολοκληρώθηκε» — όχι ποιος είναι ανατεθειμένος.
      activities: {
        where: { action: 'completed' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { actor: { select: { name: true, email: true } } },
      },
      assignees: { take: 1, select: { user: { select: { name: true, email: true } } } },
    },
  })

  const entries: HoursEntry[] = tasks.map((t) => {
    const actor = t.activities[0]?.actor ?? t.assignees[0]?.user ?? null
    return {
      taskId: t.id,
      projectId: t.project.id,
      projectName: t.project.name,
      projectColor: t.project.color,
      title: t.title,
      ticketCode: t.ticket?.code ?? null,
      completedAt: t.completedAt!.toISOString(),
      hours: t.billableHours ?? 0,
      completedBy: actor ? (actor.name ?? actor.email) : '—',
    }
  })

  return {
    entries,
    byProject: summarizeByProject(entries),
    totalHours: round1(entries.reduce((a, e) => a + e.hours, 0)),
    ticketHours: round1(entries.filter((e) => e.ticketCode).reduce((a, e) => a + e.hours, 0)),
  }
}

/** Αθροίσματα ανά έργο, φθίνουσα σειρά ωρών. Εξαγώγιμο για να ελέγχεται χωρίς βάση. */
export function summarizeByProject(entries: HoursEntry[]): HoursProjectTotal[] {
  const map = new Map<string, HoursProjectTotal>()
  for (const e of entries) {
    const row = map.get(e.projectId) ?? {
      projectId: e.projectId,
      projectName: e.projectName,
      projectColor: e.projectColor,
      hours: 0,
      entries: 0,
    }
    row.hours += e.hours
    row.entries += 1
    map.set(e.projectId, row)
  }
  return [...map.values()]
    .map((r) => ({ ...r, hours: round1(r.hours) }))
    .sort((a, b) => b.hours - a.hours || a.projectName.localeCompare(b.projectName, 'el'))
}
