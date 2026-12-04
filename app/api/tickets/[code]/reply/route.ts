import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { checkRateLimit } from '@/lib/tickets/source-auth'
import { recordReporterReply } from '@/lib/tickets/reporter-reply'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const token = req.nextUrl.searchParams.get('token')
  if (!token) return NextResponse.json({ error: 'missing_token' }, { status: 401 })

  const ticket = await prisma.ticket.findUnique({
    where: { code },
    select: { id: true, publicToken: true, status: true },
  })
  if (!ticket || ticket.publicToken !== token) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (['closed', 'rejected', 'merged'].includes(ticket.status)) {
    return NextResponse.json({ error: 'ticket_closed' }, { status: 409 })
  }
  if (!checkRateLimit(`reply:${ticket.id}`, 10, 3_600_000)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })

  let body: string
  try {
    const json = (await req.json()) as { body?: unknown }
    body = String(json.body ?? '').trim().slice(0, 3000)
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 422 })
  }
  if (!body) return NextResponse.json({ error: 'empty_body' }, { status: 422 })

  // Καταχώριση + επαναφορά κατάστασης + ειδοποίηση ομάδας: κοινά με το email ingest.
  await recordReporterReply({ ticketId: ticket.id, body })

  return NextResponse.json({ ok: true })
}
