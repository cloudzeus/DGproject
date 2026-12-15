// Όρια συνημμένων — καθαρές σταθερές/έλεγχοι χωρίς node deps, ώστε να τα
// μοιράζονται ο server (lib/tickets/attachments.ts) και τα client components.

export const MAX_FILES = 5
export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_TOTAL_BYTES = 25 * 1024 * 1024
export const ACCEPTED_FILE_HINT = 'JPG, PNG, WebP, PDF, Excel, CSV ή ZIP · έως 5 αρχεία · 5 MB ανά αρχείο'
export const ACCEPTED_FILE_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,.csv,.xls,.xlsx,.zip'
export const ACCEPTED_EXTENSIONS = /\.(jpe?g|png|webp|pdf|csv|xlsx?|zip)$/i

/** Πλήθος/μέγεθος — μόνο από το File.size, χωρίς buffering. null = εντάξει. */
export function checkTicketFileSizes(files: { size: number }[]): string | null {
  if (files.length === 0) return 'Δεν επιλέχθηκε αρχείο.'
  if (files.length > MAX_FILES) return `Μπορείτε να επισυνάψετε έως ${MAX_FILES} αρχεία.`
  if (files.some((file) => file.size > MAX_FILE_BYTES)) return 'Κάθε αρχείο πρέπει να είναι έως 5 MB.'
  if (files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_BYTES) {
    return 'Τα συνημμένα πρέπει να είναι έως 25 MB συνολικά.'
  }
  return null
}

/** Ο ίδιος έλεγχος στον browser, πριν σταλεί οτιδήποτε. Ο server ξαναελέγχει. */
export function checkTicketFilesClient(files: File[]): string | null {
  const sizeError = checkTicketFileSizes(files)
  if (sizeError) return sizeError
  if (files.some((file) => !ACCEPTED_EXTENSIONS.test(file.name))) {
    return 'Επιτρέπονται αρχεία JPG, PNG, WebP, PDF, Excel, CSV και ZIP.'
  }
  return null
}

export function formatFileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
