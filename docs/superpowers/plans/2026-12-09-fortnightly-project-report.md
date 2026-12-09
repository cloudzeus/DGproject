# 15ήμερη αναφορά έργου (PDF) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ένα κουμπί στην καρτέλα «Αναφορές» του έργου κατεβάζει PDF με την πρόοδο των τελευταίων 15 ημερών, τους χρόνους απόκρισης και των δύο πλευρών, και τα αναπάντητα ερωτήματα.

**Architecture:** Καθαρός διαχωρισμός σε τέσσερα στρώματα — `data.ts` (ένα Prisma query), `metrics.ts` (καθαρές συναρτήσεις, όλα τα tests εδώ), `html.ts` (A4 έγγραφο με ενσωματωμένα SVG), `pdf.ts` (headless Chromium). Ένα GET route τα ενώνει. Καμία αλλαγή schema.

**Tech Stack:** Next.js 16.2 Route Handler, Prisma/MySQL, `puppeteer-core` + Chromium από nixpacks, SVG χωρίς βιβλιοθήκη γραφημάτων, tests με `node:test` μέσω `npm test`.

**Spec:** `docs/superpowers/specs/2026-12-09-fortnightly-project-report-design.md`

**Mockup προς αναπαραγωγή:** `/private/tmp/claude-501/s/900015583846/scratchpad/mockup/` (`mockup.mjs` + `report.html`) — εγκεκριμένο από τον χρήστη 09/12. Το `html.ts` αναπαράγει αυτή τη δομή και το CSS με πραγματικά δεδομένα.

## Global Constraints

- Ελληνικά σε κάθε κείμενο που βλέπει ο πελάτης. **Κανένα AI** — όλα τα λόγια είναι σταθερά πρότυπα με αριθμούς μέσα.
- Ποτέ δεν εμφανίζονται: εργασίες/σχόλια/αρχεία με `visibility = 'internal'`, κόστη, `aiReasoning` ή άλλη έξοδος διαλογής, tickets σε `rejected` ή `merged`.
- Παράθυρο: `now − 15×24h → now`. **Εξαίρεση:** τα αναπάντητα ερωτήματα μπαίνουν όλα, ανεξαρτήτως ημερομηνίας.
- Εργάσιμος χρόνος = Δευτέρα–Παρασκευή, 09:00–18:30 (`BUSINESS_START_HOUR`/`BUSINESS_END_HOUR`), αργίες αγνοούνται.
- Ημέρες αναμονής = ημερολογιακές. Χρόνος υλοποίησης = ημερολογιακές ημέρες `createdAt → completedAt`.
- Ο μετρητής `in_progress` (`computeSpentMs`) **δεν** χρησιμοποιείται πουθενά σε αυτή την αναφορά.
- «Πελάτης» = `userType === 'customer'` και μόνο.
- Tests: `npm test <filter>`, γραμμένα με `node:test` + `node:assert/strict`, όπως `lib/tasks/__tests__/waiting.test.ts`.

## Review Focus

Πέντε περιπτώσεις που η σχεδίαση υπονοεί αλλά κανένα προφανές test δεν πιάνει. Κάθε μία έχει δικό της test μέσα στο task που την κατέχει.

1. **Έργο χωρίς τίποτα στο 15ήμερο** — καμία εργασία, κανένα ticket, κανένα ερώτημα. Η αναφορά πρέπει να παράγεται κανονικά, όχι `NaN`, `Infinity` από `Math.max()` σε κενό πίνακα, ή διαίρεση με μηδέν. *(Task 2 + Task 3)*
2. **Ερώτημα πάνω σε εσωτερική εργασία** — το ερώτημα εμφανίζεται, ο τίτλος της εργασίας **όχι**. Η πιο πιθανή διαρροή του εγγράφου. *(Task 2)*
3. **Ticket χωρίς καμία ανθρώπινη ενέργεια** — δεν μετρά στον μέσο όρο απόκρισης και δεν τον μολύνει με `null`. *(Task 2)*
4. **Κείμενο με `<`, `>`, `&` σε τίτλο εργασίας ή ερώτημα** — ο πελάτης γράφει ελεύθερο κείμενο· χωρίς escaping το έγγραφο σπάει. *(Task 5)*
5. **Χρήστης `userType='customer'` που είναι `ProjectMember`** — περνά το σημερινό `requireProjectReporter`· το route πρέπει να τον κόβει με 403. *(Task 7)*

