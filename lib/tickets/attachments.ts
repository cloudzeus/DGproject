// Κοινά όρια και έλεγχοι για τα συνημμένα των tickets — τα μοιράζονται η φόρμα
// νέου αιτήματος (portal), το /api/tickets (widget) και το upload της σελίδας
// ticket (ομάδα + πελάτης). Ένα σημείο αλήθειας, ώστε τα όρια να μην αποκλίνουν.

import { randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { deleteFileFromCDN, uploadFileToCDN } from '@/lib/bunnycdn'
import { sniffImage } from '@/lib/tickets/image-sniff'
import { checkTicketFileSizes } from '@/lib/tickets/attachment-limits'

export { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES, checkTicketFileSizes } from '@/lib/tickets/attachment-limits'

export type CheckedTicketFile = { buffer: Buffer; name: string; mime: string; ext: string; size: number }

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const hasMagic = (buffer: Buffer, magic: number[]) =>
  buffer.length >= magic.length && magic.every((byte, index) => buffer[index] === byte)

/**
 * Έλεγχος στα πραγματικά bytes — ποτέ μόνο στο extension ή στο δηλωμένο MIME.
 * Εικόνες και PDF αναγνωρίζονται από τα bytes. Τα xlsx/zip μοιράζονται την ίδια
 * υπογραφή και το csv δεν έχει καμία, οπότε εκεί η κατάληξη διαλέγει τον τύπο
 * και τα bytes πρέπει να συμφωνούν μαζί της.
 */
export function sniffTicketFile(buffer: Buffer, name = ''): { mime: string; ext: string } | null {
  const image = sniffImage(buffer)
  if (image) return image
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf' }
  }

  const ext = /\.(csv|xlsx?|zip|mp4)$/i.exec(name)?.[1].toLowerCase()
  // Το ftyp box του ISO-BMFF· η κατάληξη ξεχωρίζει το mp4 από mov/heic/avif.
  if (ext === 'mp4' && buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { mime: 'video/mp4', ext }
  }
  const zip = hasMagic(buffer, ZIP_MAGIC)
  const ole = hasMagic(buffer, OLE_MAGIC)
  if (ext === 'zip' && zip) return { mime: 'application/zip', ext }
  // Το xlsx με κωδικό είναι OLE container, όχι zip.
  if (ext === 'xlsx' && (zip || ole)) {
    return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext }
  }
  if (ext === 'xls' && ole) return { mime: 'application/vnd.ms-excel', ext }
  // shortcut: csv = μη κενό κείμενο χωρίς NUL bytes (κόβει εκτελέσιμα, όχι UTF-16 csv)· αν ζητηθεί UTF-16, έλεγχος BOM.
  if (ext === 'csv' && buffer.length > 0 && !buffer.includes(0)) return { mime: 'text/csv', ext }
  return null
}

/** Διαβάζει και επικυρώνει τα uploads. Σφάλμα = μήνυμα για τον χρήστη. */
export async function readTicketFiles(
  files: File[]
): Promise<{ ok: true; files: CheckedTicketFile[] } | { ok: false; error: string }> {
  const sizeError = checkTicketFileSizes(files)
  if (sizeError) return { ok: false, error: sizeError }

  const checked: CheckedTicketFile[] = []
  for (const file of files) {
    const buffer = Buffer.from(await file.arrayBuffer())
    const sniffed = sniffTicketFile(buffer, file.name)
    if (!sniffed) {
      return { ok: false, error: `Το αρχείο «${file.name.slice(0, 120)}» δεν είναι έγκυρο JPG, PNG, WebP, PDF, Excel, CSV, ZIP ή MP4.` }
    }
    checked.push({
      buffer,
      name: file.name.replace(/[^\w.\-]+/g, '_').slice(0, 120) || 'attachment',
      mime: sniffed.mime,
      ext: sniffed.ext,
      size: file.size,
    })
  }
  return { ok: true, files: checked }
}

/**
 * Ανεβάζει στο CDN και καταχωρεί τα TicketAttachment. Αν σκάσει οτιδήποτε,
 * καθαρίζει ό,τι ανέβηκε ώστε να μην μείνουν ορφανά αρχεία στο storage.
 */
export async function storeTicketAttachments(options: {
  ticketId: string
  code: string
  files: CheckedTicketFile[]
}): Promise<number> {
  const uploaded: { path: string; url: string; name: string; size: number; mimeType: string }[] = []
  try {
    for (const file of options.files) {
      const result = await uploadFileToCDN({
        file: file.buffer,
        filename: `${randomUUID()}.${file.ext}`,
        folder: `tickets/${options.code}`,
        contentType: file.mime,
      })
      uploaded.push({ path: result.path, url: result.url, name: file.name, size: file.size, mimeType: file.mime })
    }
    await prisma.ticketAttachment.createMany({
      data: uploaded.map(({ path: _path, ...attachment }) => ({ ...attachment, ticketId: options.ticketId })),
    })
  } catch (error) {
    await Promise.allSettled(uploaded.map((file) => deleteFileFromCDN(file.path)))
    throw error
  }
  return uploaded.length
}
