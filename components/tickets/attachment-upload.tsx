'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  ACCEPTED_FILE_ACCEPT,
  ACCEPTED_FILE_HINT,
  checkTicketFilesClient,
  formatFileSize,
} from '@/lib/tickets/attachment-limits'

/**
 * Ανέβασμα συνημμένων σε ticket — ίδιο component για την ομάδα και για τον
 * πελάτη· ο έλεγχος πρόσβασης γίνεται στο route, όχι εδώ.
 */
export function TicketAttachmentUpload({ code, note }: { code: string; note?: string }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const reset = () => {
    setFiles([])
    if (inputRef.current) inputRef.current.value = ''
  }

  const upload = async () => {
    const invalid = checkTicketFilesClient(files)
    if (invalid) {
      setError(invalid)
      return
    }
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const form = new FormData()
      files.forEach((file) => form.append('files', file))
      const res = await fetch(`/api/tickets/${encodeURIComponent(code)}/attachments`, {
        method: 'POST',
        body: form,
      })
      const data = (await res.json().catch(() => null)) as { ok?: boolean; count?: number; error?: string } | null
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? 'Το ανέβασμα απέτυχε. Δοκιμάστε ξανά.')
        return
      }
      setDone(data.count ?? files.length)
      reset()
      router.refresh()
    } catch {
      setError('Το ανέβασμα απέτυχε. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 border-t border-fluent-neutral-20 pt-3">
      <label htmlFor={`ticket-files-${code}`} className="mb-1 block text-xs font-medium text-fluent-neutral-70">
        Προσθήκη αρχείων
      </label>
      <input
        id={`ticket-files-${code}`}
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_ACCEPT}
        disabled={busy}
        onChange={(event) => {
          const selected = Array.from(event.target.files ?? [])
          setFiles(selected)
          setDone(null)
          setError(selected.length > 0 ? checkTicketFilesClient(selected) : null)
        }}
        className="block min-h-11 w-full cursor-pointer rounded-md border border-dashed border-fluent-neutral-30 px-3 py-2 text-sm text-fluent-neutral-70 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-fluent-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-fluent-blue-700 hover:border-fluent-blue-500 focus:outline-none focus:ring-2 focus:ring-fluent-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <p className="mt-1 text-[11px] text-fluent-neutral-60">{ACCEPTED_FILE_HINT}</p>
      {note && <p className="mt-1 text-[11px] text-fluent-neutral-60">{note}</p>}

      {files.length > 0 && (
        <ul className="mt-2 space-y-1" aria-label="Επιλεγμένα αρχεία">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.lastModified}-${index}`}
              className="flex items-center justify-between gap-3 rounded-md bg-fluent-neutral-5 px-3 py-2 text-xs text-fluent-neutral-80"
            >
              <span className="min-w-0 truncate">{file.name}</span>
              <span className="shrink-0 text-fluent-neutral-60">{formatFileSize(file.size)}</span>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {error}
        </p>
      )}
      {done !== null && <p className="mt-2 text-xs text-green-700">Ανέβηκαν {done} αρχεία.</p>}

      <Button
        className="mt-2"
        variant="secondary"
        disabled={busy || files.length === 0}
        onClick={upload}
      >
        {busy ? 'Ανέβασμα…' : 'Ανέβασμα'}
      </Button>
    </div>
  )
}