---

### Task 1: Εργάσιμος χρόνος μεταξύ δύο στιγμών

**Files:**
- Modify: `lib/business-hours.ts`
- Test: `lib/__tests__/business-hours.test.ts` (create)

**Interfaces:**
- Consumes: `BUSINESS_START_HOUR`, `BUSINESS_START_MINUTE`, `BUSINESS_END_HOUR`, `BUSINESS_END_MINUTE` από το ίδιο αρχείο.
- Produces: `businessMsBetween(from: Date, to: Date): number` — ms εργάσιμου χρόνου, 0 αν `to <= from`.

Το υπάρχον `businessDaysBetween` στο `lib/reminders/question-reminders.ts` **δεν** πειράζεται.

- [ ] **Step 1: Write the failing tests**

```ts
// Δευτέρα 30/11/2026 (η T0 των υπαρχόντων tests είναι Δευτέρα 30/11)
const mon = (h: number, m = 0) => new Date(2026, 10, 30, h, m)
const fri = (h: number, m = 0) => new Date(2026, 11, 4, h, m)
const sat = (h: number, m = 0) => new Date(2026, 11, 5, h, m)

test('ίδια μέρα μέσα στο ωράριο', () =>
  assert.equal(businessMsBetween(mon(10), mon(12, 30)), 2.5 * 3_600_000))
test('πριν την έναρξη και μετά τη λήξη κόβονται', () =>
  assert.equal(businessMsBetween(mon(7), mon(20)), 9.5 * 3_600_000))
test('το Σαββατοκύριακο δεν μετράει', () =>
  assert.equal(businessMsBetween(fri(17), mon(10)), 2.5 * 3_600_000))
test('ολόκληρο Σαββατοκύριακο είναι μηδέν', () =>
  assert.equal(businessMsBetween(sat(9), sat(18)), 0))
test('αντίστροφο ή μηδενικό διάστημα είναι μηδέν', () => {
  assert.equal(businessMsBetween(mon(12), mon(10)), 0)
  assert.equal(businessMsBetween(mon(12), mon(12)), 0)
})
test('πολλές εργάσιμες ημέρες αθροίζονται', () =>
  assert.equal(businessMsBetween(mon(9), fri(18, 30)), 5 * 9.5 * 3_600_000))
```

- [ ] **Step 2: Run to verify it fails** — `npm test business-hours` · Expected: FAIL, `businessMsBetween is not a function`
- [ ] **Step 3: Implement `businessMsBetween(from: Date, to: Date): number` in `lib/business-hours.ts`**

Διάσχιση ανά ημερολογιακή ημέρα: για κάθε ημέρα από `from` έως `to`, αν είναι Δευτέρα–Παρασκευή, πρόσθεσε την τομή του `[from, to]` με το ωράριο εκείνης της ημέρας. Τοπική ώρα (ο server είναι Europe/Athens).

- [ ] **Step 4: Run to verify it passes** — `npm test business-hours` · Expected: PASS
- [ ] **Step 5: Commit**

```bash
git add lib/business-hours.ts lib/__tests__/business-hours.test.ts
git commit -m "feat(reports): εργάσιμος χρόνος μεταξύ δύο στιγμών"
```

---

### Task 2: Μετρικές της αναφοράς

Η καρδιά της δουλειάς. Καθαρές συναρτήσεις, καμία Prisma, κανένα `new Date()` χωρίς όρισμα.

**Files:**
- Create: `lib/reports/fortnight/metrics.ts`
- Test: `lib/reports/fortnight/__tests__/metrics.test.ts`

**Interfaces:**
- Consumes: `businessMsBetween` (Task 1), `median` από `lib/reports/shared.ts`.
- Produces:

