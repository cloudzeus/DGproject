'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  askCustomerQuestion,
  listCustomersForProject,
} from '../../customer-question-actions';

type ActionItem = {
  title: string;
  description: string;
  assigneeEmail: string | null;
  dueDate: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  confidence: number;
  sourceQuote: string;
  sourceTimestampSec: number;
};

type Customer = { id: string; name: string | null; email: string };
type Done = { kind: 'task' | 'ticket' | 'question'; key: string; label: string; href: string };

type ProjectOption = {
  id: string;
  name: string;
  status: string;
};

/**
 * Action items list with a per-item "Create in another project" picker.
 *
 * The primary project's auto-tasks were already created during meeting
 * processing. This component lets admins create ADDITIONAL tasks in other
 * projects for items where the meeting touched multiple projects.
 *
 * State is per-item — selecting a project and clicking "Create" fires a POST
 * to /api/meetings/:id/create-task. On success we show a "Created" pill with
 * a link to the project, and reset the picker so they can add to yet another
 * project if needed.
 */
export function ActionItemsList({
  meetingId,
  primaryProjectId,
  actionItems,
  projects,
}: {
  meetingId: string;
  primaryProjectId: string;
  actionItems: ActionItem[];
  projects: ProjectOption[];
}) {
  const router = useRouter();
  const [picker, setPicker] = useState<Record<number, string>>({});
  const [pending, setPending] = useState<Record<number, boolean>>({});
  const [createdAt, setCreatedAt] = useState<Record<number, Done[]>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  // Ανοιχτός συντάκτης ερωτήματος: μία γραμμή τη φορά.
  const [composer, setComposer] = useState<{
    index: number;
    projectId: string;
    customers: Customer[] | null;
    askedToId: string;
    text: string;
  } | null>(null);

  function addDone(i: number, done: Done) {
    setCreatedAt((s) => ({ ...s, [i]: [...(s[i] ?? []), done] }));
  }
  function projectName(id: string) {
    return projects.find((p) => p.id === id)?.name ?? id;
  }

  async function createTicket(i: number) {
    const projectId = picker[i] || primaryProjectId;
    setPending((s) => ({ ...s, [i]: true }));
    setErrors((s) => ({ ...s, [i]: '' }));
    try {
      const res = await fetch(`/api/meetings/${meetingId}/create-ticket`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionItemIndex: i, projectId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors((s) => ({ ...s, [i]: data.error ?? 'Σφάλμα' }));
        return;
      }
      addDone(i, { kind: 'ticket', key: data.ticket.id, label: data.ticket.code, href: `/tickets/${data.ticket.id}` });
    } catch (e) {
      setErrors((s) => ({ ...s, [i]: e instanceof Error ? e.message : 'Network error' }));
    } finally {
      setPending((s) => ({ ...s, [i]: false }));
    }
  }

  async function openComposer(i: number) {
    const projectId = picker[i] || primaryProjectId;
    const a = actionItems[i];
    setErrors((s) => ({ ...s, [i]: '' }));
    setComposer({ index: i, projectId, customers: null, askedToId: '', text: `${a.title}\n\n${a.description}`.trim() });
    try {
      const customers = await listCustomersForProject(projectId);
      setComposer((c) =>
        c && c.index === i ? { ...c, customers, askedToId: customers[0]?.id ?? '' } : c,
      );
    } catch (e) {
      setComposer(null);
      setErrors((s) => ({ ...s, [i]: e instanceof Error ? e.message : 'Σφάλμα' }));
    }
  }

  async function sendQuestion() {
    if (!composer) return;
    const { index: i, projectId, askedToId, text } = composer;
    if (!askedToId) {
      setErrors((s) => ({ ...s, [i]: 'Επίλεξε παραλήπτη.' }));
      return;
    }
    setPending((s) => ({ ...s, [i]: true }));
    try {
      const result = await askCustomerQuestion(projectId, { askedToId, question: text, meetingNoteId: projectId === primaryProjectId ? meetingId : null });
      if (!result.ok) {
        setErrors((s) => ({ ...s, [i]: result.error }));
        return;
      }
      addDone(i, { kind: 'question', key: result.id, label: `Ερώτημα · ${projectName(projectId)}`, href: `/projects/${projectId}?tab=questions` });
      setComposer(null);
    } catch (e) {
      setErrors((s) => ({ ...s, [i]: e instanceof Error ? e.message : 'Σφάλμα' }));
    } finally {
      setPending((s) => ({ ...s, [i]: false }));
    }
  }

  async function createInProject(actionItemIndex: number) {
    // Fall back to the primary project when the admin hasn't explicitly changed
    // the picker yet — same as the "current pick" rendered in the UI.
    const projectId = picker[actionItemIndex] ?? primaryProjectId;
    if (!projectId) return;
    setPending((s) => ({ ...s, [actionItemIndex]: true }));
    setErrors((s) => ({ ...s, [actionItemIndex]: '' }));
    try {
      const res = await fetch(`/api/meetings/${meetingId}/create-task`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionItemIndex, projectId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors((s) => ({ ...s, [actionItemIndex]: data.error ?? 'Σφάλμα' }));
        return;
      }
      addDone(actionItemIndex, {
        kind: 'task',
        key: data.task.id,
        label: projectName(projectId),
        href: `/projects/${projectId}`,
      });
      // Reset picker for this row so admin can pick yet another project
      setPicker((s) => ({ ...s, [actionItemIndex]: '' }));
      router.refresh();
    } catch (e) {
      setErrors((s) => ({
        ...s,
        [actionItemIndex]: e instanceof Error ? e.message : 'Network error',
      }));
    } finally {
      setPending((s) => ({ ...s, [actionItemIndex]: false }));
    }
  }

  return (
    <ul className="space-y-3">
      {actionItems.map((a, i) => {
        const createdHere = createdAt[i] ?? [];
        // Default the picker to the primary project — admin can change per item.
        const currentPick = picker[i] ?? primaryProjectId;
        return (
          <li key={i} className="rounded border border-gray-200 bg-white p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-medium">{a.title}</div>
                <p className="mt-1 text-sm text-gray-700">{a.description}</p>
                <blockquote className="mt-2 border-l-2 border-gray-300 pl-3 text-xs italic text-gray-500">
                  &quot;{a.sourceQuote}&quot; — {formatSec(a.sourceTimestampSec)}
                </blockquote>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
                <ConfidenceBadge c={a.confidence} />
                <PriorityBadge p={a.priority} />
                {a.dueDate && (
                  <span className="rounded bg-gray-100 px-2 py-0.5 text-gray-700">
                    due {a.dueDate}
                  </span>
                )}
                {a.assigneeEmail && (
                  <span className="max-w-[160px] truncate text-gray-500">
                    → {a.assigneeEmail}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
              <span className="text-xs text-gray-500">Έργο:</span>
              <select
                value={currentPick}
                onChange={(e) => setPicker((s) => ({ ...s, [i]: e.target.value }))}
                disabled={pending[i]}
                className="rounded border border-gray-300 px-2 py-1 text-xs"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === primaryProjectId ? ' · primary' : ''}
                    {p.status !== 'active' ? ` (${p.status})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => createInProject(i)}
                disabled={pending[i] || !currentPick}
                className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white disabled:bg-gray-300"
              >
                {pending[i] ? 'Δημιουργία…' : 'Task'}
              </button>
              <button
                type="button"
                onClick={() => createTicket(i)}
                disabled={pending[i] || !currentPick}
                title="Αίτημα ή πρόβλημα του πελάτη, περνά από τη ροή των tickets"
                className="rounded border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-800 transition-colors hover:bg-gray-50 disabled:opacity-50"
              >
                Ticket
              </button>
              <button
                type="button"
                onClick={() => (composer?.index === i ? setComposer(null) : openComposer(i))}
                disabled={pending[i] || !currentPick}
                aria-expanded={composer?.index === i}
                className="rounded border border-blue-300 bg-white px-3 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-50"
              >
                Ερώτημα στον πελάτη
              </button>

              {createdHere.map((c) => (
                <a
                  key={c.key}
                  href={c.href}
                  className="rounded bg-green-50 px-2 py-0.5 text-xs text-green-700 hover:bg-green-100"
                >
                  ✓ {c.kind === 'ticket' ? `Ticket ${c.label}` : c.kind === 'task' ? `Task · ${c.label}` : c.label}
                </a>
              ))}

              {errors[i] && <span role="alert" className="text-xs text-red-600">{errors[i]}</span>}
            </div>

            {composer?.index === i && (
              <div className="mt-2 space-y-2 rounded bg-gray-50 p-3 text-xs">
                {composer.customers === null ? (
                  <p className="text-gray-500">Φόρτωση επαφών του πελάτη…</p>
                ) : composer.customers.length === 0 ? (
                  <p className="text-amber-800">
                    Το έργο «{projectName(composer.projectId)}» δεν έχει χρήστες portal του πελάτη. Πρόσθεσε
                    λογαριασμό portal στην εταιρεία-πελάτη για να στείλεις ερώτημα.
                  </p>
                ) : (
                  <>
                    <label className="block">
                      <span className="text-gray-600">Προς</span>
                      <select
                        value={composer.askedToId}
                        onChange={(e) => setComposer({ ...composer, askedToId: e.target.value })}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1"
                      >
                        {composer.customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name ? `${c.name} · ${c.email}` : c.email}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-gray-600">Ερώτημα</span>
                      <textarea
                        rows={3}
                        value={composer.text}
                        onChange={(e) => setComposer({ ...composer, text: e.target.value })}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-gray-500">Ο πελάτης απαντά από το portal· θα δεις πότε απάντησε.</span>
                      <button
                        type="button"
                        onClick={sendQuestion}
                        disabled={pending[i]}
                        className="rounded bg-blue-600 px-3 py-1 font-medium text-white disabled:bg-gray-300"
                      >
                        {pending[i] ? 'Αποστολή…' : 'Αποστολή ερωτήματος'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ConfidenceBadge({ c }: { c: number }) {
  const pct = Math.round(c * 100);
  let cls = 'bg-gray-100 text-gray-700';
  if (c >= 0.85) cls = 'bg-green-100 text-green-700';
  else if (c >= 0.6) cls = 'bg-amber-100 text-amber-700';
  else cls = 'bg-red-100 text-red-700';
  return <span className={`rounded px-2 py-0.5 ${cls}`}>conf {pct}%</span>;
}

function PriorityBadge({ p }: { p: string }) {
  const styles: Record<string, string> = {
    urgent: 'bg-red-100 text-red-700',
    high: 'bg-orange-100 text-orange-700',
    medium: 'bg-blue-100 text-blue-700',
    low: 'bg-gray-100 text-gray-700',
  };
  return <span className={`rounded px-2 py-0.5 ${styles[p] ?? styles.medium}`}>{p}</span>;
}

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
