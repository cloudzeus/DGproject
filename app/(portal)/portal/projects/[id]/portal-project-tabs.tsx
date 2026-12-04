'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { PortalStatusBar } from '@/components/portal/status-bar';
import {
  countByState,
  completionPct,
  totalOf,
  toPortalState,
  TASK_STATE_META,
  PORTAL_TASK_STATES,
} from '@/components/portal/task-status';
import { PortalProjectClient, type PortalTask } from './portal-project-client';
import { PortalQuestionsBoard } from './portal-questions-board';
import { CustomerQuestionsSection } from '@/app/(app)/projects/[id]/customer-questions-section';
import type { CustomerQuestionRow } from '@/lib/customer-questions';
import { PortalGantt } from './portal-gantt';
import { PortalTeam, type PortalTeamMember } from './portal-team';
import { PortalFiles, type PortalFile } from './portal-files';
import { PortalMeetingCard } from '@/components/portal/meeting-card';
import type { PortalMeetingSummary } from '@/lib/portal/meetings';

type Tab = 'overview' | 'questions' | 'tasks' | 'gantt' | 'files' | 'meetings' | 'team' | 'vault';

const fmtDay = new Intl.DateTimeFormat('el-GR', { day: 'numeric', month: 'short' });

/**
 * Η δομή της σελίδας έργου για τον πελάτη.
 *
 * Το πρόβλημα που λύνει: μία στήλη που μεγαλώνει με το έργο αναγκάζει τον πελάτη
 * να διαβάσει τα πάντα για να απαντήσει σε οτιδήποτε. Οι ερωτήσεις του είναι
 * τέσσερις — πάει καλά; τι γίνεται τώρα; χρειάζεται κάτι από μένα; ποιον ρωτάω;
 *
 * Η **Επισκόπηση** τις απαντά χωρίς κύλιση, ανεξάρτητα από το μέγεθος του έργου:
 * δείχνει μόνο ό,τι κινείται και ό,τι εκκρεμεί. Η πλήρης λίστα είναι ένα κλικ
 * μακριά για όποιον τη θέλει.
 *
 * Η κεφαλίδα με το ποσοστό είναι sticky ώστε η απάντηση στο «πάει καλά;» να μη
 * φεύγει ποτέ από την οθόνη.
 */
