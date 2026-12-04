'use client'

import { useState, useTransition } from 'react'
import { Mail20Regular, Send20Regular } from '@fluentui/react-icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  selectFriendlyReminderRecipients,
  type FriendlyReminderKind,
} from '@/lib/reminders/policy'

type Recipient = { id: string; name: string }
type SendResult = {
  ok: boolean
  error?: string
  sent?: number
  emailed?: number
  failed?: number
} | void

const KIND_OPTIONS: { value: FriendlyReminderKind; label: string; hint: string }[] = [
  { value: 'progress', label: 'Υπενθύμιση εξέλιξης', hint: 'Ζητά μια σύντομη ενημέρωση για την πορεία.' },
  { value: 'clarification', label: 'Απάντηση / διευκρίνιση', hint: 'Ζητά απάντηση σε ερώτηση ή διευκρίνιση για να συνεχιστεί η εργασία.' },
  { value: 'evaluation', label: 'Αξιολόγηση για ολοκλήρωση', hint: 'Ζητά από τους αιτούντες να επιβεβαιώσουν ότι το αποτέλεσμα είναι αποδεκτό και το task μπορεί να κλείσει.' },
]

export function TaskReminderComposer({
  actorId,
  assignees,
  requesters,
  creator,
  onSend,
  disabled = false,
}: {
  actorId: string
  assignees: Recipient[]
  requesters: Recipient[]
  creator?: Recipient | null
  onSend: (message: string, kind: FriendlyReminderKind) => Promise<SendResult>
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<FriendlyReminderKind>('progress')
  const [message, setMessage] = useState('')
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const recipients = selectFriendlyReminderRecipients({ kind, actorId, assignees, requesters, creator })
  const selectedOption = KIND_OPTIONS.find((option) => option.value === kind) ?? KIND_OPTIONS[0]

  function send() {
    setFeedback(null)
    startTransition(async () => {
      try {
        const result = await onSend(message, kind)
        if (!result?.ok) {
          setFeedback({ ok: false, text: result?.error ?? 'Αποτυχία αποστολής.' })
          return
        }
        const emailSummary = typeof result.emailed === 'number'
          ? ` Email: ${result.emailed}${result.failed ? ` · απέτυχαν: ${result.failed}` : ''}.`
          : ''
        setFeedback({
          ok: true,
          text: `Στάλθηκε ειδοποίηση σε ${result.sent ?? recipients.length} παραλήπτες.${emailSummary}`,
        })
        setMessage('')
      } catch (error) {
        setFeedback({ ok: false, text: error instanceof Error ? error.message : 'Αποτυχία αποστολής.' })
      }
    })
  }

  return (
    <section className="rounded-lg border border-fluent-blue-200 bg-fluent-blue-50/40 p-3" aria-label="Friendly reminder">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-fluent-neutral-70">
            <Mail20Regular className="h-4 w-4" /> Friendly reminder
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fluent-neutral-60">
            Ευγενική υπενθύμιση με email και ειδοποίηση εντός εφαρμογής. Δεν αλλάζει την κατάσταση του task.
          </p>
        </div>
        {!open && (
          <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)} disabled={disabled}>
            Σύνταξη
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-fluent-blue-200/70 pt-3">
          <div>
            <label htmlFor={`reminder-kind-${actorId}`} className="mb-1 block text-xs font-medium text-fluent-neutral-70">Σκοπός</label>
            <select
              id={`reminder-kind-${actorId}`}
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as FriendlyReminderKind)
                setFeedback(null)
              }}
              disabled={pending}
              className="h-10 w-full rounded-md border border-fluent-neutral-20 bg-white px-3 text-sm focus:border-fluent-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-fluent-blue-300"
            >
              {KIND_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <p className="mt-1 text-xs leading-relaxed text-fluent-neutral-60">{selectedOption.hint}</p>
          </div>

          <p className="rounded-md bg-white/80 px-3 py-2 text-xs text-fluent-neutral-70">
            {recipients.length > 0 ? (
              <>Παραλήπτες: <span className="font-medium">{recipients.map((recipient) => recipient.name).join(', ')}</span></>
            ) : kind === 'evaluation' ? (
              'Δεν υπάρχει άλλος αιτών ή δημιουργός ως παραλήπτης.'
            ) : (
              'Δεν υπάρχει άλλος υπεύθυνος υλοποίησης ως παραλήπτης.'
            )}
          </p>

          <div>
            <label htmlFor={`reminder-message-${actorId}`} className="mb-1 block text-xs font-medium text-fluent-neutral-70">Προσωπικό μήνυμα (προαιρετικό)</label>
            <textarea
              id={`reminder-message-${actorId}`}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={3000}
              rows={3}
              placeholder={kind === 'evaluation' ? 'π.χ. Παρακαλώ επιβεβαιώστε ότι το αποτέλεσμα σας καλύπτει για να κλείσουμε το task.' : 'π.χ. Μπορείς να μας απαντήσεις στο παραπάνω ερώτημα;'}
              className="w-full rounded-md border border-fluent-neutral-20 bg-white px-3 py-2 text-sm focus:border-fluent-blue-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-fluent-blue-300"
            />
          </div>

          {feedback && (
            <p role="status" className={cn(
              'rounded-md border px-3 py-2 text-xs',
              feedback.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700',
            )}>
              {feedback.text}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setOpen(false)
                setFeedback(null)
                setMessage('')
              }}
              disabled={pending}
            >
              Κλείσιμο
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={<Send20Regular className="h-4 w-4" />}
              onClick={send}
              disabled={pending || disabled || recipients.length === 0 || message.length > 3000}
            >
              {pending ? 'Αποστολή…' : 'Αποστολή reminder'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
