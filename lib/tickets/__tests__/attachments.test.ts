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
test('δέχεται τρία αρχεία', () =>
  assert.equal(checkTicketFileSizes([{ size: 1 }, { size: 2 }, { size: 3 }]), null))
test('απορρίπτει μηδέν αρχεία', () => assert.ok(checkTicketFileSizes([])))
test('απορρίπτει τέσσερα αρχεία', () =>
  assert.ok(checkTicketFileSizes([{ size: 1 }, { size: 1 }, { size: 1 }, { size: 1 }])))
test('απορρίπτει αρχείο πάνω από 5 MB', () =>
  assert.ok(checkTicketFileSizes([{ size: MAX_FILE_BYTES + 1 }])))
test('απορρίπτει συνολικό μέγεθος πάνω από 15 MB', () =>
  assert.ok(
    checkTicketFileSizes([
      { size: MAX_FILE_BYTES },
      { size: MAX_FILE_BYTES },
      { size: MAX_FILE_BYTES + 1 },
    ])
  ))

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
