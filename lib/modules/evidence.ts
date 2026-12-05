/**
 * Το τεκμήριο της αποδοχής: από πού ήρθε και ποιος απάντησε.
 *
 * Τίποτα εδώ δεν απορρίπτει μια απάντηση. Ο πελάτης απαντά όπως απαντά —
 * εμείς καταγράφουμε τι βλέπουμε, ώστε αργότερα να φαίνεται πόσο ισχυρό είναι.
 */

/**
 * Η IP του πελάτη, όπως τη δίνει το Cloudflare που κάθεται μπροστά από την εφαρμογή.
 *
 * Το `cf-connecting-ip` είναι το αξιόπιστο: το γράφει το Cloudflare, όχι ο client.
 * Το `x-forwarded-for` είναι εφεδρεία (τοπικό dev, άλλος proxy) και κρατάμε το
 * πρώτο hop. Αν δεν υπάρχει τίποτα, `null` — η αποδοχή δεν χάνεται για μια IP.
 */
export function clientIpFromHeaders(headers: Headers | Record<string, string | null>): string | null {
  const read = (name: string): string | null =>
    typeof (headers as Headers).get === 'function'
      ? (headers as Headers).get(name)
      : ((headers as Record<string, string | null>)[name] ?? null)

  const direct = read('cf-connecting-ip')?.trim()
  if (direct) return direct

  const firstHop = read('x-forwarded-for')?.split(',')[0]?.trim()
  return firstHop || null
}

/**
 * Απάντησε ο ορισμένος υπεύθυνος αποδοχής ή κάποιος άλλος;
 *
 * Δεν μπλοκάρει: ένας συνάδελφος του πελάτη που απαντά σε email είναι έγκυρη
 * απάντηση, απλώς λιγότερο ισχυρό τεκμήριο. Το flag το λέει, η UI το δείχνει.
 */
export function evidenceFromDesignated(
  request: { requestedToId: string },
  actual: { userId: string | null; email: string | null },
  designatedEmail: string | null,
): boolean {
  if (actual.userId && actual.userId === request.requestedToId) return true
  if (!designatedEmail || !actual.email) return false
  return actual.email.trim().toLowerCase() === designatedEmail.trim().toLowerCase()
}