export function PortalProjectTabs({
  tasks,
  team,
  files,
  meetings,
  vault,
  initialTab,
  projectId,
  currentUserId,
  customerQuestions,
  projectName,
  projectCode,
  statusLabel,
  color,
  dueDate,
}: {
  tasks: PortalTask[];
  team: PortalTeamMember[];
  files: PortalFile[];
  meetings: PortalMeetingSummary[];
  vault: ReactNode;
  initialTab: Tab;
  projectId: string;
  currentUserId: string;
  customerQuestions: CustomerQuestionRow[];
  projectName: string;
  projectCode: string | null;
  statusLabel: string;
  color: string;
  dueDate: string | null;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);

  const counts = useMemo(() => countByState(tasks.map((t) => t.status)), [tasks]);
  const pct = completionPct(counts);
  const total = totalOf(counts);

  const inProgress = tasks.filter((t) => toPortalState(t.status) === 'inProgress');
  const inReview = tasks.filter((t) => toPortalState(t.status) === 'inReview');
  const openQuestions = [
    ...customerQuestions
      .filter((q) => !q.answeredAt && q.askedToId === currentUserId)
      .map((q) => ({ id: q.id, question: q.question, context: 'Ερώτημα για το έργο' })),
    ...tasks.flatMap((t) =>
      t.questions.filter((q) => !q.answer).map((q) => ({ id: q.id, question: q.question, context: t.title })),
    ),
  ];
  const questionCount =
    tasks.reduce((sum, task) => sum + task.questions.length, 0) + customerQuestions.length;

  // Πρόοδος: momentum τελευταίων 7 ημερών + εκκρεμείς ληξιπρόθεσμες. Αυτά απαντούν
  // το «προχωράει;» χωρίς να διαβάζει ο πελάτης τη λίστα.
  const now = Date.now();
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const doneThisWeek = tasks.filter(
    (t) => t.completedAt && now - new Date(t.completedAt).getTime() < WEEK_MS,
  ).length;
  const overdue = tasks.filter(
    (t) => t.dueDate && toPortalState(t.status) !== 'done' && new Date(t.dueDate).getTime() < now,
  ).length;
  const upcoming = tasks
    .filter((t) => t.dueDate && toPortalState(t.status) !== 'done')
    .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime())
    .slice(0, 5);
  const recentlyDone = tasks
    .filter((t) => t.completedAt)
    .sort((a, b) => new Date(b.completedAt!).getTime() - new Date(a.completedAt!).getTime())
    .slice(0, 5);

  const TABS: { key: Tab; label: string; count?: number }[] = [
    { key: 'overview', label: 'Επισκόπηση' },
    { key: 'questions', label: 'Ερωτήσεις', count: questionCount },
    { key: 'tasks', label: 'Εργασίες', count: total },
    { key: 'gantt', label: 'Gantt' },
    { key: 'vault', label: 'Vault' },
    { key: 'files', label: 'Αρχεία', count: files.length },
    { key: 'meetings', label: 'Συσκέψεις', count: meetings.length },
    { key: 'team', label: 'Ομάδα', count: team.length },
  ];

  return (
    <div>
      {/* ─── Sticky κεφαλίδα: η απάντηση στο «πάει καλά;» δεν φεύγει ποτέ ─── */}
      <div className="sticky top-14 z-30 -mx-4 border-b border-black/5 bg-fluent-neutral-4/85 px-4 pb-0 pt-3 backdrop-blur-xl lg:-mx-6 lg:px-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-fluent-neutral-60">
              {statusLabel}
              {projectCode && <span className="ml-2 font-mono normal-case">{projectCode}</span>}
            </p>
            <h1 className="flex items-center gap-2 truncate font-display text-xl font-semibold tracking-tight text-fluent-neutral-90">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
              {projectName}
            </h1>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-display text-2xl font-semibold leading-none tabular-nums text-fluent-neutral-90">
              {pct}
              <span className="text-base font-medium text-fluent-neutral-60">%</span>
            </p>
            <p className="text-[10px] tabular-nums text-fluent-neutral-60">
              {counts.done}/{total} εργασίες
              {dueDate && ` · ${fmtDay.format(new Date(dueDate))}`}
            </p>
          </div>
        </div>

        <div className="mt-2.5">
          <PortalStatusBar counts={counts} showLegend={false} height="h-1.5" />
        </div>

        <nav className="mt-3 flex gap-1 overflow-x-auto" aria-label="Ενότητες έργου">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative min-h-11 shrink-0 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors ${
                  active
                    ? 'text-fluent-blue-700'
                    : 'text-fluent-neutral-60 hover:text-fluent-neutral-90'
                }`}
              >
                {t.label}
                {t.count !== undefined && (
                  <span className="ml-1.5 text-xs tabular-nums text-fluent-neutral-50">{t.count}</span>
                )}
                {active && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t bg-fluent-blue-600" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pt-6">
        {tab === 'overview' && (
          <div className="space-y-5">
            {/* ─── Πρόοδος με μια ματιά: καταστάσεις, momentum, καθυστερήσεις ─── */}
            {total > 0 && (
              <section className="rounded-xl border border-fluent-neutral-10 bg-white p-4 shadow-fluent-2">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="font-display text-sm font-semibold text-fluent-neutral-90">
                    Η εξέλιξη του έργου
                  </h2>
                  <p className="text-[11px] tabular-nums text-fluent-neutral-60">
                    {doneThisWeek > 0 && (
                      <span className="mr-2 text-fluent-accent-green">
                        +{doneThisWeek} αυτή την εβδομάδα
                      </span>
                    )}
                    {overdue > 0 && (
                      <span className="font-semibold text-fluent-accent-red">
                        {overdue} σε καθυστέρηση
                      </span>
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PORTAL_TASK_STATES.map((s) => (
                    <div
                      key={s}
                      className="rounded-lg border border-black/5 px-3 py-2"
                      style={{ borderLeftWidth: 3, borderLeftColor: TASK_STATE_META[s].color }}
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-fluent-neutral-60">
                        {TASK_STATE_META[s].label}
                      </div>
                      <div className="mt-0.5 font-display text-lg font-semibold tabular-nums text-fluent-neutral-90">
                        {counts[s]}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {openQuestions.length > 0 && (
              <section className="rounded-xl border border-fluent-accent-orange/25 bg-[#fffaf5] p-4">
                <h2 className="font-display text-sm font-semibold text-fluent-neutral-90">
                  Χρειαζόμαστε την απάντησή σας
                </h2>
                <div className="mt-2 space-y-2">
                  {openQuestions.slice(0, 4).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setTab('questions')}
                      className="block w-full rounded-lg bg-white/70 px-3 py-2 text-left transition-colors hover:bg-white"
                    >
                      <p className="text-[11px] text-fluent-neutral-60">{q.context}</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-fluent-neutral-90">{q.question}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <OverviewList
              title="Σε εξέλιξη τώρα"
              empty="Καμία εργασία σε ενεργή δουλειά αυτή τη στιγμή."
              tasks={[...inProgress, ...inReview]}
              onOpen={() => setTab('tasks')}
            />

            {upcoming.length > 0 && (
              <OverviewList
                title="Επόμενες προθεσμίες"
                tasks={upcoming}
                showDue
                onOpen={() => setTab('tasks')}
              />
            )}

            {recentlyDone.length > 0 && (
              <OverviewList
                title="Ολοκληρώθηκαν πρόσφατα"
                tasks={recentlyDone}
                showCompleted
                onOpen={() => setTab('tasks')}
              />
            )}
          </div>
        )}

        {tab === 'questions' && (
          <CustomerQuestionsSection
            projectId={projectId}
            questions={customerQuestions}
            customers={[]}
            tasks={[]}
            currentUserId={currentUserId}
            isCustomer
          />
        )}
        {tab === 'questions' && <PortalQuestionsBoard tasks={tasks} />}
        {tab === 'tasks' && <PortalProjectClient tasks={tasks} />}
        {tab === 'gantt' && (
          <PortalGantt projectId={projectId} projectName={projectName} color={color} tasks={tasks} />
        )}
        {tab === 'vault' && vault}
        {tab === 'files' && <PortalFiles files={files} />}
        {tab === 'team' && <PortalTeam members={team} projectCode={projectCode} projectName={projectName} />}
        {tab === 'meetings' && (
          <section>
            <h2 className="mb-2 font-display text-base font-semibold text-fluent-neutral-90">
              Πρακτικά συσκέψεων
            </h2>
            {meetings.length === 0 ? (
              <p className="rounded-xl border border-dashed border-fluent-neutral-20 bg-white/60 px-4 py-8 text-center text-xs text-fluent-neutral-60">
                Δεν έχουν δημοσιευτεί πρακτικά για αυτό το έργο ακόμα.
              </p>
            ) : (
              <div className="space-y-3">
                {meetings.map((m) => (
                  <PortalMeetingCard key={m.id} meeting={m} showProject={false} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function OverviewList({
  title,
  tasks,
  empty,
  showDue,
  showCompleted,
  onOpen,
}: {
  title: string;
  tasks: PortalTask[];
  empty?: string;
  showDue?: boolean;
  showCompleted?: boolean;
  onOpen: () => void;
}) {
  return (
    <section>
      <h2 className="mb-2 font-display text-sm font-semibold text-fluent-neutral-90">{title}</h2>
      {tasks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-fluent-neutral-20 bg-white/60 px-4 py-6 text-center text-xs text-fluent-neutral-60">
          {empty}
        </p>
      ) : (
        <div className="divide-y divide-black/5 overflow-hidden rounded-xl border border-fluent-neutral-10 bg-white shadow-fluent-2">
          {tasks.map((t) => {
            const state = toPortalState(t.status);
            return (
              <button
                key={t.id}
                type="button"
                onClick={onOpen}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-fluent-neutral-4"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: TASK_STATE_META[state].color }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-sm text-fluent-neutral-90">
                  {t.title}
                </span>
                {showDue && t.dueDate && (
                  <span className="shrink-0 text-[11px] tabular-nums text-fluent-neutral-60">
                    {fmtDay.format(new Date(t.dueDate))}
                  </span>
                )}
                {showCompleted && t.completedAt && (
                  <span className="shrink-0 text-[11px] tabular-nums text-fluent-neutral-60">
                    {fmtDay.format(new Date(t.completedAt))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
