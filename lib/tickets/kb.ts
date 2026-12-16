import { prisma } from '@/lib/prisma'
import { richTextToPlain } from '@/lib/rich-text'

/**
 * Όταν ολοκληρωθεί το task ενός ticket, ετοιμάζεται προσχέδιο εγγραφής γνωσιακής
 * βάσης ΑΠΟ ΤΑ ΚΑΤΑΓΕΓΡΑΜΜΕΝΑ ΚΕΙΜΕΝΑ: τίτλος = το θέμα του ticket, πρόβλημα =
 * το αυθεντικό αίτημα του πελάτη, λύση = ό,τι έγραψε ο τεχνικός. Καμία κλήση σε
 * μοντέλο — ό,τι βλέπει και δημοσιεύει ο διαχειριστής είναι αυτούσιο.
 *
 * Το προσχέδιο μένει ως TicketEvent(kb_draft) — ΟΧΙ ως KnowledgeEntry — μέχρι να
 * το ελέγξει και να το εγκρίνει διαχειριστής μέσω του saveKnowledgeEntry (spec §4).
 * Κατηγορία και tags τα επιλέγει ο διαχειριστής στη φόρμα.
 */
export async function generateKbDraft(ticketId: string): Promise<void> {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { id: true, subject: true, body: true, resolutionSummary: true },
  })
  if (!ticket) return

  const draft = {
    title: ticket.subject.slice(0, 190),
    problem: richTextToPlain(ticket.body).slice(0, 4000),
    solution: richTextToPlain(ticket.resolutionSummary).slice(0, 4000),
    tags: [] as string[],
    categoryId: null,
    newCategoryName: null,
  }

  await prisma.ticketEvent.create({
    data: { ticketId: ticket.id, type: 'kb_draft', payload: JSON.stringify(draft) },
  })
}
