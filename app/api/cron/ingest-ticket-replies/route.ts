import { NextRequest, NextResponse } from 'next/server'
import { ingestTicketReplies } from '@/lib/tickets/reply-ingest'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Διαβάζει το shared mailbox και καταχωρεί τις απαντήσεις πελατών στα tickets.
 *
 * Cron (όχι κουμπί): τα ticket emails υπόσχονται στον πελάτη ότι η απάντησή του
 * «θα καταχωριστεί αυτόματα». Το ingest των έργων είναι χειροκίνητο γιατί εκεί ο
 * χρήστης εγκρίνει προτάσεις LLM ανά μήνυμα· εδώ δεν υπάρχει τίποτα να εγκριθεί.
 *
 * Auth: CRON_SECRET ως Authorization: Bearer <secret> ή ?secret=<secret>
 * (ίδιο μοτίβο με /api/cron/analyze-tickets). Idempotent — τρέξε το όσο θέλεις.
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

  try {
    const result = await ingestTicketReplies()
    return NextResponse.json(result)
  } catch (err) {
    console.error('[cron] ingest-ticket-replies failed', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ingest_failed' },
      { status: 500 },
    )
  }
}
