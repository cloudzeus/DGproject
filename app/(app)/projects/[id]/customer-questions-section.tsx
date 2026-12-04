'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Alert20Regular,
  Add20Regular,
  Link20Regular,
  ChatBubblesQuestion20Regular,
} from '@fluentui/react-icons';
import { formatDurationGr } from '@/lib/tickets/format-duration';
import {
  answerCustomerQuestion,
  askCustomerQuestion,
  createTaskFromCustomerAnswer,
  linkCustomerAnswerToTask,
  remindCustomerQuestion,
} from './customer-question-actions';

import type { CustomerQuestionRow } from '@/lib/customer-questions';
export type { CustomerQuestionRow };

const dateFmt = new Intl.DateTimeFormat('el-GR', { dateStyle: 'short', timeStyle: 'short' });
const DAY = 86_400_000;
/** Πάνω από τόσες ημέρες χωρίς απάντηση, το ερώτημα σημαίνεται ως καθυστερημένο. */
const LATE_DAYS = 5;

export function CustomerQuestionsSection({
  projectId,
  questions,
  customers,
  tasks,
  currentUserId,
  isCustomer,
}: {
  projectId: string;
  questions: CustomerQuestionRow[];
  customers: { id: string; name: string | null; email: string }[];
  tasks: { id: string; title: string }[];
  currentUserId: string;
  isCustomer: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [askedToId, setAskedToId] = useState(customers[0]?.id ?? '');
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [linkPick, setLinkPick] = useState<Record<string, string>>({});
  const [now] = useState(() => Date.now());

  const stats = useMemo(() => {
    const open = questions.filter((q) => !q.answeredAt);
    const answered = questions.filter((q) => q.answeredAt);
    const late = open.filter((q) => now - Date.parse(q.createdAt) > LATE_DAYS * DAY).length;
    const avgMs = answered.length
      ? answered.reduce((sum, q) => sum + (Date.parse(q.answeredAt!) - Date.parse(q.createdAt)), 0) / answered.length
      : null;
    return {
      open: open.length,
      late,
      answered: answered.length,
      withoutTask: answered.filter((q) => !q.task).length,
      avg: avgMs === null ? null : formatDurationGr(new Date(0), new Date(avgMs)),
    };
  }, [questions, now]);

  const ordered = useMemo(
    () =>
      [...questions].sort((a, b) =>
        a.answeredAt && !b.answeredAt ? 1 : !a.answeredAt && b.answeredAt ? -1 : Date.parse(b.createdAt) - Date.parse(a.createdAt),
      ),
    [questions],
  );

  function run(action: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        const r = await action();
        if (!r.ok) {
          setError(r.error ?? 'Σφάλμα');
          return;
        }
        after?.();
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Σφάλμα');
      }
    });
  }

  if (isCustomer && questions.length === 0) return null;

  return (
    <section aria-labelledby="customer-questions-heading" className="mb-6 rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="customer-questions-heading" className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <ChatBubblesQuestion20Regular aria-hidden />
          {isCustomer ? 'Ερωτήματα της ομάδας προς εσάς' : 'Ερωτήματα προς τον πελάτη'}
        </h2>
        {!isCustomer && (
          <button
            type="button"
            onClick={() => setComposing((v) => !v)}
            aria-expanded={composing}
            className="flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-xs font-medium text-gray-800 transition-colors hover:bg-gray-50"
          >
            <Add20Regular aria-hidden className="h-4 w-4" />
            Νέο ερώτημα
          </button>
        )}
      </div>

      {!isCustomer && questions.length > 0 && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat
            label="Αναμένουν απάντηση"
            value={String(stats.open)}
            tone={stats.late > 0 ? 'warn' : stats.open > 0 ? 'neutral' : 'good'}
            hint={stats.late > 0 ? `${stats.late} πάνω από ${LATE_DAYS} ημέρες, στείλε υπενθύμιση` : stats.open > 0 ? 'Όλα μέσα στο χρόνο' : 'Κανένα σε εκκρεμότητα'}
          />
          <Stat
            label="Απαντήθηκαν"
            value={String(stats.answered)}
            tone={stats.withoutTask > 0 ? 'warn' : 'good'}
            hint={stats.withoutTask > 0 ? `${stats.withoutTask} χωρίς task, κάν' τα task ή σύνδεσέ τα` : 'Όλες οι απαντήσεις έχουν task'}
          />
          <Stat
            label="Μέσος χρόνος απάντησης"
            value={stats.avg ?? '—'}
            tone="neutral"
            hint={stats.avg ? 'Από την αποστολή ως την απάντηση' : 'Δεν υπάρχει ακόμα απάντηση'}
          />
        </div>
      )}

      {composing && !isCustomer && (
        <div className="mt-3 space-y-2 rounded bg-gray-50 p-3 text-sm">
          {customers.length === 0 ? (
            <p className="text-amber-800">
              Το έργο δεν έχει χρήστες portal του πελάτη. Πρόσθεσε λογαριασμό portal στην εταιρεία-πελάτη για να στείλεις ερώτημα.
            </p>
          ) : (
            <>
              <label className="block text-xs text-gray-600">
                Προς
                <select
                  value={askedToId}
                  onChange={(e) => setAskedToId(e.target.value)}
                  className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name ? `${c.name} · ${c.email}` : c.email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-gray-600">
                Ερώτημα
                <textarea
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
                />
              </label>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => askCustomerQuestion(projectId, { askedToId, question: text }),
                      () => {
                        setText('');
                        setComposing(false);
                      },
                    )
                  }
                  className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white disabled:bg-gray-300"
                >
                  {pending ? 'Αποστολή…' : 'Αποστολή ερωτήματος'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {ordered.length === 0 ? (
        !composing && (
          <p className="mt-3 text-sm text-gray-500">
            Στείλε ερώτημα σε επαφή του πελάτη. Θα δεις πότε απάντησε και θα κάνεις την απάντηση task.
          </p>
        )
      ) : (
        <ul className="mt-3 divide-y divide-gray-100 rounded border border-gray-200">
          {ordered.map((q) => {
            const waitDays = Math.floor((now - Date.parse(q.createdAt)) / DAY);
            const canAnswer = isCustomer && !q.answeredAt && q.askedToId === currentUserId;
            return (
              <li key={q.id} className="p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 whitespace-pre-line text-sm font-medium text-gray-900">{q.question}</p>
                  {q.answeredAt ? (
                    <span className="shrink-0 rounded bg-green-50 px-2 py-0.5 text-xs text-green-800">
                      Απαντήθηκε σε {formatDurationGr(new Date(q.createdAt), new Date(q.answeredAt))}
                    </span>
                  ) : (
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-xs ${
                        waitDays > LATE_DAYS ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      Αναμένει · {waitDays === 0 ? 'σήμερα' : `${waitDays} ${waitDays === 1 ? 'ημέρα' : 'ημέρες'}`}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  {isCustomer ? `Από ${q.askedByName}` : `Προς ${q.askedToName}`} · στάλθηκε {dateFmt.format(new Date(q.createdAt))}
                  {q.answeredAt && ` · απάντηση ${dateFmt.format(new Date(q.answeredAt))}`}
                  {!isCustomer && q.reminderCount > 0 &&
                    ` · ${q.reminderCount} ${q.reminderCount === 1 ? 'υπενθύμιση' : 'υπενθυμίσεις'}, τελευταία ${dateFmt.format(new Date(q.lastReminderAt!))}`}
                  {q.meetingSubject && ` · από τη σύσκεψη «${q.meetingSubject}»`}
                </p>

                {q.answer && (
                  <blockquote className="mt-2 whitespace-pre-line border-l-2 border-green-400 bg-gray-50 px-3 py-2 text-sm text-gray-800">
                    {q.answer}
                  </blockquote>
                )}

                {!isCustomer && !q.answeredAt && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => remindCustomerQuestion(projectId, q.id))}
                    className="mt-2 flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-xs font-medium text-gray-800 transition-colors hover:bg-gray-50 disabled:opacity-50"
                  >
                    <Alert20Regular aria-hidden className="h-4 w-4" />
                    Φιλική υπενθύμιση
                  </button>
                )}

                {!isCustomer && q.answeredAt && q.task && (
                  <Link
                    href={`/projects/${projectId}?task=${q.task.id}`}
                    className="mt-2 inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
                  >
                    <Link20Regular aria-hidden className="h-4 w-4" />
                    Task: {q.task.title}
                  </Link>
                )}

                {!isCustomer && q.answeredAt && !q.task && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => createTaskFromCustomerAnswer(projectId, q.id))}
                      className="flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white disabled:bg-gray-300"
                    >
                      <Add20Regular aria-hidden className="h-4 w-4" />
                      Νέο task από την απάντηση
                    </button>
                    <span className="text-xs text-gray-500">ή</span>
                    <select
                      aria-label="Υπάρχον task για σύνδεση"
                      value={linkPick[q.id] ?? ''}
                      onChange={(e) => setLinkPick((s) => ({ ...s, [q.id]: e.target.value }))}
                      className="max-w-[260px] rounded border border-gray-300 px-2 py-1 text-xs"
                    >
                      <option value="">Επίλεξε υπάρχον task…</option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={pending || !linkPick[q.id]}
                      onClick={() => run(() => linkCustomerAnswerToTask(projectId, q.id, linkPick[q.id]))}
                      className="flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-xs font-medium text-gray-800 transition-colors hover:bg-gray-50 disabled:opacity-50"
                    >
                      <Link20Regular aria-hidden className="h-4 w-4" />
                      Σύνδεση
                    </button>
                  </div>
                )}

                {canAnswer && (
                  <div className="mt-2 space-y-2">
                    <textarea
                      rows={3}
                      aria-label="Η απάντησή σας"
                      value={answers[q.id] ?? ''}
                      onChange={(e) => setAnswers((s) => ({ ...s, [q.id]: e.target.value }))}
                      className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      disabled={pending || !(answers[q.id] ?? '').trim()}
                      onClick={() => run(() => answerCustomerQuestion(q.id, answers[q.id] ?? ''))}
                      className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white disabled:bg-gray-300"
                    >
                      Αποστολή απάντησης
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: 'good' | 'warn' | 'neutral' }) {
  const color = tone === 'good' ? 'text-green-700' : tone === 'warn' ? 'text-amber-700' : 'text-gray-900';
  return (
    <div className="rounded bg-gray-50 px-3 py-2">
      <div className="text-xs text-gray-600">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${color}`}>{value}</div>
      <div className="text-xs text-gray-500">{hint}</div>
    </div>
  );
}
