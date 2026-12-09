/**
 * Το έγγραφο A4 της 15ήμερης αναφοράς.
 *
 * Παράγεται ως αυτοτελές HTML και τυπώνεται σε PDF από τον Chromium. Το στυλ
 * είναι εκτυπωτικό (mm, @page), όχι οθόνης: οι ενότητες ρέουν και σπάνε μόνες
 * τους, ώστε μικρό έργο να μη βγάζει μισοάδειες σελίδες.
 *
 * ΚΑΝΕΝΑ κείμενο εδώ δεν γράφεται από AI — πάει σε πελάτη.
 */
import { CHART_COLORS as C, groupedBars, horizontalBars, stackedBars } from '@/lib/reports/svg-charts'
import type { FortnightProject } from './data'
import type { Bucket, FortnightMetrics, ResponseStats } from './metrics'

const HOUR_MS = 3_600_000
const WORK_DAY_MS = 9.5 * HOUR_MS

const esc = (s: unknown): string =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Ελληνικό δεκαδικό: υποδιαστολή κόμμα. */
const num = (n: number, digits = 1): string =>
  n.toFixed(digits).replace(/\.0$/, '').replace('.', ',')

/**
 * Ένα ερώτημα μπορεί να είναι ολόκληρη λίστα σημείων· άκοπο θα έπιανε σελίδα
 * μόνο του. Το πλήρες κείμενο υπάρχει στην πύλη, όπου η αναφορά παραπέμπει.
 */
const QUESTION_MAX = 500
const trim = (s: string): string =>
  s.length <= QUESTION_MAX ? s : s.slice(0, QUESTION_MAX).trimEnd() + '…'

const date = (d: Date): string => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
const shortDate = (d: Date): string => `${d.getDate()}/${d.getMonth() + 1}`

const days = (n: number): string =>
  n < 1 ? 'ίδια ημέρα' : `${num(n)} ${n === 1 ? 'ημέρα' : 'ημέρες'}`

const STATUS_COLOR: Record<string, string> = {
  ok: C.good, prog: C.blue, wait: C.warn, recv: C.ink2,
}

function section(title: string, body: string): string {
  return `<section><h2>${esc(title)}</h2>${body}</section>`
}

function figure(title: string, svg: string, caption?: string, legend?: string): string {
  return `<div class="fig"><div class="ft">${esc(title)}</div>${legend ?? ''}${svg}${
    caption ? `<figcaption>${esc(caption)}</figcaption>` : ''
  }</div>`
}

function legend(items: { color: string; label: string }[]): string {
  return `<div class="lg">${items
    .map((i) => `<span><i style="background:${i.color}"></i>${esc(i.label)}</span>`)
    .join('')}</div>`
}

const bucketChart = (buckets: Bucket[], color: string, opts: Parameters<typeof groupedBars>[2]) =>
  groupedBars(buckets.map((b) => b.label), [{ name: 'Πλήθος', color, v: buckets.map((b) => b.count) }], opts)

// ─── Σύνοψη ───────────────────────────────────────────────────────────

function kpis(m: FortnightMetrics): string {
  const cards = [
    { v: m.completedCount, l: 'Εργασίες που ολοκληρώθηκαν', cls: 'good',
      n: m.medianLeadDays === null ? '' : `οι μισές ${m.medianLeadDays < 1 ? 'την ίδια ημέρα' : `μέσα σε ${esc(days(m.medianLeadDays))}`}` },
    { v: m.newTickets, l: 'Νέα tickets', cls: '', n: 'από την πλευρά σας' },
    { v: m.resolvedTickets, l: 'Tickets που επιλύθηκαν', cls: 'good',
      n: m.newTickets > 0 ? `${m.resolvedOfNew} από τα ${m.newTickets} νέα` : '' },
    { v: m.waitingCount, l: 'Ερωτήματα σε αναμονή', cls: m.waitingCount > 0 ? 'bad' : 'good',
      n: m.waitingCount > 0 ? 'δείτε παρακάτω' : 'κανένα εκκρεμές' },
  ]
  return `<div class="kpis">${cards
    .map((c) => `<div class="kpi ${c.cls}"><div class="v">${c.v}</div><div class="l">${esc(c.l)}</div>${
      c.n ? `<div class="n">${esc(c.n)}</div>` : ''
    }</div>`)
    .join('')}</div>`
}

