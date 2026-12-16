/**
 * Rich text: καθαρισμός και μετατροπές.
 *
 * Τα πεδία μηνυμάτων (απαντήσεις ticket, σχόλια, ερωτήσεις, περιγραφές) κρατούν
 * πλέον HTML από τον editor. ΟΛΑ περνούν από εδώ:
 *
 * - `sanitizeRichText` στην ΕΓΓΡΑΦΗ (server action) — ό,τι γράφει ο χρήστης.
 * - `richTextToHtml` στην ΕΜΦΑΝΙΣΗ — ξανακαθαρίζει και κρατά και τα παλιά
 *   plain-text κείμενα διαβάσιμα, χωρίς migration της βάσης.
 * - `richTextToPlain` όπου χρειάζεται σκέτο κείμενο: prompts σε LLM,
 *   ειδοποιήσεις, Teams κάρτες, αναζήτηση.
 *
 * Το ίδιο πεδίο δέχεται και περιεχόμενο ΑΠΟ ΤΟΝ ΠΕΛΑΤΗ (απαντήσεις email,
 * portal). Γι' αυτό ο καθαρισμός γίνεται και στην εγγραφή και στην εμφάνιση:
 * οι παλιές εγγραφές δεν πέρασαν ποτέ από sanitizer.
 */
import sanitizeHtml from 'sanitize-html'

/** Ό,τι μπορεί να παραγάγει η μπάρα του editor — τίποτα παραπάνω. */
const ALLOWED_TAGS = [
  'p', 'br', 'div', 'span',
  'b', 'strong', 'i', 'em', 'u', 's',
  'ul', 'ol', 'li',
  'blockquote', 'code', 'pre',
  'h3', 'h4',
  'a',
]

/** Όριο χαρακτήρων HTML. Το markup τρώει χώρο — πιο γενναιόδωρο από το παλιό 3000. */
export const RICH_TEXT_MAX_LENGTH = 20_000

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  // Κανένα style/class: το execCommand βγάζει inline styles που σπάνε τα emails
  // και κρύβουν περιεχόμενο (π.χ. display:none).
  allowedAttributes: { a: ['href', 'title', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  disallowedTagsMode: 'discard',
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }),
  },
}

/** Μοιάζει με HTML; Τα παλιά κείμενα είναι σκέτο κείμενο και μένουν ως έχουν. */
export function looksLikeHtml(value: string): boolean {
  return /<\/?[a-z][a-z0-9]*(\s[^<>]*)?\/?>/i.test(value)
}

/**
 * Καθαρό περιεχόμενο για αποθήκευση. Κόβει scripts, handlers, styles και
 * άγνωστα tags.
 *
 * Το σκέτο κείμενο ΔΕΝ περνά από τον sanitizer: θα αποθήκευε το «a < b» ως
 * «a &amp;lt; b». Μένει ως έχει και γίνεται escape στην εμφάνιση.
 */
export function sanitizeRichText(input: string): string {
  if (!looksLikeHtml(input)) return input.trim()
  return sanitizeHtml(input, SANITIZE_OPTIONS).trim()
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/**
 * HTML έτοιμο για εμφάνιση. Παλιό plain text → escaped με διατήρηση αλλαγών
 * γραμμής, ώστε να μη χρειαστεί migration.
 */
export function richTextToHtml(value: string | null | undefined): string {
  if (!value) return ''
  if (!looksLikeHtml(value)) return escapeHtml(value).replace(/\r?\n/g, '<br />')
  return sanitizeRichText(value)
}

/** Σκέτο κείμενο: για LLM prompts, ειδοποιήσεις, Teams, αναζήτηση, previews. */
export function richTextToPlain(value: string | null | undefined): string {
  if (!value) return ''
  if (!looksLikeHtml(value)) return value.trim()
  const withBreaks = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>/gi, '\n')
  const stripped = sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} })
  return decodeEntities(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Άδειο μήνυμα; Ο contentEditable αφήνει `<p><br></p>` όταν τον σβήσεις. */
export function richTextIsEmpty(value: string | null | undefined): boolean {
  return richTextToPlain(value).length === 0
}