```ts
export type FortnightInput = {
  now: Date
  tasks: { id: string; title: string; visibility: 'internal' | 'shared'
           createdAt: Date; completedAt: Date | null; status: string }[]
  tickets: { code: string; subject: string; createdAt: Date; status: string
             resolvedAt: Date | null; mergedIntoId: string | null
             firstHumanActionAt: Date | null }[]
  questions: { id: string; question: string; createdAt: Date; answeredAt: Date | null
               askedByName: string; askedToName: string; askedToIsCustomer: boolean
               taskTitle: string | null; taskIsInternal: boolean }[]
}
export type Bucket = { label: string; count: number }
export type ResponseStats = { count: number; averageMs: number | null
                              medianMs: number | null; buckets: Bucket[]
                              withoutResponse: number }
export type FortnightMetrics = { /* πεδία όπως τα ονομάζουν τα βήματα παρακάτω */ }
export function buildFortnightMetrics(input: FortnightInput): FortnightMetrics
export const WINDOW_DAYS = 15
```

Πεδία του `FortnightMetrics`: `from`, `to`, `completed[]` (`{title, completedAt, leadDays}`), `completedCount`, `averageLeadDays`, `dailyFlow[]` (`{label, opened, closed}`, μόνο εργάσιμες ημέρες του παραθύρου), `leadBuckets[]`, `tickets[]` (`{code, subject, createdAt, statusLabel, statusKind, resolveDays}`), `newTickets`, `resolvedTickets`, `ticketStatusCounts[]`, `ticketResolveBuckets[]`, `team: ResponseStats`, `customer: ResponseStats`, `waiting[]` (`{question, askedByName, askedToName, waitingDays, blockingTask}`), `waitingCount`, `waitingByRecipient[]` (`{name, count, averageDays}`), `answeredByRecipient[]` (`{name, answered, waiting}`).

Σταθερά labels — αντιγράφονται αυτούσια:
- `leadBuckets`: `'ίδια ημέρα'` (<1), `'1–3 ημέρες'`, `'3–7 ημέρες'`, `'> 7 ημέρες'`
- `ticketResolveBuckets`: `'< 1 ημέρα'`, `'1–2 ημέρες'`, `'2–5 ημέρες'`, `'> 5 ημέρες'`
- `team.buckets`: `'< 2 ώρες'`, `'2–8 ώρες'`, `'8–24 ώρες'`, `'> 24 ώρες'` (εργάσιμες ώρες)
- `customer.buckets`: `'< 4 ώρες'`, `'ίδια ημέρα'`, `'1–3 ημέρες'`, `'> 3 ημέρες'`
- `statusLabel`/`statusKind`: `new|analyzing|triaged → 'Παραλήφθηκε'/'recv'`, `converted → 'Σε εξέλιξη'/'prog'`, `needs_info → 'Αναμονή διευκρίνισης'/'wait'`, `resolved|closed → 'Επιλύθηκε'/'ok'`

- [ ] **Step 1: Write the failing tests**

```ts
test('ολοκληρωμένες: μόνο done, μόνο shared, μόνο μέσα στο παράθυρο')
test('χρόνος υλοποίησης σε ημερολογιακές ημέρες και κατανομή στα 4 καλάθια')
test('tickets: εξαιρούνται rejected και merged· οι καταστάσεις διαλογής γίνονται «Παραλήφθηκε»')
test('απόκριση ομάδας: εργάσιμος χρόνος έως firstHumanActionAt')
test('ticket χωρίς ανθρώπινη ενέργεια δεν μολύνει τον μέσο όρο')   // Review Focus 3
// assert.equal(m.team.count, 1); assert.equal(m.team.withoutResponse, 1)
// assert.ok(Number.isFinite(m.team.averageMs))
test('απόκριση πελάτη: μόνο ερωτήματα προς πελάτη, μόνο απαντημένα')
test('σε αναμονή: όλα τα αναπάντητα, ακόμη κι έξω από το παράθυρο, σε ημερολογιακές ημέρες')
test('ερώτημα σε εσωτερική εργασία: μπαίνει, αλλά blockingTask είναι null')  // Review Focus 2
test('κενή είσοδος δεν παράγει NaN ούτε Infinity')                 // Review Focus 1
// const m = buildFortnightMetrics({ now, tasks: [], tickets: [], questions: [] })
// assert.equal(m.averageLeadDays, null); assert.equal(m.team.averageMs, null)
// assert.deepEqual(m.leadBuckets.map(b => b.count), [0, 0, 0, 0])
```

