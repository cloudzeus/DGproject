'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { requestClarification } from '@/app/(app)/tickets/followup-actions'
import { RichTextEditor } from '@/components/ui/rich-text-editor'
import { TicketAttachmentUpload } from '@/components/tickets/attachment-upload'
import type { TicketReminderKind } from '@/lib/reminders/policy'

/**
 * `bodyHtml`: ΗΔΗ καθαρισμένο HTML — ο παραγωγός (server) το περνά από το
 * `richTextToHtml`. Το όνομα είναι σκόπιμα διαφορετικό από το `body` της βάσης,
 * ώστε ο compiler να δείξει όποιον ξεχάσει τον καθαρισμό.
 */
export type ThreadMessage = { id: string; direction: string; bodyHtml: string; createdAt: string | Date }

export function ThreadList({ messages }: { messages: ThreadMessage[] }) {
  if (messages.length === 0) return null
  return (
    <div className="space-y-2">
      {messages.map((m) => (
        <div key={m.id} className={`max-w-[85%] rounded-lg p-3 text-sm ${m.direction === 'outbound' ? 'ml-auto bg-fluent-blue-600/10' : 'bg-black/5'}`}>
          <p className="mb-1 text-[11px] font-semibold text-fluent-neutral-60">
            {m.direction === 'outbound' ? 'Ομάδα' : 'Πελάτης'} · {new Date(m.createdAt).toLocaleString('el-GR')}
          </p>
          <div
            className="prose prose-sm max-w-none break-words [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1"
            dangerouslySetInnerHTML={{ __html: m.bodyHtml }}
          />
        </div>
      ))}
    </div>
  )
}

/**
 * `ticketCode`: δίνει και ανέβασμα αρχείων μέσα στο νήμα. Δεν περνιέται από τη
 * σελίδα του ticket, που έχει ήδη δικό της uploader στα «Συνημμένα».
 */
export function ClarificationBox({
  ticketId,
  ticketCode,
  disabled,
}: {
  ticketId: string
  ticketCode?: string
  disabled?: boolean
}) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [plain, setPlain] = useState('')
  const [editorKey, setEditorKey] = useState(0)
  const [kind, setKind] = useState<TicketReminderKind>('clarification')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const send = () =>
    startTransition(async () => {
      setError(null)
      const res = await requestClarification({ ticketId, message: text, kind })
      if (res.ok) {
        setText('')
        setPlain('')
        setEditorKey((k) => k + 1)
        router.refresh()
      } else setError(res.error)
    })

  return (
    <div className="space-y-2 rounded-lg border border-fluent-blue-200 bg-fluent-blue-50/30 p-3">
      <div>
        <label htmlFor={`ticket-reminder-kind-${ticketId}`} className="mb-1 block text-xs font-semibold text-fluent-neutral-70">Friendly reminder προς τον πελάτη</label>
        <select
          id={`ticket-reminder-kind-${ticketId}`}
          value={kind}
          onChange={(event) => setKind(event.target.value as TicketReminderKind)}
          disabled={pending || disabled}
          className="h-9 w-full rounded-md border border-neutral-300 bg-white px-2.5 text-sm focus:border-fluent-blue-500 focus:outline-none"
        >
          <option value="clarification">Απάντηση / διευκρίνιση</option>
          <option value="evaluation">Αξιολόγηση για ολοκλήρωση</option>
        </select>
      </div>
      <RichTextEditor
        key={editorKey}
        ariaLabel={kind === 'evaluation' ? 'Μήνυμα αξιολόγησης' : 'Ερώτηση διευκρίνισης'}
        disabled={pending || disabled}
        minHeight={110}
        placeholder={kind === 'evaluation' ? 'Ζητήστε επιβεβαίωση του αποτελέσματος…' : 'Τι θέλετε να ρωτήσετε τον πελάτη;'}
        onChange={(html, nextPlain) => { setText(html); setPlain(nextPlain) }}
      />
      <p className="text-[11px] text-fluent-neutral-60">
        Αποστέλλεται στον πελάτη αυτούσιο το κείμενό σας — email και ειδοποίηση — και καταγράφεται στο νήμα.
      </p>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={send} disabled={pending || disabled || plain.length < 5}
          className="rounded-md bg-fluent-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-fluent-blue-700 disabled:opacity-50">
          {pending ? 'Αποστολή…' : kind === 'evaluation' ? 'Αποστολή για αξιολόγηση' : 'Αποστολή reminder'}
        </button>
      </div>
      {ticketCode && !disabled && (
        <TicketAttachmentUpload
          code={ticketCode}
          note="Τα αρχεία μπαίνουν στα συνημμένα του ticket και τα βλέπει ο πελάτης."
        />
      )}
    </div>
  )
}
