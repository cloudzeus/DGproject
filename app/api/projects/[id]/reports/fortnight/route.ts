/**
 * Λήψη της 15ήμερης αναφοράς έργου ως PDF.
 *
 * Το έγγραφο προορίζεται για πελάτη, αλλά το κατεβάζει η ομάδα: περιέχει
 * στοιχεία για τον χρόνο απόκρισης του ίδιου του πελάτη και ονόματα
 * παραληπτών. Γι' αυτό εδώ — και μόνο εδώ — αποκλείονται οι λογαριασμοί
 * πελατών και προμηθευτών, ακόμη κι αν είναι μέλη του έργου.
 */
import { htmlToPdf } from '@/lib/pdf'
import { requireProjectReporter } from '@/lib/reports/access'
import { loadFortnightData } from '@/lib/reports/fortnight/data'
import { buildFortnightHtml } from '@/lib/reports/fortnight/html'
import { buildFortnightMetrics } from '@/lib/reports/fortnight/metrics'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const STATUS: Record<string, number> = {
  Unauthorized: 401,
  Forbidden: 403,
  'Project not found': 404,
}

/** Λατινικό, ακίνδυνο για όνομα αρχείου· τα ελληνικά δεν επιβιώνουν εδώ. */
function slug(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'ergo'
  )
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const user = await requireProjectReporter(id)
    if (user.userType !== 'employee') {
      return new Response('Forbidden', { status: 403 })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Forbidden'
    return new Response(message, { status: STATUS[message] ?? 403 })
  }

  try {
    const data = await loadFortnightData(id)
    if (!data) return new Response('Project not found', { status: 404 })

    const metrics = buildFortnightMetrics(data.input)
    const html = buildFortnightHtml({ project: data.project, metrics })
    const pdf = await htmlToPdf(html, `${data.project.name} · 15ήμερη αναφορά`)

    // Τοπική ημερομηνία, όπως παντού στο έγγραφο: το toISOString θα έδινε
    // την προηγούμενη ημέρα σε λήψη μετά τα μεσάνυχτα ώρα Ελλάδας.
    const d = metrics.to
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const name = `anafora-15imerou-${data.project.code ? slug(data.project.code) : slug(data.project.name)}-${date}.pdf`

    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    console.error('[reports/fortnight]', error)
    return new Response(
      'Η αναφορά δεν μπόρεσε να παραχθεί. Δοκιμάστε ξανά ή επικοινωνήστε με τη διαχείριση.',
      { status: 500 },
    )
  }
}