- [ ] **Step 2: Run to verify it fails** — `npm test fortnight` · Expected: FAIL, module not found
- [ ] **Step 3: Implement `buildFortnightMetrics` in `lib/reports/fortnight/metrics.ts`**

Όλοι οι μέσοι όροι και οι διάμεσοι επιστρέφουν `null` σε κενό σύνολο. Κανένα `Math.max(...[])`.

- [ ] **Step 4: Run to verify it passes** — `npm test fortnight` · Expected: PASS
- [ ] **Step 5: Commit**

```bash
git add lib/reports/fortnight/
git commit -m "feat(reports): μετρικές 15ήμερης αναφοράς έργου"
```

---

### Task 3: SVG γραφήματα

**Files:**
- Create: `lib/reports/svg-charts.ts`
- Test: `lib/reports/__tests__/svg-charts.test.ts`

**Interfaces:**
- Consumes: τίποτα.
- Produces: `CHART_COLORS` (ίδια κλειδιά με το `C` του `tmp/report/charts.mjs`), και

```ts
export function groupedBars(cats: string[],
  series: { name: string; color: string; v: number[] }[],
  opts?: { w?: number; h?: number; max?: number; ticks?: number }): string
export function horizontalBars(
  rows: { label: string; v: number; color?: string; note?: string }[],
  opts?: { w?: number; rh?: number; gl?: number; max?: number; unit?: string }): string
export function stackedBars(
  rows: { label: string; a: number; b: number }[],
  opts?: { w?: number; gl?: number }): string
```

Θύρα του `tmp/report/charts.mjs` σε TypeScript: ίδια έξοδος, προστίθενται types και προστασία από κενή είσοδο.

- [ ] **Step 1: Write the failing tests**

```ts
test('κάθε γράφημα βγάζει ένα <svg> με τις τιμές μέσα', () => {
  const svg = groupedBars(['Δε', 'Τρ'], [{ name: 'Α', color: '#000', v: [2, 3] }])
  assert.match(svg, /^<svg/); assert.ok(svg.includes('>3<'))
})
test('κενή είσοδος δεν σκάει και δεν παράγει NaN', () => {          // Review Focus 1
  for (const svg of [groupedBars([], []), horizontalBars([]), stackedBars([])]) {
    assert.match(svg, /^<svg/); assert.ok(!svg.includes('NaN'))
  }
})
test('ετικέτες με < & γίνονται escape', () =>
  assert.ok(horizontalBars([{ label: 'A & <b>', v: 1 }]).includes('&amp;')))
```

- [ ] **Step 2: Run to verify it fails** — `npm test svg-charts` · Expected: FAIL
- [ ] **Step 3: Port `tmp/report/charts.mjs` to `lib/reports/svg-charts.ts`** — μετονομασίες `grouped→groupedBars`, `hbars→horizontalBars`, `stacked→stackedBars`, `C→CHART_COLORS`· `max` πέφτει σε `1` όταν δεν υπάρχουν δεδομένα.
- [ ] **Step 4: Run to verify it passes** — `npm test svg-charts` · Expected: PASS
- [ ] **Step 5: Commit**

```bash
git add lib/reports/svg-charts.ts lib/reports/__tests__/svg-charts.test.ts
git commit -m "feat(reports): SVG γραφήματα για εκτυπώσιμες αναφορές"
```

---

### Task 4: Φόρτωση δεδομένων

**Files:**
- Create: `lib/reports/fortnight/data.ts`

**Interfaces:**
- Consumes: `prisma`, `WINDOW_DAYS` και `FortnightInput` (Task 2). Πρότυπο: `loadProjectForReport` στο `lib/project-report.ts:72`.
- Produces:

