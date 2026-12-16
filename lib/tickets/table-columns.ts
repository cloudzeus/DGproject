/**
 * Ποιες στήλες του πίνακα tickets φεύγουν όταν ο πίνακας στενεύει.
 *
 * Κανόνας DG design system: οριζόντιο scroll σε πίνακα = απόκρυψη στηλών, όχι
 * scrollbar. Η απόφαση παίρνεται από το πλάτος του ΙΔΙΟΥ του πίνακα (ο πίνακας
 * στενεύει και όταν ανοίγει το sidebar, χωρίς να αλλάξει το viewport).
 *
 * Τα πλάτη είναι το άνετο ελάχιστο κάθε στήλης σε px, με το padding της.
 */
export const OPTIONAL_COLUMNS = [
  // Σειρά = σειρά απόκρυψης· πρώτη η λιγότερο κρίσιμη.
  { key: 'source', label: 'Πηγή', width: 140 },
  { key: 'category', label: 'Κατηγορία', width: 140 },
  { key: 'createdAt', label: 'Υποβλήθηκε', width: 150 },
  // Τελευταίος να φύγει: μόνο σε κινητό, όπου αλλιώς θα κοβόταν η στήλη ενεργειών.
  { key: 'code', label: 'Κωδικός', width: 110 },
] as const

export type OptionalColumnKey = (typeof OPTIONAL_COLUMNS)[number]['key']

/** Checkbox/ανάπτυξη + Θέμα + Κατάσταση + ενέργειες: δεν κρύβονται ποτέ. */
export const REQUIRED_COLUMNS_WIDTH = 510

/** Οι στήλες που δεν χωράνε σε πίνακα πλάτους `width` px (0 = άγνωστο ακόμη). */
export function hiddenColumnsFor(width: number): Set<OptionalColumnKey> {
  const hidden = new Set<OptionalColumnKey>()
  if (!width) return hidden
  let needed = REQUIRED_COLUMNS_WIDTH + OPTIONAL_COLUMNS.reduce((sum, c) => sum + c.width, 0)
  for (const c of OPTIONAL_COLUMNS) {
    if (needed <= width) break
    hidden.add(c.key)
    needed -= c.width
  }
  return hidden
}
