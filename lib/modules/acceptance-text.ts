import type { AcceptanceSnapshot } from './snapshot'
import type { AcceptanceScope } from './types'

/**
 * Το κείμενο αποδοχής.
 *
 * Χτίζεται ΑΠΟΚΛΕΙΣΤΙΚΑ από το snapshot, με σταθερές ελληνικές διατυπώσεις: τα
 * στοιχεία του έργου φεύγουν αυτούσια, χωρίς να περάσουν από μοντέλο. Κανένα
 * κείμενο δεν παράγεται από AI — ό,τι διαβάζει ο πελάτης είναι ή δικό μας
 * σταθερό κείμενο ή οι τίτλοι που έχουν ήδη καταγραφεί στο έργο.
 *
 * Όλα τα δυναμικά κομμάτια περνούν από escapeHtml, ώστε τίτλος ή σημείωση να
 * μην μπορεί να εκτελεστεί στην πύλη ή στο email. Το αποτέλεσμα είναι προσχέδιο
 * — ο χρήστης το επεξεργάζεται πριν φύγει.
 */

export type AcceptanceTextInput = {
  projectName: string
  companyName: string
  snapshot: AcceptanceSnapshot
  trainingDone: boolean
  promptNotes: string | null
  scope: AcceptanceScope
}

const SCOPE_INTRO: Record<AcceptanceScope, string> = {
  module: 'ολοκληρώσαμε την παρακάτω λειτουργική ενότητα του έργου και σας ζητούμε την αποδοχή της',
  project: 'ολοκληρώσαμε το έργο και σας ζητούμε την αποδοχή της συνολικής παράδοσης',
}

const SCOPE_ASK: Record<AcceptanceScope, string> = {
  module: 'Παρακαλούμε δηλώστε την αποδοχή της ενότητας ή γράψτε μας τις επιφυλάξεις σας.',
  project: 'Παρακαλούμε δηλώστε την αποδοχή της παράδοσης ή γράψτε μας τις επιφυλάξεις σας.',
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function paragraph(text: string): string {
  return `<p>${escapeHtml(text)}</p>`
}

/** Ενότητα με λίστα — παραλείπεται όταν δεν υπάρχουν στοιχεία. */
function section(heading: string, lines: string[]): string {
  if (lines.length === 0) return ''
  const items = lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('\n')
  return `<p><strong>${escapeHtml(heading)}</strong></p>\n<ul>\n${items}\n</ul>`
}

/** Pure: το HTML σώμα του μηνύματος αποδοχής, από τα δεδομένα του έργου. */
export function buildAcceptanceText(input: AcceptanceTextInput): string {
  const { snapshot } = input
  const blocks: string[] = [
    paragraph(
      `Αξιότιμοι συνεργάτες της ${input.companyName}, στο πλαίσιο του έργου «${input.projectName}» ${SCOPE_INTRO[input.scope]}.`,
    ),
    paragraph(`Ενότητα: ${snapshot.moduleCode} — ${snapshot.moduleTitle}`),
    section('Εργασίες που παραδόθηκαν', snapshot.tasks.map((task) => task.title)),
    section(
      'Αιτήματα υποστήριξης που έκλεισαν',
      snapshot.tickets.map((ticket) => `${ticket.code}: ${ticket.subject}`),
    ),
    section('Ερωτήματα που απαντήθηκαν', snapshot.questions.map((question) => question.question)),
    section('Συσκέψεις και εκπαιδεύσεις', snapshot.meetings.map((meeting) => meeting.subject)),
  ]

  if (snapshot.internalCounts.tasks > 0 || snapshot.internalCounts.meetings > 0) {
    blocks.push(
      paragraph(
        `Πέραν των ανωτέρω, υλοποιήθηκαν ${snapshot.internalCounts.tasks} εσωτερικές εργασίες και ${snapshot.internalCounts.meetings} εσωτερικές συσκέψεις που δεν παρατίθενται αναλυτικά.`,
      ),
    )
  }

  if (input.trainingDone) {
    blocks.push(paragraph('Η εκπαίδευση των χρηστών έχει πραγματοποιηθεί.'))
  }

  if (snapshot.price) {
    blocks.push(
      paragraph(
        `Αξία: ${snapshot.price.amount} ${snapshot.price.currency}, καθαρή αξία χωρίς ΦΠΑ.`,
      ),
    )
  }

  // Η σημείωση του υπεύθυνου φεύγει αυτούσια, όπως τη γράφει.
  if (input.promptNotes?.trim()) {
    blocks.push(paragraph(input.promptNotes.trim()))
  }

  blocks.push(paragraph(SCOPE_ASK[input.scope]))

  return blocks.filter((block) => block.length > 0).join('\n')
}
