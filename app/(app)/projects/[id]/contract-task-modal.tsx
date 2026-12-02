'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Add20Regular, ArrowSync20Regular, Sparkle20Regular } from '@fluentui/react-icons'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import type { ContractTaskSuggestion } from '@/lib/contracts/task-plan'
import { createContractTasks, generateContractTaskSuggestions } from './contract-actions'

type EditableTask = ContractTaskSuggestion & { selected: boolean }

const PRIORITY_LABELS = { low: 'Χαμηλή', medium: 'Μεσαία', high: 'Υψηλή', urgent: 'Επείγουσα' } as const

export function ContractTaskModal({ projectId, onClose, onCreated }: {
  projectId: string
  onClose: () => void
  onCreated: (count: number) => void
}) {
  const router = useRouter()
  const [tasks, setTasks] = useState<EditableTask[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, startCreating] = useTransition()
  const started = useRef(false)

  const analyze = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await generateContractTaskSuggestions(projectId)
      if (!result.ok) { setError(result.error); return }
      setTasks(result.data.map((task) => ({ ...task, selected: true })))
    } catch {
      setError('Η AI ανάλυση απέτυχε. Δοκίμασε ξανά.')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void analyze()
  }, [analyze])

  const selected = tasks.filter((task) => task.selected)
  const totalHours = selected.reduce((sum, task) => sum + (Number(task.estimatedHours) || 0), 0)

  function update(index: number, patch: Partial<EditableTask>) {
    setTasks((current) => current.map((task, i) => i === index ? { ...task, ...patch } : task))
  }

  function create() {
    setError(null)
    if (selected.length === 0) { setError('Επίλεξε τουλάχιστον μία εργασία.'); return }
    if (selected.some((task) => task.title.trim().length < 3 || !Number.isFinite(Number(task.estimatedHours)) || Number(task.estimatedHours) <= 0)) {
      setError('Κάθε επιλεγμένη εργασία χρειάζεται τίτλο και θετική εκτίμηση ωρών.')
      return
    }
    startCreating(async () => {
      const result = await createContractTasks(projectId, selected.map(({ selected: _selected, ...task }) => ({
        ...task,
        title: task.title.trim(),
        description: task.description.trim(),
        estimatedHours: Number(task.estimatedHours),
      })))
      if (!result.ok) { setError(result.error); return }
      onCreated(result.data.tasksCreated)
      router.refresh()
      onClose()
    })
  }

  return (
    <Modal
      title="AI εργασίες από τη σύμβαση"
      description="Τεκμηριωμένες προτάσεις με εκτίμηση ωρών. Έλεγξε και επεξεργάσου πριν τη δημιουργία."
      onClose={onClose}
      size="lg"
    >
      {loading ? (
        <div className="py-12 text-center" role="status">
          <Sparkle20Regular className="mx-auto h-8 w-8 text-fluent-blue-600" />
          <p className="mt-3 text-sm font-medium text-fluent-neutral-80">Αναλύεται η σύμβαση και υπολογίζονται οι ώρες…</p>
          <p className="mt-1 text-xs text-fluent-neutral-60">Μπορεί να χρειαστεί λίγος χρόνος για μεγάλα έγγραφα.</p>
        </div>
      ) : error && tasks.length === 0 ? (
        <div className="py-8 text-center">
          <p role="alert" className="text-sm text-fluent-accent-red">{error}</p>
          <Button className="mt-4" variant="secondary" icon={<ArrowSync20Regular />} onClick={() => void analyze()}>Νέα προσπάθεια</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-fluent-blue-50 px-4 py-3 text-sm">
            <label className="flex items-center gap-2 font-medium text-fluent-neutral-80">
              <input
                type="checkbox"
                className="h-4 w-4 accent-fluent-blue-600"
                checked={selected.length === tasks.length && tasks.length > 0}
                onChange={(event) => setTasks((current) => current.map((task) => ({ ...task, selected: event.target.checked })))}
              />
              Επιλογή όλων
            </label>
            <span className="text-fluent-neutral-70">{selected.length} εργασίες · <strong>{totalHours.toLocaleString('el-GR')} ώρες</strong></span>
          </div>

          <div className="space-y-3">
            {tasks.map((task, index) => (
              <article key={index} className={`rounded-lg border p-4 ${task.selected ? 'border-fluent-blue-200 bg-white' : 'border-black/5 bg-fluent-neutral-4 opacity-70'}`}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Επιλογή εργασίας ${index + 1}`}
                    className="mt-2 h-4 w-4 shrink-0 accent-fluent-blue-600"
                    checked={task.selected}
                    onChange={(event) => update(index, { selected: event.target.checked })}
                  />
                  <div className="min-w-0 flex-1 space-y-3">
                    <input
                      aria-label={`Τίτλος εργασίας ${index + 1}`}
                      value={task.title}
                      maxLength={200}
                      onChange={(event) => update(index, { title: event.target.value })}
                      className="h-10 w-full rounded-md border border-fluent-neutral-20 px-3 text-sm font-medium outline-none focus:border-fluent-blue-500"
                    />
                    <textarea
                      aria-label={`Περιγραφή εργασίας ${index + 1}`}
                      value={task.description}
                      rows={3}
                      maxLength={8000}
                      onChange={(event) => update(index, { description: event.target.value })}
                      className="w-full resize-y rounded-md border border-fluent-neutral-20 px-3 py-2 text-sm leading-6 outline-none focus:border-fluent-blue-500"
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs font-medium text-fluent-neutral-70">
                        Εκτιμώμενες ώρες
                        <input
                          type="number"
                          min={0.5}
                          max={1000}
                          step={0.5}
                          value={task.estimatedHours}
                          onChange={(event) => update(index, { estimatedHours: Number(event.target.value) })}
                          className="mt-1 h-9 w-full rounded-md border border-fluent-neutral-20 px-3 text-sm outline-none focus:border-fluent-blue-500"
                        />
                      </label>
                      <label className="text-xs font-medium text-fluent-neutral-70">
                        Προτεραιότητα
                        <select
                          value={task.priority}
                          onChange={(event) => update(index, { priority: event.target.value as ContractTaskSuggestion['priority'] })}
                          className="mt-1 h-9 w-full rounded-md border border-fluent-neutral-20 bg-white px-3 text-sm outline-none focus:border-fluent-blue-500"
                        >
                          {Object.entries(PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                    <blockquote className="border-l-2 border-fluent-blue-300 bg-fluent-blue-50/40 px-3 py-2 text-xs leading-5 text-fluent-neutral-60">«{task.sourceQuote}»</blockquote>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {error && <p role="alert" className="text-sm text-fluent-accent-red">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/5 pt-4">
            <p className="text-xs text-fluent-neutral-60">Χωρίς ανάθεση, ημερολόγιο ή Teams. Οι ώρες καταχωρίζονται ως εκτίμηση.</p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={onClose} disabled={creating}>Ακύρωση</Button>
              <Button type="button" variant="primary" icon={<Add20Regular />} onClick={create} disabled={creating || selected.length === 0}>
                {creating ? 'Δημιουργία…' : selected.length === 1 ? 'Δημιουργία 1 εργασίας' : `Δημιουργία ${selected.length} εργασιών`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