function summaryText(m: FortnightMetrics): string {
  const parts: string[] = []

  const work = m.completedCount > 0
    ? `ολοκληρώσαμε <b>${m.completedCount} ${m.completedCount === 1 ? 'εργασία' : 'εργασίες'}</b>`
    : 'δεν έκλεισε κάποια εργασία'
  const tick = m.newTickets > 0
    ? ` και επιλύσαμε <b>${m.resolvedOfNew} από τα ${m.newTickets} tickets</b> που ανοίξατε`
    : ''
  parts.push(`<p>Στο διάστημα <b>${date(m.from)} – ${date(m.to)}</b> ${work}${tick}.${
    m.medianLeadDays !== null
      ? ` Οι μισές από αυτές ολοκληρώθηκαν ${m.medianLeadDays < 1 ? '<b>την ίδια ημέρα</b>' : `μέσα σε <b>${days(m.medianLeadDays)}</b>`} από τη στιγμή του αιτήματος.`
      : ''
  }</p>`)

  const second: string[] = []
  if (m.team.averageMs !== null) {
    second.push(`Στην πρώτη επικοινωνία η ομάδα μας ανέλαβε το αίτημά σας κατά μέσο όρο σε <b>${num(m.team.averageMs / HOUR_MS)} εργάσιμες ώρες</b>.`)
  }
  if (m.customer.averageMs !== null) {
    second.push(`Από την πλευρά σας, όταν λάβαμε απάντηση ήρθε σε <b>${num(m.customer.averageMs / WORK_DAY_MS)} εργάσιμες ημέρες</b> κατά μέσο όρο.`)
  }
  if (m.waitingCount > 0) {
    const oldest = m.waiting[0].waitingDays
    second.push(`Παραμένουν <b>${m.waitingCount} ${m.waitingCount === 1 ? 'ερώτημά' : 'ερωτήματά'} μας χωρίς απάντηση</b>, το παλαιότερο ${oldest} ημερών· τα βρίσκετε συγκεντρωμένα στο τέλος της αναφοράς.`)
  } else {
    second.push('Δεν εκκρεμεί κανένα ερώτημα από την πλευρά σας — σας ευχαριστούμε για την ανταπόκριση.')
  }
  parts.push(`<p>${second.join(' ')}</p>`)

  return parts.join('')
}

function cover(project: FortnightProject, m: FortnightMetrics): string {
  const flow = m.dailyFlow.some((d) => d.opened || d.closed)
    ? figure(
        'Ρυθμός εργασιών ανά ημέρα',
        groupedBars(
          m.dailyFlow.map((d) => d.label),
          [
            { name: 'Νέα αιτήματα', color: C.blue, v: m.dailyFlow.map((d) => d.opened) },
            { name: 'Ολοκληρώσεις', color: C.orange, v: m.dailyFlow.map((d) => d.closed) },
          ],
          { h: 140 },
        ),
        'Εργάσιμες ημέρες του διαστήματος. Κάθε στήλη είναι μία ημέρα.',
        legend([
          { color: C.blue, label: 'Νέα αιτήματα' },
          { color: C.orange, label: 'Ολοκληρώσεις' },
        ]),
      )
    : ''

  const ask = m.waitingCount > 0
    ? `<div class="box"><b>Τι περιμένουμε από εσάς</b>${esc(
        m.waitingCount === 1
          ? 'Μία απάντηση, στο τέλος της αναφοράς.'
          : `${m.waitingCount} απαντήσεις, συγκεντρωμένες στο τέλος της αναφοράς.`,
      )} Η καθεμία ξεμπλοκάρει μια εργασία που είναι κατά τα άλλα έτοιμη.</div>`
    : ''

  return `<section class="cover">
 <div class="head">
  <div><div class="brand">DG · Αναφορά προόδου</div><h1>${esc(project.name)}</h1>
   <div class="sub">${project.code ? esc(project.code) + ' · ' : ''}Περίοδος ${date(m.from)} – ${date(m.to)} · Έκδοση ${date(m.to)}</div></div>
  <div class="sub" style="text-align:right">15ήμερη αναφορά<br>προόδου έργου</div>
 </div>
 ${kpis(m)}
 <h2>Σε δύο λόγια</h2>
 ${summaryText(m)}
 ${flow}
 ${ask}
</section>`
}

