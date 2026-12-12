import { NextRequest, NextResponse } from 'next/server'
import { runTicketAutoClose } from '@/lib/reminders/ticket-autoclose'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Αυτόματο κλείσιμο ολοκληρωμένων tickets που ο πελάτης δεν επιβεβαίωσε.
 * Τρέχει μία φορά την ημέρα μέσα σε εργάσιμες ώρες· ο κανόνας (προειδοποίηση,
 * μετά κλείσιμο) ζει στο lib/reminders/ticket-autoclose.ts και κρατά την κατάσταση
 * σε TicketEvent, οπότε δεύτερη εκτέλεση την ίδια ημέρα δεν στέλνει δεύτερο email.
 *
 * Auth: CRON_SECRET ως Authorization: Bearer <secret> ή ?secret=<secret>
 * (ίδιο μοτίβο με /api/cron/question-reminders).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 })
  }
  const auth = req.headers.get('authorization') ?? ''
  const provided = auth.startsWith('Bearer ') ? auth.slice(7) : new URL(req.url).searchParams.get('secret')
  if (provided !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const result = await runTicketAutoClose()
  return NextResponse.json(result)
}
