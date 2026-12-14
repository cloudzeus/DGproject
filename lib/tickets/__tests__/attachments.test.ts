import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkTicketFileSizes,
  checkTicketFilesClient,
  MAX_FILE_BYTES,
} from '../attachment-limits'
import { sniffTicketFile } from '../attachments'

const file = (name: string, size: number) => ({ name, size }) as File

test('δέχεται ένα αρχείο', () => assert.equal(checkTicketFileSizes([{ size: 1024 }]), null))
test('δέχεται πέντε αρχεία', () =>
  assert.equal(
    checkTicketFileSizes([{ size: 1 }, { size: 2 }, { size: 3 }, { size: 4 }, { size: 5 }]),
    null
  ))
test('απορρίπτει μηδέν αρχεία', () => assert.ok(checkTicketFileSizes([])))
test('απορρίπτει έξι αρχεία', () =>
  assert.ok(checkTicketFileSizes(Array.from({ length: 6 }, () => ({ size: 1 })))))
test('απορρίπτει αρχείο πάνω από 5 MB', () =>
  assert.ok(checkTicketFileSizes([{ size: MAX_FILE_BYTES + 1 }])))
test('απορρίπτει συνολικό μέγεθος πάνω από 25 MB', () =>
  assert.ok(checkTicketFileSizes(Array.from({ length: 5 }, () => ({ size: MAX_FILE_BYTES + 1 })))))
test('δέχεται πέντε αρχεία ακριβώς στο συνολικό όριο', () =>
  assert.equal(checkTicketFileSizes(Array.from({ length: 5 }, () => ({ size: MAX_FILE_BYTES }))), null))

test('ο client ελέγχει και την κατάληξη', () => {
  assert.equal(checkTicketFilesClient([file('shot.PNG', 10)]), null)
  assert.equal(checkTicketFilesClient([file('doc.pdf', 10)]), null)
  assert.ok(checkTicketFilesClient([file('malware.exe', 10)]))
})

test('sniff: png/pdf περνούν, gif όχι', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  assert.deepEqual(sniffTicketFile(png), { mime: 'image/png', ext: 'png' })
  assert.deepEqual(sniffTicketFile(Buffer.from('%PDF-1.7\n...')), { mime: 'application/pdf', ext: 'pdf' })
  assert.equal(sniffTicketFile(Buffer.from('GIF89a....')), null)
  // Ψεύτικο PDF: σωστή κατάληξη, λάθος bytes.
  assert.equal(sniffTicketFile(Buffer.from('not a pdf at all')), null)
})
