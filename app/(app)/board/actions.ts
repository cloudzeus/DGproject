'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma'
import { RICH_TEXT_MAX_LENGTH, richTextToHtml, richTextToPlain, sanitizeRichText } from '@/lib/rich-text';
import { sendTrackedEmail } from '@/lib/email-tracking';
import { computeInProgressTimerUpdate } from '@/lib/task-in-progress-timer';
import { createNotifications, notifyTaskStatusChange } from '@/lib/notifications';
import {
  defaultFriendlyReminderMessage,
  friendlyReminderNotification,
  friendlyReminderSubject,
  parseFriendlyReminderKind,
  selectFriendlyReminderRecipients,
  type FriendlyReminderKind,
} from '@/lib/reminders/policy';
import { canApprove, isApprovalGatedTransition } from '@/lib/approval';
import { parseBillableHours } from '@/lib/task-lifecycle';
import { isDualConfirmedVaultRequest } from '@/lib/vault-request-policy';
import type { TaskStatus } from '@prisma/client';

const STATUSES: TaskStatus[] = ['backlog', 'todo', 'in_progress', 'review', 'done', 'cancelled'];

async function requireTaskEditor(taskId: string) {
  const session = await auth();
  if (!session?.user?.id) throw new Error('Unauthorized');
  const role = session.user.role;
  // Viewers (clients) are read-only — they can ask/answer questions but never edit tasks.
  if (role === 'viewer') throw new Error('Forbidden: viewer role cannot edit');
  if (role === 'admin' || role === 'manager') return session.user.id;

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      createdById: true,
      assignees: { select: { userId: true } },
      project: { select: { ownerId: true, members: { select: { userId: true } } } },
    },
  });
  if (!task) throw new Error('Task not found');

  const uid = session.user.id;
  const isOwnerOrMember =
    task.project.ownerId === uid ||
    task.project.members.some((m) => m.userId === uid) ||
    task.assignees.some((a) => a.userId === uid) ||
    task.createdById === uid;

  if (!isOwnerOrMember) throw new Error('Forbidden');
  return uid;
}

export async function updateTaskStatus(taskId: string, status: TaskStatus, billableHours?: number | null) {
  if (!STATUSES.includes(status)) return { ok: false, error: 'Invalid status.' };
  let parsedBillableHours: number | null = null;
  try {
    parsedBillableHours = status === 'done' ? parseBillableHours(billableHours) : null;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Μη έγκυρες χρεώσιμες ώρες.' };
  }
  const userId = await requireTaskEditor(taskId);
  const session = await auth();
  const actorRole = session?.user?.role ?? 'member';

  const previous = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      status: true,
      title: true,
      createdById: true,
      inProgressStartedAt: true,
      inProgressAccumulatedMs: true,
      projectId: true,
      project: { select: { approverId: true, ownerId: true, name: true } },
      assignees: { select: { userId: true } },
      requesters: { select: { userId: true } },
      watchers: { select: { userId: true } },
      vaultRequest: { select: { status: true, providerConfirmedAt: true, requesterConfirmedAt: true } },
    },
  });
  if (!previous) return { ok: false, error: 'Task not found.' };
  if (status === 'done' && previous.vaultRequest && !isDualConfirmedVaultRequest(previous.vaultRequest)) {
    return { ok: false, error: 'Η ολοκλήρωση γίνεται από το Vault αφού επιβεβαιώσουν και οι δύο πλευρές.' };
  }

  const from = previous.status;
  const approverId = previous.project.approverId;

  if (
    isApprovalGatedTransition(approverId, from, status) &&
    !canApprove({ approverId, ownerId: previous.project.ownerId, userId, userRole: actorRole })
  ) {
    return { ok: false, error: 'Μόνο ο υπεύθυνος έγκρισης (approver) μπορεί να εγκρίνει αυτή την εργασία.' };
  }

  const timerFields = computeInProgressTimerUpdate(
    previous.status,
    status,
    previous.inProgressStartedAt,
    previous.inProgressAccumulatedMs,
  );

  const task = await prisma.task.update({
    where: { id: taskId },
    data: { status, billableHours: parsedBillableHours, completedAt: status === 'done' ? new Date() : null, ...timerFields },
    select: { projectId: true, project: { select: { workspaceId: true } } },
  });

  await prisma.activity.create({
    data: {
      workspaceId: task.project.workspaceId,
      projectId: task.projectId,
      taskId,
      actorId: userId,
      action: status === 'done' ? 'completed' : 'moved',
      targetType: 'task',
      metadata: { to: status },
    },
  });

  if (from !== status) {
    await notifyTaskStatusChange({
      taskId,
      projectId: task.projectId,
      actorId: userId,
      from,
      to: status,
      approverId,
      taskTitle: previous.title,
      projectName: previous.project.name,
      createdById: previous.createdById,
      ownerId: previous.project.ownerId,
      assigneeIds: previous.assignees.map((a) => a.userId),
      requesterIds: previous.requesters.map((r) => r.userId),
      watcherIds: previous.watchers.map((w) => w.userId),
    });
  }

  revalidatePath('/board');
  revalidatePath('/dashboard');
  revalidatePath(`/projects/${task.projectId}`);
  return { ok: true };
}

const APP_URL = process.env.NEXTAUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? '';

