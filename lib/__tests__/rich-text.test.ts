import test from 'node:test'
import assert from 'node:assert/strict'
import {
  looksLikeHtml,
  richTextIsEmpty,
  richTextToHtml,
  richTextToPlain,
  sanitizeRichText,
} from '../rich-text'

test('κόβει scripts, handlers και styles, κρατά τη μορφοποίηση του editor', () => {
  const dirty = '<p><b>Καλημέρα</b> <i>κόσμε</i></p><script>alert(1)</script>'
    + '<img src=x onerror="alert(1)"><p style="display:none">κρυφό</p>'
  const clean = sanitizeRichText(dirty)
  assert.ok(clean.includes('<b>Καλημέρα</b>'))
  assert.ok(clean.includes('<i>κόσμε</i>'))
  assert.ok(!clean.includes('script'))
  assert.ok(!clean.includes('onerror'))
  assert.ok(!clean.includes('style='))
  assert.ok(!clean.includes('<img'))
  // Το κείμενο του κρυφού <p> μένει ορατό — δεν χάνεται, απλώς δεν κρύβεται.
  assert.ok(clean.includes('κρυφό'))
})

test('τα links βγαίνουν ασφαλή και το javascript: πέφτει', () => {
  const clean = sanitizeRichText('<a href="https://dgsoft.gr">ok</a><a href="javascript:alert(1)">κακό</a>')
  assert.match(clean, /rel="noopener noreferrer"/)
  assert.match(clean, /target="_blank"/)
  assert.ok(!clean.includes('javascript:'))
})

test('παλιό plain text εμφανίζεται escaped, με τις αλλαγές γραμμής', () => {
  const html = richTextToHtml('1 < 2 & 3\nδεύτερη γραμμή')
  assert.equal(html, '1 &lt; 2 &amp; 3<br />δεύτερη γραμμή')
  assert.equal(looksLikeHtml('1 < 2 & 3'), false)
})

test('η εμφάνιση ξανακαθαρίζει — παλιά εγγραφή με script δεν εκτελείται', () => {
  assert.ok(!richTextToHtml('<p>γεια</p><script>alert(1)</script>').includes('script'))
})

test('σκέτο κείμενο για prompts και ειδοποιήσεις', () => {
  assert.equal(richTextToPlain('<p>Πρώτη</p><p>Δεύτερη</p>'), 'Πρώτη\nΔεύτερη')
  assert.equal(richTextToPlain('<ul><li>ένα</li><li>δύο</li></ul>'), 'ένα\nδύο')
  assert.equal(richTextToPlain('<p>a &amp; b</p>'), 'a & b')
  assert.equal(richTextToPlain('σκέτο κείμενο'), 'σκέτο κείμενο')
})

test('άδειος editor μετράει ως άδειος', () => {
  for (const empty of ['', '<p><br></p>', '<p>   </p>', '<div><br /></div>', null, undefined]) {
    assert.equal(richTextIsEmpty(empty), true, `κενό: ${String(empty)}`)
  }
  assert.equal(richTextIsEmpty('<p>κάτι</p>'), false)
})

test('σκέτο κείμενο δεν γίνεται escape στην αποθήκευση', () => {
  assert.equal(sanitizeRichText('αν a < b τότε x & y'), 'αν a < b τότε x & y')
  // …και φτάνει σωστά στην οθόνη, escaped μία φορά.
  assert.equal(richTextToHtml(sanitizeRichText('a < b')), 'a &lt; b')
})