```ts
export type FortnightProject = { id: string; name: string; code: string | null }
export async function loadFortnightData(projectId: string, now?: Date):
  Promise<{ project: FortnightProject; input: FortnightInput } | null>
```

- [ ] **Step 1: Implement `loadFortnightData` in `lib/reports/fortnight/data.ts`**

Ένα `project.findUnique` με nested selects:
- **tasks** — `visibility`, `createdAt`, `completedAt`, `status`, `title`· `where: { mergedIntoId: null }` όπως στο `project-report.ts:82`. Φορτώνονται όλες (το φιλτράρισμα παραθύρου και ορατότητας ανήκει στο `metrics.ts`), αλλά `createdAt >= from − 90 ημέρες` για να μη σαρώνεται όλο το έργο.
- **tickets** — ένωση `originProjectId = projectId` και `task.projectId = projectId`, χωρίς διπλά κατά `code`. Το `firstHumanActionAt` προκύπτει από το νωρίτερο μεταξύ: πρώτου `TicketEvent` με `actorId != null` και πρώτου `TicketMessage` με `direction = 'outbound'`.
- **questions** — `TaskQuestion` των εργασιών του έργου **και** `CustomerQuestion` του έργου, σε έναν ενιαίο πίνακα. `askedToIsCustomer` από `askedTo.userType === 'customer'`· `taskTitle`/`taskIsInternal` από την εργασία (για `CustomerQuestion` μέσω `taskId`, `null` όταν δεν υπάρχει). **Χωρίς φίλτρο ημερομηνίας στα αναπάντητα.**

- [ ] **Step 2: Verify it runs against the live database**

```bash
npx ts-node -r tsconfig-paths/register -e "require('dotenv').config();import('@/lib/reports/fortnight/data').then(async m=>{const r=await m.loadFortnightData(process.argv[1]);console.log(JSON.stringify({tasks:r?.input.tasks.length,tickets:r?.input.tickets.length,questions:r?.input.questions.length},null,2))})" <PROJECT_ID>
```

Expected: τρία πλήθη, χωρίς σφάλμα. Πάρε ένα πραγματικό `PROJECT_ID` με `npx prisma studio` ή ένα `findFirst`.

- [ ] **Step 3: Commit**

```bash
git add lib/reports/fortnight/data.ts
git commit -m "feat(reports): φόρτωση δεδομένων 15ήμερης αναφοράς"
```

---

### Task 5: Το έγγραφο A4

**Files:**
- Create: `lib/reports/fortnight/html.ts`
- Test: `lib/reports/fortnight/__tests__/html.test.ts`
- Reference: `/private/tmp/claude-501/s/900015583846/scratchpad/mockup/mockup.mjs`

**Interfaces:**
- Consumes: `FortnightMetrics` (Task 2), `groupedBars`/`horizontalBars`/`stackedBars`/`CHART_COLORS` (Task 3), `FortnightProject` (Task 4).
- Produces: `export function buildFortnightHtml(args: { project: FortnightProject; metrics: FortnightMetrics }): string`

Το CSS και η δομή αντιγράφονται από το εγκεκριμένο mockup: `@page { size:A4; margin:13mm 13mm 16mm }`, `.cover{page-break-after:always}`, `.fig,.box,.kpis,.two{break-inside:avoid}`, `tr{break-inside:avoid}`, κεφαλίδα με `border-bottom:2.5px solid #E31E2A`, `.kpi` με `border-top:3px solid #0078D4`. **Χωρίς `<footer>`** — το υποσέλιδο το ζωγραφίζει ο renderer (Task 6).

Οι πέντε ενότητες, τα σταθερά ελληνικά κείμενα και οι «Σημειώσεις μεθόδου» αντιγράφονται αυτούσια από το mockup, με τους αριθμούς να έρχονται από τα `metrics`. Ενότητα που δεν έχει δεδομένα παραλείπεται, εκτός από τη σύνοψη και τις σημειώσεις μεθόδου.

- [ ] **Step 1: Write the failing tests**

