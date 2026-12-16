import { richTextToPlain } from '@/lib/rich-text'

export type TicketDescriptionSource = {
  code: string
  body: string
  reporterEmail: string
  originUrl: string
}

/**
 * A converted task always starts from the customer's verbatim request.
 * AI analysis remains on the ticket as employee-only triage metadata and is
 * deliberately not accepted as an input here.
 */
export function buildTicketTaskDescription(ticket: TicketDescriptionSource): string {
  return `${richTextToPlain(ticket.body)}\n\n---\nΑπό ticket ${ticket.code} (${ticket.reporterEmail})\nΣελίδα: ${ticket.originUrl.slice(0, 500)}`
}
