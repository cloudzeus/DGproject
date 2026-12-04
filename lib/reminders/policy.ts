export const FRIENDLY_REMINDER_KINDS = ['progress', 'clarification', 'evaluation'] as const

export type FriendlyReminderKind = (typeof FRIENDLY_REMINDER_KINDS)[number]
export type TicketReminderKind = Exclude<FriendlyReminderKind, 'progress'>

export function parseFriendlyReminderKind(value: unknown): FriendlyReminderKind | null {
  if (value === undefined || value === null || value === '') return 'progress'
  return FRIENDLY_REMINDER_KINDS.includes(value as FriendlyReminderKind)
    ? (value as FriendlyReminderKind)
    : null
}

export function parseTicketReminderKind(value: unknown): TicketReminderKind | null {
  if (value === undefined || value === null || value === '') return 'clarification'
  return value === 'clarification' || value === 'evaluation' ? value : null
}

export function defaultFriendlyReminderMessage(kind: FriendlyReminderKind): string {
  switch (kind) {
    case 'clarification':
      return 'Μια μικρή υπενθύμιση: χρειαζόμαστε την απάντηση ή τη διευκρίνισή σου για να προχωρήσουμε.'
    case 'evaluation':
      return 'Μια μικρή υπενθύμιση: παρακαλώ αξιολόγησε το αποτέλεσμα και επιβεβαίωσε αν μπορούμε να ολοκληρώσουμε την εργασία.'
    case 'progress':
      return 'Μια μικρή υπενθύμιση για την πορεία αυτής της εργασίας. Παρακαλώ ενημέρωσέ μας για την εξέλιξή της.'
  }
}

export function friendlyReminderSubject(kind: FriendlyReminderKind, title: string): string {
  switch (kind) {
    case 'clarification':
      return `Χρειαζόμαστε μια απάντηση: ${title}`
    case 'evaluation':
      return `Αξιολόγηση για ολοκλήρωση: ${title}`
    case 'progress':
      return `Υπενθύμιση: ${title}`
  }
}

export function friendlyReminderNotification(kind: FriendlyReminderKind): {
  title: string
  type: 'due_soon' | 'question' | 'approval'
} {
  switch (kind) {
    case 'clarification':
      return { title: 'Friendly reminder — ζητείται απάντηση', type: 'question' }
    case 'evaluation':
      return { title: 'Friendly reminder — ζητείται αξιολόγηση', type: 'approval' }
    case 'progress':
      return { title: 'Friendly reminder — πορεία εργασίας', type: 'due_soon' }
  }
}

/**
 * Shared recipient policy for the task board and the project task modal.
 * Evaluation belongs to requesters (creator only as a legacy fallback), while
 * progress/clarification belongs to implementers. The actor never self-reminds.
 */
export function selectFriendlyReminderRecipients<T extends { id: string }>(input: {
  kind: FriendlyReminderKind
  actorId: string
  assignees: T[]
  requesters: T[]
  creator?: T | null
}): T[] {
  const source = input.kind === 'evaluation'
    ? input.requesters.length > 0
      ? input.requesters
      : input.creator
        ? [input.creator]
        : []
    : input.assignees

  const seen = new Set<string>()
  return source.filter((recipient) => {
    if (recipient.id === input.actorId || seen.has(recipient.id)) return false
    seen.add(recipient.id)
    return true
  })
}