function formatDue(d: Date | null): string {
  if (!d) return '—';
  return d.toLocaleDateString('el-GR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendTaskReminder(
  taskId: string,
  customMessage?: string,
  kindInput?: FriendlyReminderKind,
) {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: 'Unauthorized' };
  // Server Actions are directly callable: never rely on the button being hidden.
  if (session.user.userType !== 'employee' || session.user.role === 'viewer') {
    return { ok: false, error: 'Το friendly reminder διατίθεται μόνο σε υπαλλήλους.' };
  }

  const kind = parseFriendlyReminderKind(kindInput);
  if (!kind) return { ok: false, error: 'Μη έγκυρος σκοπός υπενθύμισης.' };
  const custom = sanitizeRichText(customMessage ?? '');
  if (custom.length > RICH_TEXT_MAX_LENGTH) return { ok: false, error: 'Το μήνυμα είναι πολύ μεγάλο.' };

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      title: true,
      dueDate: true,
      priority: true,
      status: true,
      projectId: true,
      project: { select: { ownerId: true, name: true, color: true, members: { select: { userId: true } } } },
      assignees: { select: { userId: true, user: { select: { id: true, email: true, name: true, userType: true } } } },
      requesters: { select: { user: { select: { id: true, email: true, name: true, userType: true } } } },
      creator: { select: { id: true, email: true, name: true, userType: true } },
      createdById: true,
    },
  });
  if (!task) return { ok: false, error: 'Η εργασία δεν βρέθηκε.' };

  const uid = session.user.id;
  const role = session.user.role;
  const authorized =
    role === 'admin' ||
    role === 'manager' ||
    task.project.ownerId === uid ||
    task.project.members.some((m) => m.userId === uid) ||
    task.assignees.some((a) => a.userId === uid) ||
    task.createdById === uid;
  if (!authorized) return { ok: false, error: 'Forbidden' };

  const employees = <T extends { userType: string }>(people: T[]) => people.filter((person) => person.userType === 'employee');
  const recipients = selectFriendlyReminderRecipients({
    kind,
    actorId: uid,
    assignees: employees(task.assignees.map((entry) => entry.user)),
    requesters: employees(task.requesters.map((entry) => entry.user)),
    creator: task.creator.userType === 'employee' ? task.creator : null,
  });
  if (recipients.length === 0) {
    return {
      ok: false,
      error: kind === 'evaluation'
        ? 'Δεν υπάρχει άλλος αιτών ή δημιουργός για αξιολόγηση.'
        : 'Η εργασία δεν έχει άλλο υπεύθυνο υλοποίησης ως παραλήπτη.',
    };
  }

  const sender = session.user.name ?? session.user.email ?? 'A-Sisyphus';
  const message = custom || defaultFriendlyReminderMessage(kind);
  const taskPath = `/board?task=${encodeURIComponent(taskId)}`;
  const link = APP_URL ? `${APP_URL.replace(/\/$/, '')}${taskPath}` : '';
  const safeTitle = escapeHtml(task.title);
  const safeProject = escapeHtml(task.project.name);
  const safeSender = escapeHtml(sender);
  const safeMessage = richTextToHtml(message);
  const notification = friendlyReminderNotification(kind);

  // In-app delivery is independent from the mail provider, so a temporary
  // Mailgun failure cannot silently lose the requested reminder.
  await createNotifications(recipients.map((recipient) => ({
    userId: recipient.id,
    title: notification.title,
    message: `Ο/Η ${sender} για «${task.title}» (${task.project.name}): ${richTextToPlain(message)}`,
    type: notification.type,
    link: taskPath,
  })));

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1f1f1f;">
      <div style="border-left: 4px solid ${task.project.color}; padding-left: 16px; margin-bottom: 20px;">
        <div style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: #616161;">${safeProject}</div>
        <h1 style="margin: 4px 0 0; font-size: 20px; font-weight: 600; color: #242424;">${safeTitle}</h1>
      </div>
      <p style="font-size: 14px; line-height: 1.5; color: #424242;">
        Friendly reminder από τον/την <strong>${safeSender}</strong>.
      </p>
      <div style="background: #F5F5F5; border-radius: 6px; padding: 12px 14px; margin: 12px 0; font-size: 14px; white-space: pre-wrap; color: #333;">${safeMessage}</div>
      <table style="border-collapse: collapse; margin: 16px 0; font-size: 13px;">
        <tr><td style="padding: 4px 12px 4px 0; color: #616161;">Προθεσμία</td><td style="padding: 4px 0; color: #242424; font-weight: 500;">${escapeHtml(formatDue(task.dueDate))}</td></tr>
        <tr><td style="padding: 4px 12px 4px 0; color: #616161;">Προτεραιότητα</td><td style="padding: 4px 0; color: #242424; font-weight: 500;">${escapeHtml(task.priority)}</td></tr>
        <tr><td style="padding: 4px 12px 4px 0; color: #616161;">Κατάσταση</td><td style="padding: 4px 0; color: #242424; font-weight: 500;">${escapeHtml(task.status)}</td></tr>
      </table>
      ${link ? `<a href="${link}" style="display: inline-block; background: #0078D4; color: white; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: 600;">Άνοιγμα εργασίας</a>` : ''}
    </div>
  `;

  let emailed = 0;
  let failed = 0;
  for (const recipient of recipients) {
    try {
      await sendTrackedEmail({
        to: recipient.email,
        subject: friendlyReminderSubject(kind, task.title),
        html,
        projectId: task.projectId,
        taskId,
        userId: uid,
        note: `task_reminder_${kind}`,
        bodyPreview: richTextToPlain(message),
      });
      emailed += 1;
    } catch (error) {
      failed += 1;
      console.warn('[task reminder] email failed', { taskId, recipientId: recipient.id, error });
    }
  }

  return { ok: true, sent: recipients.length, emailed, failed };
}
