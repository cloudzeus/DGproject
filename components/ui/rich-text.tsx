'use client';

/**
 * Δείχνει κείμενο που γράφτηκε με τον RichTextEditor.
 *
 * ΓΙΑΤΙ δεν καθαρίζει εδώ: το `sanitize-html` είναι server-only (θα φόρτωνε ~50KB
 * στον browser). Ο καθαρισμός γίνεται στο write path — κάθε server action περνά
 * το κείμενο από το `sanitizeRichText` πριν το γράψει. Για τα μηνύματα που
 * φτάνουν από έξω (email ingest, δημόσια φόρμα) ο server στέλνει ήδη
 * `richTextToHtml` και δεν περνά από εδώ.
 *
 * Οι παλιές εγγραφές είναι σκέτο κείμενο — γι' αυτές κάνουμε escape + <br>.
 */
const HTML_RE = /<\/?[a-z][\s\S]*>/i;

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Αρχικό περιεχόμενο για τον editor: οι παλιές εγγραφές είναι σκέτο κείμενο με νέες γραμμές. */
export function storedToEditorHtml(value: string | null | undefined): string {
  if (!value) return '';
  return HTML_RE.test(value) ? value : escapeHtml(value).replace(/\n/g, '<br />');
}

export function RichText({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  const html = HTML_RE.test(value) ? value : escapeHtml(value).replace(/\n/g, '<br />');
  return (
    <div
      className={`prose prose-sm max-w-none break-words [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 ${className ?? ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Σκέτο κείμενο για προεπισκοπήσεις (line-clamp κάρτες), όπου τα tags θα χαλούσαν το clamp. */
export function richTextPreview(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