// ─── Ενότητες ─────────────────────────────────────────────────────────

function completedSection(m: FortnightMetrics): string {
  if (m.completedCount === 0) return ''
  const rows = m.completed
    .map((t) => `<tr><td>${esc(t.title)}</td><td>${shortDate(t.completedAt)}</td><td class="n">${esc(days(t.leadDays))}</td></tr>`)
    .join('')
  const fast = m.leadBuckets[0].count + m.leadBuckets[1].count

  return section('Τι ολοκληρώθηκε', `
 <p class="sub">Οι ${m.completedCount} ${m.completedCount === 1 ? 'εργασία που κλείσαμε' : 'εργασίες που κλείσαμε'} μέσα στο διάστημα, με τον χρόνο από το αίτημα έως την παράδοση.</p>
 <table><thead><tr><th>Εργασία</th><th style="width:20mm">Ολοκληρώθηκε</th><th class="n" style="width:26mm">Χρόνος υλοποίησης</th></tr></thead><tbody>${rows}</tbody></table>
 ${figure('Πόσο γρήγορα παραδόθηκαν',
    bucketChart(m.leadBuckets, C.good, { h: 120, w: 260 }),
    `${fast} από τις ${m.completedCount} παραδόθηκαν μέσα σε 3 ημέρες από το αίτημα.`)}`)
}

function ticketsSection(m: FortnightMetrics): string {
  if (m.tickets.length === 0) return ''
  const rows = m.tickets
    .map((t) => `<tr><td><b>${esc(t.code)}</b></td><td>${esc(t.subject)}</td><td>${shortDate(t.createdAt)}</td><td><span class="st" style="background:${STATUS_COLOR[t.statusKind]}">${esc(t.statusLabel)}</span></td><td class="n">${t.resolveDays === null ? '—' : esc(days(t.resolveDays))}</td></tr>`)
    .join('')

  const open = m.tickets.length - m.tickets.filter((t) => t.statusKind === 'ok').length
  const statusFig = figure('Πού βρίσκονται',
    horizontalBars(
      m.ticketStatusCounts.map((b) => ({
        label: b.label,
        v: b.count,
        color: b.label === 'Επιλύθηκε' ? C.good : b.label === 'Σε εξέλιξη' ? C.blue : C.warn,
      })),
      { w: 260, rh: 22, gl: 104 },
    ),
    open > 0
      ? `${open} ${open === 1 ? 'ticket παραμένει ανοιχτό' : 'tickets παραμένουν ανοιχτά'}.`
      : 'Όλα τα tickets του διαστήματος έχουν κλείσει.')

  const timeFig = m.resolvedTickets > 0
    ? figure('Χρόνος έως την επίλυση',
        bucketChart(m.ticketResolveBuckets, C.aqua, { h: 120, w: 260 }),
        `Μόνο για τα ${m.resolvedTickets} που επιλύθηκαν.`)
    : ''

  return section('Τα tickets σας', `
 <p class="sub">Ό,τι ανοίξατε μέσα στο διάστημα, με την τρέχουσα κατάστασή του.</p>
 <table><thead><tr><th style="width:26mm">Κωδικός</th><th>Θέμα</th><th style="width:16mm">Άνοιξε</th><th style="width:32mm">Κατάσταση</th><th class="n" style="width:20mm">Χρόνος έως επίλυση</th></tr></thead><tbody>${rows}</tbody></table>
 <div class="two" style="margin-top:4mm">${statusFig}${timeFig}</div>`)
}

