'use client';

import { PersonClock20Regular } from '@fluentui/react-icons';
import { waitingOnCustomer, type WaitingQuestion } from '@/lib/tasks/waiting';
import { formatSpent } from '@/lib/task-in-progress-timer';

/**
 * «Σε αναμονή πελάτη» — φαίνεται όσο υπάρχει αναπάντητο ερώτημα προς πελάτη.
 * Προκύπτει από τα ερωτήματα της εργασίας, άρα δεν υπάρχει περίπτωση να μείνει
 * κολλημένο: σβήνει μόνο του μόλις έρθει η απάντηση. Παράλληλα το ρολόι του
 * in_progress σταματά (lib/tasks/waiting.ts), οπότε η αναμονή δεν προσμετράται
 * στον δικό μας χρόνο υλοποίησης.
 */
export function WaitingOnCustomerBadge({
  questions,
  size = 'sm',
  className = '',
}: {
  questions: readonly WaitingQuestion[] | null | undefined;
  size?: 'xs' | 'sm';
  className?: string;
}) {
  const waiting = waitingOnCustomer(questions);
  if (!waiting) return null;

  const sizeClass = size === 'xs' ? 'h-5 px-1.5 text-[10px] gap-1' : 'h-6 px-2 text-[11px] gap-1.5';
  const iconClass = size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5';

  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium tabular-nums bg-fluent-accent-orange/10 text-fluent-accent-orange border-fluent-accent-orange/20 ${sizeClass} ${className}`}
      title={`Σε αναμονή πελάτη από ${waiting.since.toLocaleDateString('el-GR')} · ${
        waiting.count === 1 ? '1 αναπάντητο ερώτημα' : `${waiting.count} αναπάντητα ερωτήματα`
      }. Ο χρόνος αναμονής δεν μετράει ως χρόνος υλοποίησης.`}
    >
      <PersonClock20Regular className={iconClass} />
      <span>Αναμονή πελάτη · {formatSpent(waiting.ms)}</span>
    </span>
  );
}
