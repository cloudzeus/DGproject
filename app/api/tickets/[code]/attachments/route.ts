import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { getPortalScope } from '@/lib/portal/scope'
import { checkRateLimit } from '@/lib/tickets/source-auth'
import { readTicketFiles, storeTicketAttachments } from '@/lib/tickets/attachments'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const CLOSED = ['closed', 'rejected', 'merged']

/**
 * Ανέβασμα συνημμένων σε υπάρχον ticket, από την ομάδα ή από τον πελάτη.
 * Τα συνημμένα του ticket είναι κοινά: ό,τι ανεβάζει η ομάδα το βλέπει και ο
 * πελάτης στο portal. Εσωτερικά αρχεία δεν ανεβαίνουν εδώ.
 */
export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ ok: false, error: 'Απαιτείται σύνδεση.' }, { status: 401 })

  const ticket = await prisma.ticket.findUnique({
    where: { code },
    select: { id: true, code: true, status: true, reporterEmail: true },
  })
  if (!ticket) return NextResponse.json({ ok: false, error: 'Το αίτημα δεν βρέθηκε.' }, { status: 404 })

  const role = session.user.role
  const isTeam = session.user.userType === 'employee' && (role === 'admin' || role === 'manager')
  if (!isTeam) {
    // Ο πελάτης περνά μόνο μέσω scope — ποτέ μέσω του id/code που στέλνει ο client.
    const scope = await getPortalScope(session.user.id)
    if (!scope || !scope.emails.includes(ticket.reporterEmail.trim().toLowerCase())) {
      return NextResponse.json({ ok: false, error: 'Το αίτημα δεν βρέθηκε.' }, { status: 404 })
    }
    if (CLOSED.includes(ticket.status)) {
      return NextResponse.json({ ok: false, error: 'Το αίτημα έχει κλείσει.' }, { status: 409 })
    }
  }

  if (!checkRateLimit(`ticket-upload:${session.user.id}`, 30, 3_600_000)) {
    return NextResponse.json({ ok: false, error: 'Πολλά ανεβάσματα σε σύντομο διάστημα.' }, { status: 429 })
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ ok: false, error: 'Τα αρχεία δεν διαβάστηκαν.' }, { status: 400 })
  }
  const files = form.getAll('files').filter((value): value is File => value instanceof File && value.size > 0)
  const checked = await readTicketFiles(files)
  if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 422 })

  let count: number
  try {
    count = await storeTicketAttachments({ ticketId: ticket.id, code: ticket.code, files: checked.files })
  } catch (error) {
    console.error('[tickets] attachment upload failed:', error)
    return NextResponse.json({ ok: false, error: 'Το ανέβασμα απέτυχε. Δοκιμάστε ξανά.' }, { status: 502 })
  }

  await prisma.ticketEvent
    .create({
      data: {
        ticketId: ticket.id,
        type: 'attachment_added',
        actorId: session.user.id,
        payload: JSON.stringify({ by: isTeam ? 'team' : 'customer', names: checked.files.map((f) => f.name) }),
      },
    })
    .catch(() => {})

  return NextResponse.json({ ok: true, count }, { status: 201 })
}