function statsColumn(args: {
  title: string; color: string; lead: string; stats: ResponseStats
  unitMs: number; unitLabel: string; chartColor: string; caption: string
}): string {
  const { stats } = args
  const fmt = (ms: number | null) => (ms === null ? '—' : num(ms / args.unitMs))
  return `<div>
   <h3 style="color:${args.color}">${esc(args.title)}</h3>
   <p class="sub">${esc(args.lead)}</p>
   <div class="kpis" style="grid-template-columns:1fr 1fr;margin-bottom:2.6mm">
    <div class="kpi"><div class="v">${fmt(stats.averageMs)}<span style="font-size:9pt"> ${esc(args.unitLabel)}</span></div><div class="l">Μέσος όρος</div></div>
    <div class="kpi"><div class="v">${fmt(stats.medianMs)}<span style="font-size:9pt"> ${esc(args.unitLabel)}</span></div><div class="l">Διάμεσος</div></div>
   </div>
   ${figure('', bucketChart(stats.buckets, args.chartColor, { h: 118, w: 258 }), args.caption)}
  </div>`
}

function responseSection(m: FortnightMetrics): string {
  if (m.team.count === 0 && m.customer.count === 0) return ''

  const team = m.team.count > 0
    ? statsColumn({
        title: 'Η ομάδα μας', color: '#0078D4', chartColor: C.blue,
        lead: 'Από το αίτημά σας έως την πρώτη ενέργεια της ομάδας μας.',
        stats: m.team, unitMs: HOUR_MS, unitLabel: 'ώρες',
        caption: `Υπολογισμένο σε ${m.team.count} ${m.team.count === 1 ? 'ticket' : 'tickets'}.`,
      })
    : '<div></div>'

  const customer = m.customer.count > 0
    ? statsColumn({
        title: 'Η πλευρά σας', color: '#00b894', chartColor: C.aqua,
        lead: 'Από το ερώτημά μας έως την απάντησή σας.',
        stats: m.customer, unitMs: WORK_DAY_MS, unitLabel: 'ημέρες',
        caption: `Υπολογισμένο στα ${m.customer.count} ερωτήματα που απαντήθηκαν.`,
      })
    : '<div></div>'

  const spread = m.customer.averageMs !== null && m.customer.medianMs !== null
    && m.customer.averageMs > m.customer.medianMs * 2
    ? `<div class="box grey"><b>Πώς διαβάζεται</b>
   Ο διάμεσος είναι πιο αντιπροσωπευτικός από τον μέσο όρο: δείχνει τη συνηθισμένη περίπτωση,
   χωρίς να παρασύρεται από μία καθυστέρηση. Στην πλευρά σας ο μέσος όρος
   (${num(m.customer.averageMs / WORK_DAY_MS)}) είναι αρκετά μεγαλύτερος από τον διάμεσο
   (${num(m.customer.medianMs / WORK_DAY_MS)}) — δηλαδή συνήθως απαντάτε γρήγορα, και η
   διαφορά προέρχεται από λίγα ερωτήματα που έμειναν πίσω.</div>`
    : ''

  const byRecipient = m.answeredByRecipient.length > 0
    ? figure('Ερωτήματα ανά παραλήπτη: απαντημένα και σε αναμονή',
        stackedBars(m.answeredByRecipient.map((r) => ({ label: r.name, a: r.answered, b: r.waiting })),
          { w: 520, gl: 132 }),
        undefined,
        legend([{ color: C.good, label: 'Απαντήθηκαν' }, { color: C.crit, label: 'Σε αναμονή' }]))
    : ''

  return section('Χρόνοι απόκρισης', `
 <p>Ο ίδιος ορισμός και για τις δύο πλευρές: εργάσιμος χρόνος (09:00–18:30, Δευτέρα έως Παρασκευή)
 από τη στιγμή που τίθεται κάτι έως τη στιγμή που απαντάται.</p>
 <div class="two">${team}${customer}</div>
 ${spread}
 ${byRecipient}`)
}

