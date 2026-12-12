import { NextRequest, NextResponse } from 'next/server'
import { runQuestionReminders } from '@/lib/reminders/question-reminders'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Αυτόματες υπενθυμίσεις αναπάντητων ερωτημάτων (πύλης και εργασιών).
 * Τρέχει μία φορά την ημέρα μέσα σε εργάσιμες ώρες· ο κανόνας των 2 εργάσιμων
 * ζει στο lib/reminders/question-reminders.ts, οπότε πολλαπλές εκτελέσεις την
 * ίδια ημέρα δεν στέλνουν διπλές υπενθυμίσεις.
 *
 * Auth: CRON_SECRET ως Authorization: Bearer <secret> ή ?secret=<secret>
 * (ίδιο μοτίβο με /api/cron/analyze-tickets).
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

  const result = await runQuestionReminders()
  return NextResponse.json(result)
}
