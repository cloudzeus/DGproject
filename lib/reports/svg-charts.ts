/**
 * SVG γραφήματα για εκτυπώσιμες αναφορές.
 *
 * Χωρίς βιβλιοθήκη και χωρίς runtime: η έξοδος είναι συμβολοσειρά που μπαίνει
 * μέσα στο HTML και τυπώνεται σωστά σε PDF — κάτι που τα γραφήματα React
 * (recharts) δεν κάνουν, γιατί χρειάζονται browser που τρέχει JavaScript.
 *
 * Κάθε στήλη/μπάρα φέρει τη δική της ετικέτα: σε τυπωμένο χαρτί δεν υπάρχει
 * hover, οπότε ο αριθμός πρέπει να είναι ήδη εκεί.
 */
export const CHART_COLORS = {
  blue: '#257de0',
  orange: '#f47230',
  aqua: '#00b894',
  good: '#0aac23',
  warn: '#fbb315',
  crit: '#dc3c3d',
  ink: '#191919',
  ink2: '#666',
  grid: '#e7e7e7',
  base: '#c2c2c2',
} as const

const esc = (s: unknown): string =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Μέγιστο που δεν γίνεται ποτέ 0 ή -Infinity, ώστε καμία διαίρεση να μη σκάει. */
const safeMax = (values: number[], given?: number): number => {
  const candidate = given ?? (values.length ? Math.max(...values) : 0)
  return candidate > 0 ? candidate : 1
}

/** Ορθογώνιο με στρογγυλεμένη κορυφή, πατημένο στη βάση. */
function barUp(x: number, y: number, w: number, h: number, fill: string, r = 4): string {
  if (h <= 0) return ''
  const rr = Math.min(r, w / 2, h)
  return `<path d="M${x} ${y + h} V${y + rr} a${rr} ${rr} 0 0 1 ${rr} ${-rr} h${w - 2 * rr} a${rr} ${rr} 0 0 1 ${rr} ${rr} V${y + h} Z" fill="${fill}"/>`
}

/** Ορθογώνιο με στρογγυλεμένο δεξί άκρο. */
function barRight(x: number, y: number, w: number, h: number, fill: string, r = 4): string {
  if (w <= 0) return ''
  const rr = Math.min(r, h / 2, w)
  return `<path d="M${x} ${y} h${w - rr} a${rr} ${rr} 0 0 1 ${rr} ${rr} v${h - 2 * rr} a${rr} ${rr} 0 0 1 ${-rr} ${rr} H${x} Z" fill="${fill}"/>`
}

export type Series = { name: string; color: string; v: number[] }

/** Κατακόρυφες ομαδοποιημένες στήλες. */
export function groupedBars(
  cats: string[],
  series: Series[],
  { w = 560, h = 160, max, ticks = 4, gl = 34, gt = 14, gb = 26 }: {
    w?: number; h?: number; max?: number; ticks?: number; gl?: number; gt?: number; gb?: number
  } = {},
): string {
  if (cats.length === 0 || series.length === 0) {
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img"></svg>`
  }
  const top = safeMax(series.flatMap((s) => s.v), max)
  // Με top=1 και ticks=4 ο άξονας θα έγραφε 0, 0, 1, 1, 1 — μία γραμμή ανά
  // ακέραια μονάδα όταν οι μονάδες είναι λιγότερες από τις γραμμές.
  const steps = Math.max(1, Math.min(ticks, Math.ceil(top)))
  const pw = w - gl - 6
  const ph = h - gt - gb
  const y0 = gt + ph
  const band = pw / cats.length
  const bw = Math.max(2, Math.min(22, (band - 10) / series.length))
  let o = ''

  for (let i = 0; i <= steps; i++) {
    const y = y0 - (ph * i) / steps
    o += `<line x1="${gl}" y1="${y.toFixed(1)}" x2="${w - 6}" y2="${y.toFixed(1)}" stroke="${i ? CHART_COLORS.grid : CHART_COLORS.base}" stroke-width="1"/>`
    o += `<text x="${gl - 5}" y="${(y + 3).toFixed(1)}" fill="${CHART_COLORS.ink2}" font-size="8" text-anchor="end">${Math.round((top * i) / steps)}</text>`
  }

  cats.forEach((c, ci) => {
    const gx = gl + band * ci + (band - bw * series.length - 2 * (series.length - 1)) / 2
    series.forEach((s, si) => {
      const v = s.v[ci] ?? 0
      const bh = (ph * v) / top
      const x = gx + si * (bw + 2)
      o += barUp(x, y0 - bh, bw, bh, s.color)
      if (v) {
        o += `<text x="${(x + bw / 2).toFixed(1)}" y="${(y0 - bh - 3).toFixed(1)}" fill="${CHART_COLORS.ink2}" font-size="7.5" text-anchor="middle">${v}</text>`
      }
    })
    o += `<text x="${(gl + band * ci + band / 2).toFixed(1)}" y="${y0 + 11}" fill="${CHART_COLORS.ink2}" font-size="7.5" text-anchor="middle">${esc(c)}</text>`
  })

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img">${o}</svg>`
}