function waitingSection(m: FortnightMetrics): string {
  if (m.waitingCount === 0) return ''
  const rows = m.waiting
    .map((w) => `<tr><td>${esc(trim(w.question))}</td><td>${esc(w.askedByName)}</td><td><b>${esc(w.askedToName)}</b></td><td class="n${w.waitingDays >= 10 ? ' red' : ''}">${w.waitingDays}</td><td class="sub2">${w.blockingTask ? esc(w.blockingTask) : '—'}</td></tr>`)
    .join('')

  const byRecipient = m.waitingByRecipient.length > 0
    ? figure('Αναμονή ανά παραλήπτη',
        horizontalBars(
          m.waitingByRecipient.map((r) => ({
            label: r.name, v: r.count, color: C.warn, note: `μ.ό. ${num(r.averageDays)} ημέρες`,
          })),
          { w: 520, rh: 24, gl: 132, unit: ' σε αναμονή' },
        ))
    : ''

  return section('Ερωτήματα σε αναμονή απάντησης', `
 <p>Τα παρακάτω είναι ερωτήματα και διευκρινίσεις που ζητήσαμε και δεν έχουν ακόμη απάντηση
 καταγεγραμμένη στο σύστημα. Δεν είναι υπενθύμιση παραπόνου: τα συγκεντρώνουμε εδώ γιατί το
 καθένα κρατά μια εργασία που είναι κατά τα άλλα έτοιμη, και μία σύντομη απάντηση αρκεί για να
 προχωρήσει. Αν κάποιο απαντήθηκε τηλεφωνικά ή σε σύσκεψη, πείτε μας και το κλείνουμε αμέσως.</p>
 <table class="splittable"><thead><tr><th>Ερώτημα</th><th style="width:24mm">Ζητήθηκε από</th><th style="width:28mm">Προς</th><th class="n" style="width:16mm">Ημέρες αναμονής</th><th style="width:40mm">Κρατά την εργασία</th></tr></thead><tbody>${rows}</tbody></table>
 ${byRecipient}
 <div class="box amber"><b>Προτεινόμενο επόμενο βήμα</b>
 Αν σας εξυπηρετεί, μια σύντομη κλήση αρκεί για να κλείσουν όλα μαζί. Εναλλακτικά απαντήστε
 όποιο θέλετε κατευθείαν στην πύλη του έργου, όπου θα βρείτε το κάθε ερώτημα με το πλήρες του πλαίσιο.</div>`)
}

function methodNotes(m: FortnightMetrics): string {
  return `<div class="box grey"><b>Σημειώσεις μεθόδου</b>
 Πηγή: η πλατφόρμα διαχείρισης του έργου, ${date(m.to)}. Διάστημα: ${date(m.from)}–${date(m.to)}
 (15 ημέρες). Στις ολοκληρωμένες εργασίες περιλαμβάνονται όσες άνοιξαν μέσα στον τελευταίο
 μήνα· παλαιότερες καταγραφές του αρχικού σχεδιασμού δεν προσμετρώνται. <b>Χρόνος υλοποίησης</b> = ημερολογιακές ημέρες από το άνοιγμα της εργασίας έως
 την ολοκλήρωσή της. <b>Χρόνος απόκρισης</b> = εργάσιμος χρόνος 09:00–18:30, Δευτέρα έως
 Παρασκευή· οι αργίες δεν αφαιρούνται. <b>Ημέρες αναμονής</b> = ημερολογιακές ημέρες, γιατί η
 εκκρεμότητα δεν σταματά το Σαββατοκύριακο. <b>Αναπάντητο</b> = χωρίς καταγεγραμμένη απάντηση
 στο σύστημα· απάντηση που δόθηκε τηλεφωνικά και δεν καταγράφηκε εμφανίζεται ως αναπάντητη.
 Τα ερωτήματα σε αναμονή εμφανίζονται όλα, ακόμη κι αν τέθηκαν πριν από το διάστημα της αναφοράς.
 Οι εσωτερικές μας εργασίες δεν περιλαμβάνονται.</div>`
}