```ts
test('παράγει πλήρες έγγραφο με το όνομα του έργου και το διάστημα')
test('ελεύθερο κείμενο γίνεται escape', () => {                      // Review Focus 4
  // εργασία με title: 'Fix <script>alert(1)</script> & co'
  assert.ok(!html.includes('<script>')); assert.ok(html.includes('&amp; co'))
})
test('έργο χωρίς δεδομένα παράγει έγκυρο έγγραφο', () => {           // Review Focus 1
  assert.match(html, /^<!DOCTYPE html>/); assert.ok(html.includes('Σημειώσεις μεθόδου'))
  assert.ok(!html.includes('NaN')); assert.ok(!html.includes('undefined'))
})
test('τίτλος εσωτερικής εργασίας δεν εμφανίζεται πουθενά')           // Review Focus 2
```

- [ ] **Step 2: Run to verify it fails** — `npm test fortnight` · Expected: FAIL
- [ ] **Step 3: Implement `buildFortnightHtml`** — τοπική `escapeHtml` για κάθε τιμή από τη βάση· καμία παράλειψη.
- [ ] **Step 4: Run to verify it passes** — `npm test fortnight` · Expected: PASS
- [ ] **Step 5: Commit**

```bash
git add lib/reports/fortnight/html.ts lib/reports/fortnight/__tests__/html.test.ts
git commit -m "feat(reports): έγγραφο A4 της 15ήμερης αναφοράς"
```

---

### Task 6: Παραγωγή PDF

**Files:**
- Create: `lib/pdf.ts`
- Modify: `package.json`, `nixpacks.toml`, `next.config.js`

**Interfaces:**
- Consumes: `puppeteer-core`.
- Produces: `export async function htmlToPdf(html: string, footerText: string): Promise<Buffer>`

- [ ] **Step 1: Add the dependency and the build config**

```bash
npm install puppeteer-core
```

`nixpacks.toml` → `nixPkgs = ['nodejs_22', 'mysql80', 'chromium', 'dejavu_fonts']`. Χωρίς πακέτο γραμματοσειράς **κάθε ελληνικός χαρακτήρας βγαίνει κουτάκι**.
`next.config.js` → `serverExternalPackages: ['puppeteer-core']`.
`.env.example` → `PUPPETEER_EXECUTABLE_PATH=` με σχόλιο ότι σε macOS δείχνει στο `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` και σε Coolify το γεμίζει το nixpacks (`chromium` στο PATH).

- [ ] **Step 2: Implement `htmlToPdf` in `lib/pdf.ts`**

`puppeteer.launch({ executablePath, args: ['--no-sandbox','--disable-dev-shm-usage'] })` → `setContent(html, { waitUntil: 'load' })` → `pdf({ format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate, margin: { top:'13mm', right:'13mm', bottom:'16mm', left:'13mm' } })`. Ο browser κλείνει σε `finally`.

Το `footerTemplate` είναι HTML με inline styles (ο Chromium αγνοεί το CSS της σελίδας εκεί), περιέχει το `footerText` και `σελίδα <span class="pageNumber"></span> από <span class="totalPages"></span>`, μέγεθος `7pt`, χρώμα `#666`.

Αν λείπει το executable, ρίχνει σφάλμα με ρητό μήνυμα ότι δεν βρέθηκε Chromium και ποια μεταβλητή το ορίζει.

- [ ] **Step 3: Verify end to end by hand**

```bash
npx ts-node -r tsconfig-paths/register -e "require('dotenv').config();Promise.all([import('@/lib/pdf'),import('@/lib/reports/fortnight/data'),import('@/lib/reports/fortnight/metrics'),import('@/lib/reports/fortnight/html')]).then(async([p,d,m,h])=>{const r=await d.loadFortnightData(process.argv[1]);const html=h.buildFortnightHtml({project:r.project,metrics:m.buildFortnightMetrics(r.input)});require('fs').writeFileSync('tmp/fortnight-check.pdf',await p.htmlToPdf(html,r.project.name))})" <PROJECT_ID>
```

Expected: το `tmp/fortnight-check.pdf` ανοίγει, **τα ελληνικά διαβάζονται**, το υποσέλιδο δείχνει «σελίδα X από Y».

