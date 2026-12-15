import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkTicketFileSizes,
  checkTicketFilesClient,
  MAX_FILE_BYTES,
  MAX_VIDEO_BYTES,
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
test('απορρίπτει συνολικό μέγεθος πάνω από 60 MB', () =>
  assert.ok(checkTicketFileSizes([{ size: MAX_VIDEO_BYTES, name: 'clip.mp4' }, { size: MAX_FILE_BYTES }])))
test('το mp4 έχει όριο 60 MB, τα υπόλοιπα 5 MB', () => {
  assert.equal(checkTicketFileSizes([{ size: MAX_VIDEO_BYTES, name: 'clip.mp4' }]), null)
  assert.ok(checkTicketFileSizes([{ size: MAX_VIDEO_BYTES + 1, name: 'clip.mp4' }]))
  assert.ok(checkTicketFileSizes([{ size: MAX_FILE_BYTES + 1, name: 'shot.png' }]))
})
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

test('ο client δέχεται csv, excel και zip', () => {
  for (const name of ['items.csv', 'τιμοκατάλογος.XLSX', 'old.xls', 'backup.zip']) {
    assert.equal(checkTicketFilesClient([file(name, 10)]), null, name)
  }
})

test('mp4: client και sniff', () => {
  const ftyp = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x20]),
    Buffer.from('ftypisom'),
    Buffer.from([0x00, 0x00, 0x02, 0x00]),
  ])
  assert.equal(checkTicketFilesClient([file('demo.MP4', 10)]), null)
  assert.deepEqual(sniffTicketFile(ftyp, 'demo.MP4'), { mime: 'video/mp4', ext: 'mp4' })
  // Σωστή κατάληξη, λάθος bytes· και σωστά bytes με κατάληξη εκτός λίστας (mov/heic).
  assert.equal(sniffTicketFile(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]), 'malware.mp4'), null)
  assert.equal(sniffTicketFile(ftyp, 'clip.mov'), null)
})

test('sniff: csv/excel/zip περνούν μόνο όταν τα bytes ταιριάζουν με την κατάληξη', () => {
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00])
  const exe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03])

  assert.deepEqual(sniffTicketFile(zip, 'backup.ZIP'), { mime: 'application/zip', ext: 'zip' })
  assert.equal(sniffTicketFile(zip, 'τιμοκατάλογος.xlsx')?.ext, 'xlsx')
  assert.equal(sniffTicketFile(ole, 'old.xls')?.ext, 'xls')
  // Το xlsx με κωδικό είναι OLE container, όχι zip.
  assert.equal(sniffTicketFile(ole, 'locked.xlsx')?.ext, 'xlsx')
  assert.deepEqual(sniffTicketFile(Buffer.from('κωδικός;τιμή\n1;2,5\n'), 'items.csv'), {
    mime: 'text/csv',
    ext: 'csv',
  })

  // Εκτελέσιμο με «αθώα» κατάληξη.
  assert.equal(sniffTicketFile(exe, 'malware.zip'), null)
  assert.equal(sniffTicketFile(exe, 'malware.xlsx'), null)
  assert.equal(sniffTicketFile(exe, 'malware.csv'), null)
  // Σωστά bytes, κατάληξη εκτός λίστας ή καθόλου όνομα.
  assert.equal(sniffTicketFile(zip, 'archive.exe'), null)
  assert.equal(sniffTicketFile(zip), null)
  assert.equal(sniffTicketFile(Buffer.alloc(0), 'empty.csv'), null)
})