const STYLE = `
@page { size:A4; margin:13mm 13mm 16mm; }
*{box-sizing:border-box} html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:"Segoe UI","Helvetica Neue",Arial,sans-serif;color:#191919;font-size:9.2pt;line-height:1.40;background:#fff}
.cover{page-break-after:always}
section{break-inside:auto} h2{break-after:avoid}
.fig,.box,.kpis,.two{break-inside:avoid}
table{break-inside:auto} tr{break-inside:avoid}
.splittable tr{break-inside:auto}
h1{font-size:16.5pt;margin:0 0 1mm;letter-spacing:-.2pt}
h2{font-size:11pt;margin:0 0 2.2mm;padding-bottom:1.2mm;border-bottom:1.5px solid #191919}
h3{font-size:9.4pt;margin:3.6mm 0 1.4mm}
p{margin:0 0 2mm} .sub{color:#666;font-size:8.5pt} .sub2{color:#666;font-size:7.6pt}
.head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2.5px solid #E31E2A;padding-bottom:2mm;margin-bottom:4mm}
.brand{font-size:8.5pt;font-weight:600;color:#E31E2A;letter-spacing:.6pt;text-transform:uppercase}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:2.5mm;margin-bottom:3.6mm}
.kpi{border:1px solid #e7e7e7;border-top:3px solid #0078D4;padding:2mm 2.4mm}
.kpi.bad{border-top-color:#fbb315} .kpi.good{border-top-color:#0aac23}
.kpi .v{font-size:15.5pt;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.1}
.kpi .l{font-size:7.5pt;color:#666} .kpi .n{font-size:7pt;color:#666;margin-top:.5mm}
table{width:100%;border-collapse:collapse;font-size:8.4pt}
th{text-align:left;font-size:7.5pt;color:#666;font-weight:600;border-bottom:1.2px solid #c2c2c2;padding:1.1mm 1.3mm}
td{padding:1.1mm 1.3mm;border-bottom:1px solid #e7e7e7;vertical-align:top}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.box{border:1px solid #e7e7e7;border-left:3px solid #0078D4;padding:2.2mm 2.8mm;margin:0 0 3.2mm;background:#f9f9f9}
.box.amber{border-left-color:#fbb315} .box.grey{border-left-color:#c2c2c2}
.box > b:first-of-type{display:block;margin-bottom:.8mm}
.two{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
.fig{margin:.5mm 0 3.4mm} .fig figcaption{font-size:7.5pt;color:#666;margin-top:.8mm}
.fig .ft{font-size:8.8pt;font-weight:600;margin-bottom:1.2mm}
.fig .ft:empty{display:none}
.lg{font-size:7.6pt;color:#666;display:flex;gap:4mm;margin-bottom:1.2mm}
.lg i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:1.1mm}
td.red,span.red{color:#dc3c3d;font-weight:600}
.st{font-size:7.2pt;padding:.3mm 1.3mm;border-radius:2px;color:#fff;white-space:nowrap}
`

export function buildFortnightHtml(args: {
  project: FortnightProject
  metrics: FortnightMetrics
}): string {
  const { project, metrics: m } = args
  return `<!DOCTYPE html><html lang="el"><head><meta charset="utf-8">
<title>15ήμερη αναφορά — ${esc(project.name)}</title>
<style>${STYLE}</style></head><body>
${cover(project, m)}
${completedSection(m)}
${ticketsSection(m)}
${responseSection(m)}
${waitingSection(m)}
${methodNotes(m)}
</body></html>`
}