- [ ] **Step 4: Commit**

```bash
git add lib/pdf.ts package.json package-lock.json nixpacks.toml next.config.js .env.example
git commit -m "feat(reports): παραγωγή PDF με headless Chromium"
```

---

### Task 7: Το route

**Files:**
- Create: `app/api/projects/[id]/reports/fortnight/route.ts`
- Modify: `app/(app)/projects/[id]/report-actions.ts` (εξαγωγή του ελέγχου δικαιωμάτων)

**Interfaces:**
- Consumes: `loadFortnightData`, `buildFortnightMetrics`, `buildFortnightHtml`, `htmlToPdf`.
- Produces: `GET /api/projects/[id]/reports/fortnight` → `application/pdf`, `Content-Disposition: attachment`.

- [ ] **Step 1: Extract the permission check**

Το σώμα του `requireProjectReporter` (`report-actions.ts:12–30`) μετακινείται ως `export async function requireProjectReporter(projectId: string)` σε `lib/reports/access.ts`· το `report-actions.ts` το εισάγει. **Η συμπεριφορά του μένει πανομοιότυπη** — η υπάρχουσα αναφορά email δεν αλλάζει.

- [ ] **Step 2: Implement the route**

`requireProjectReporter(id)` και **επιπλέον, μόνο εδώ**, απόρριψη όταν `session.user.userType === 'customer'` → 403. Ένα `Response` με το PDF, όνομα αρχείου `anafora-15imerou-<slug έργου>-<YYYY-MM-DD>.pdf`. Σφάλματα → 500 με ελληνικό μήνυμα, χωρίς stack. `export const dynamic = 'force-dynamic'` και `maxDuration = 60`, όπως τα υπόλοιπα βαριά routes.

- [ ] **Step 3: Verify by hand** — με τον dev server, άνοιγμα του URL ως admin κατεβάζει PDF· ως χρήστης με `userType='customer'` που είναι μέλος του έργου επιστρέφει 403. *(Review Focus 5)*
- [ ] **Step 4: Commit**

```bash
git add app/api/projects/\[id\]/reports/ lib/reports/access.ts "app/(app)/projects/[id]/report-actions.ts"
git commit -m "feat(reports): route λήψης 15ήμερης αναφοράς σε PDF"
```

---

### Task 8: Το κουμπί

**Files:**
- Modify: `app/(app)/projects/[id]/task-views.tsx` (`ReportsView`, γραμμή 755)

**Interfaces:**
- Consumes: το route του Task 7. Νέο prop `projectId: string` στο `ReportsView`, που περνιέται από το `project-detail.tsx:522`.

- [ ] **Step 1: Add the download button**

Στην κορυφή του `ReportsView`, κουμπί «15ήμερη αναφορά (PDF)» με `DocumentPdf20Regular`, ως `<a href={...} download>` με στυλ κουμπιού — όχι `fetch`, ώστε ο browser να χειριστεί μόνος του τη λήψη. Από κάτω, μια γραμμή `text-muted-foreground`: «Πρόοδος των τελευταίων 15 ημερών, για αποστολή στον πελάτη.»

- [ ] **Step 2: Verify by hand** — καρτέλα «Αναφορές» ενός έργου, κλικ, κατεβαίνει το PDF.
- [ ] **Step 3: Commit**

```bash
git add "app/(app)/projects/[id]/task-views.tsx" "app/(app)/projects/[id]/project-detail.tsx"
git commit -m "feat(reports): κουμπί λήψης 15ήμερης αναφοράς στην καρτέλα Αναφορές"
```

---

## Μετά το τελευταίο task

- [ ] `npm test` — όλα περνούν (η βάση αναφοράς ήταν 396 assertions, 0 fail).
- [ ] `npx tsc --noEmit`
- [ ] `npm run build`
- [ ] **Deploy check:** μετά το deploy στο Coolify, κατέβασε μία αναφορά και επιβεβαίωσε ότι τα ελληνικά δεν είναι κουτάκια. Αυτό είναι το ανοιχτό ρίσκο της σχεδίασης και δεν ελέγχεται τοπικά.
