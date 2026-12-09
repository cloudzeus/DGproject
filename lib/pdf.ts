/**
 * HTML → PDF με headless Chromium.
 *
 * `puppeteer-core` (όχι `puppeteer`): δεν κατεβάζει δικό του Chromium στο
 * `npm ci`, άρα το build μένει ελαφρύ. Το binary έρχεται από το σύστημα —
 * nixpacks στο Coolify, τοπικό Chrome σε macOS — μέσω PUPPETEER_EXECUTABLE_PATH.
 *
 * ΠΡΟΣΟΧΗ στο deploy: το image χρειάζεται και πακέτο γραμματοσειράς. Χωρίς
 * αυτό ο Chromium τυπώνει κάθε ελληνικό χαρακτήρα ως κουτάκι, όσο σωστό κι
 * αν είναι το HTML.
 */
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import puppeteer from 'puppeteer-core'

/** Συνήθεις θέσεις του binary, όταν δεν έχει οριστεί ρητά. */
const FALLBACK_PATHS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

let cachedPath: string | null = null

function resolveExecutablePath(): string {
  if (cachedPath) return cachedPath
  cachedPath = findExecutablePath()
  return cachedPath
}

function findExecutablePath(): string {
  const configured = process.env.PUPPETEER_EXECUTABLE_PATH?.trim()
  if (configured) return configured

  // Το nixpacks βάζει το chromium στο PATH, όχι σε σταθερό φάκελο — γι' αυτό
  // πρώτα ρωτάμε το PATH και μόνο μετά δοκιμάζουμε γνωστές διαδρομές.
  for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    const hit = spawnSync('which', [name], { encoding: 'utf8' })
    const path = hit.stdout?.trim()
    if (hit.status === 0 && path) return path
  }

  const found = FALLBACK_PATHS.find((p) => existsSync(p))
  if (found) return found

  throw new Error(
    'Δεν βρέθηκε Chromium για την παραγωγή PDF. Όρισε το PUPPETEER_EXECUTABLE_PATH ' +
      'στη διαδρομή του binary (στο Coolify το εγκαθιστά το nixpacks ως "chromium").',
  )
}

function footerTemplate(text: string): string {
  // Ο Chromium αγνοεί το CSS της σελίδας μέσα στο υποσέλιδο: μόνο inline styles.
  const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<div style="width:100%;font-size:7pt;color:#666;font-family:'Segoe UI',Arial,sans-serif;
    padding:0 13mm;text-align:center;border-top:1px solid #e7e7e7;padding-top:2mm;">
    ${safe} · σελίδα <span class="pageNumber"></span> από <span class="totalPages"></span>
  </div>`
}

export async function htmlToPdf(html: string, footerText: string): Promise<Buffer> {
  const browser = await puppeteer.launch({
    executablePath: resolveExecutablePath(),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    protocolTimeout: 45_000,
  })
  try {
    const page = await browser.newPage()
    // Το route έχει maxDuration 60s· καλύτερα να σκάσει εδώ με δικό μας
    // μήνυμα παρά να κοπεί το αίτημα με τον Chromium ακόμη ανοιχτό.
    page.setDefaultTimeout(30_000)
    await page.setContent(html, { waitUntil: 'load', timeout: 30_000 })
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: footerTemplate(footerText),
      margin: { top: '13mm', right: '13mm', bottom: '16mm', left: '13mm' },
    })
    return Buffer.from(pdf)
  } finally {
    await browser.close()
  }
}