export type BarRow = { label: string; v: number; color?: string; note?: string }

/** Οριζόντιες μπάρες με ετικέτα αριστερά και τιμή δεξιά. */
export function horizontalBars(
  rows: BarRow[],
  { w = 560, rh = 19, gl = 150, max, unit = '' }: {
    w?: number; rh?: number; gl?: number; max?: number; unit?: string
  } = {},
): string {
  const height = rows.length * rh + 6
  if (rows.length === 0) {
    return `<svg viewBox="0 0 ${w} ${height}" width="100%" height="${height}" role="img"></svg>`
  }
  const top = safeMax(rows.map((r) => r.v), max)
  const pw = w - gl - 54
  let o = ''

  rows.forEach((r, i) => {
    const y = i * rh + 3
    const bw = (pw * r.v) / top
    o += `<text x="${gl - 6}" y="${y + 10}" fill="${CHART_COLORS.ink}" font-size="8" text-anchor="end">${esc(r.label)}</text>`
    o += barRight(gl, y, Math.max(bw, r.v ? 2 : 0), 12, r.color ?? CHART_COLORS.blue)
    o += `<text x="${(gl + Math.max(bw, 2) + 5).toFixed(1)}" y="${y + 10}" fill="${CHART_COLORS.ink2}" font-size="7.8">${r.v}${esc(unit)}${r.note ? ' · ' + esc(r.note) : ''}</text>`
  })

  return `<svg viewBox="0 0 ${w} ${height}" width="100%" height="${height}" role="img">${o}</svg>`
}

export type StackRow = { label: string; a: number; b: number }

/** Οριζόντιες μπάρες δύο τμημάτων: a = απαντημένα, b = σε αναμονή. */
export function stackedBars(
  rows: StackRow[],
  { w = 560, rh = 21, gl = 150, ca = CHART_COLORS.good, cb = CHART_COLORS.crit }: {
    w?: number; rh?: number; gl?: number; ca?: string; cb?: string
  } = {},
): string {
  const height = rows.length * rh + 6
  if (rows.length === 0) {
    return `<svg viewBox="0 0 ${w} ${height}" width="100%" height="${height}" role="img"></svg>`
  }
  const top = safeMax(rows.map((r) => r.a + r.b))
  const pw = w - gl - 58
  let o = ''

  rows.forEach((r, i) => {
    const y = i * rh + 3
    const wa = (pw * r.a) / top
    const wb = (pw * r.b) / top
    o += `<text x="${gl - 6}" y="${y + 11}" fill="${CHART_COLORS.ink}" font-size="8" text-anchor="end">${esc(r.label)}</text>`
    if (r.a) o += `<rect x="${gl}" y="${y}" width="${wa.toFixed(1)}" height="13" fill="${ca}" rx="${r.b ? 0 : 4}"/>`
    if (r.a >= 2) o += `<text x="${(gl + wa / 2).toFixed(1)}" y="${y + 10}" fill="#fff" font-size="7.6" text-anchor="middle">${r.a}</text>`
    if (r.b) {
      o += barRight(gl + wa + (r.a ? 2 : 0), y, wb, 13, cb)
      o += `<text x="${(gl + wa + wb + 8).toFixed(1)}" y="${y + 10}" fill="${CHART_COLORS.crit}" font-size="7.8" font-weight="600">${r.b} αναπ.</text>`
    } else {
      o += `<text x="${(gl + wa + 8).toFixed(1)}" y="${y + 10}" fill="${CHART_COLORS.ink2}" font-size="7.8">πλήρως απαντημένα</text>`
    }
  })

  return `<svg viewBox="0 0 ${w} ${height}" width="100%" height="${height}" role="img">${o}</svg>`
}
