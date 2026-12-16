'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RichTextEditor } from '@/components/ui/rich-text-editor'

export function PublicReplyForm({ code, token }: { code: string; token: string }) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [plain, setPlain] = useState('')
  // Μη ελεγχόμενος editor — καθαρίζει με remount μετά την αποστολή.
  const [editorKey, setEditorKey] = useState(0)
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState('sending')
    const res = await fetch(`/api/tickets/${code}/reply?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    })
    if (res.ok) {
      setState('sent'); setBody(''); setPlain(''); setEditorKey((k) => k + 1); router.refresh()
    } else {
      const data = await res.json().catch(() => ({}))
      setError(data.error === 'rate_limited' ? 'Πολλές απαντήσεις — δοκιμάστε αργότερα.' : 'Η αποστολή απέτυχε — δοκιμάστε ξανά.')
      setState('error')
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-2">
      <RichTextEditor
        key={editorKey}
        ariaLabel="Η απάντησή σας"
        disabled={state === 'sending'}
        minHeight={120}
        placeholder="Γράψτε την απάντησή σας…"
        onChange={(html, nextPlain) => { setBody(html); setPlain(nextPlain) }}
      />
      {state === 'error' && <p className="text-sm text-[#a4262c]">{error}</p>}
      {state === 'sent' && <p className="text-sm text-[#0f7b0f]">Η απάντησή σας καταχωρήθηκε — ευχαριστούμε.</p>}
      <button type="submit" disabled={state === 'sending' || plain.length === 0}
        className="rounded-lg bg-[#0078d4] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {state === 'sending' ? 'Αποστολή…' : 'Αποστολή απάντησης'}
      </button>
    </form>
  )
}
