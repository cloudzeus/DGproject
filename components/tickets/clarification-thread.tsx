'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { polishClarification, requestClarification } from '@/app/(app)/tickets/followup-actions'
import type { TicketReminderKind } from '@/lib/reminders/policy'

export type ThreadMessage = { id: string; direction: string; body: string; createdAt: string | Date }

export function ThreadList({ messages }: { messages: ThreadMessage[] }) {
  if (messages.length === 0) return null
  return (
    <div className="space-y-2">
      {messages.map((m) => (
        <div key={m.id} className={`max-w-[85%] rounded-lg p-3 text-sm ${m.direction === 'outbound' ? 'ml-auto bg-fluent-blue-600/10' : 'bg-black/5'}`}>
          <p className="mb-1 text-[11px] font-semibold text-fluent-neutral-60">
            {m.direction === 'outbound' ? 'Ομάδα' : 'Πελάτης'} · {new Date(m.createdAt).toLocaleString('el-GR')}
          </p>
          <p className="whitespace-pre-wrap">{m.body}</p>
        </div>
      ))}
    </div>
  )
}

export function ClarificationBox({ ticketId, disabled }: { ticketId: string; disabled?: boolean }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [kind, setKind] = useState<TicketReminderKind>('clarification')
  const [original, setOriginal] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const send = () =>
    startTransition(async () => {
      setError(null)
      const res = await requestClarification({ ticketId, message: text, kind })
      if (res.ok) {
        setText('')
        setOriginal(null)
        router.refresh()
      } else setError(res.error)
    })

  const enrich = () =>
    startTransition(async () => {
      setError(null)
      const res = await polishClarification({ ticketId, text })
      if (res.ok) {
        setOriginal(text)
        setText(res.text)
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
      <textarea
        aria-label={kind === 'evaluation' ? 'Μήνυμα αξιολόγησης' : 'Ερώτηση διευκρίνισης'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={3000}
        rows={3}
        placeholder={kind === 'evaluation' ? 'Ζητήστε από τον πελάτη να επιβεβαιώσει το αποτέλεσμα ή να περιγράψει τι χρειάζεται διόρθωση.' : 'Τι θέλετε να ρωτήσετε τον πελάτη;'}
        className="w-full rounded-md border border-neutral-300 bg-white p-2.5 text-sm focus:border-fluent-blue-500 focus:outline-none"
      />
      <p className="text-[11px] text-fluent-neutral-60">
        Αποστέλλεται email και ειδοποίηση στον πελάτη και καταγράφεται στο νήμα. Το AI αλλάζει μόνο το πρόχειρο, ποτέ το απεσταλμένο κείμενο χωρίς έλεγχο.
      </p>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={enrich} disabled={pending || disabled || text.trim().length < 5}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium text-fluent-neutral-80 hover:bg-black/5 disabled:opacity-50">
          {pending ? 'Περιμένετε…' : '✨ Εμπλουτισμός με AI'}
        </button>
        <button type="button" onClick={send} disabled={pending || disabled || text.trim().length < 5}
          className="rounded-md bg-fluent-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-fluent-blue-700 disabled:opacity-50">
          {pending ? 'Αποστολή…' : kind === 'evaluation' ? 'Αποστολή για αξιολόγηση' : 'Αποστολή reminder'}
        </button>
        {original !== null && (
          <button type="button" disabled={pending} onClick={() => { setText(original); setOriginal(null) }}
            className="text-xs text-fluent-blue-600 hover:underline disabled:opacity-50">
            Επαναφορά αρχικού
          </button>
        )}
      </div>
    </div>
  )
}
