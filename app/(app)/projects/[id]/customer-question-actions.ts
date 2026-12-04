'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { sendTrackedEmail } from '@/lib/email-tracking';
import { createNotifications } from '@/lib/notifications';
import { emailLayout, quote, appUrl, formatGreekDateTime } from '@/lib/email-templates';
import { defaultFriendlyReminderMessage } from '@/lib/reminders/policy';
import { formatDurationGr } from '@/lib/tickets/format-duration';
import { canSendReminder, isProjectCustomer, listProjectCustomers, taskFromAnswer } from '@/lib/customer-questions';

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Μόνο η ομάδα του έργου (όχι πελάτης) ρωτά, υπενθυμίζει και μετατρέπει απαντήσεις. */
async function requireStaffProject(projectId: string) {
  const session = await auth();
  if (!session?.user?.id) throw new Error('Unauthorized');
  if (session.user.userType === 'customer') throw new Error('Forbidden');
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, color: true, ownerId: true },
  });
  if (!project) throw new Error('Το έργο δεν βρέθηκε.');
  const privileged = session.user.role === 'admin' || session.user.role === 'manager';
  if (!privileged && project.ownerId !== session.user.id) {
    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: session.user.id } },
    });
    if (!member) throw new Error('Forbidden');
  }
  return { user: { ...session.user, id: session.user.id }, project };
}

function revalidate(projectId: string) {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/portal/projects/${projectId}`);
  revalidatePath('/portal');
}

function portalLink(projectId: string) {
  return `/portal/projects/${projectId}?tab=questions`;
}

async function emailCustomer(params: {
  kind: 'question' | 'reminder';
  projectId: string;
  projectName: string;
  projectColor: string | null;
  to: { name: string | null; email: string };
  senderId: string;
  question: string;
  askedAt: Date;
}) {
  const reminder = params.kind === 'reminder';
  const html = emailLayout({
    recipientName: params.to.name ?? params.to.email,
    header: {
      kicker: { text: reminder ? 'Φιλική υπενθύμιση' : 'Νέο ερώτημα', tone: 'info' },
      eyebrow: { text: params.projectName, color: params.projectColor ?? undefined },
      title: reminder ? 'Περιμένουμε την απάντησή σας' : 'Η ομάδα του έργου χρειάζεται μια απάντηση',
    },
    body: `
      ${reminder ? `<p style="font-size:14px;line-height:1.6;">${defaultFriendlyReminderMessage('clarification')}</p>` : ''}
      ${quote({ body: params.question, tone: 'info' })}
      <p style="font-size:12px;color:#616161;">Στάλθηκε ${formatGreekDateTime(params.askedAt)}</p>`,
    actions: [{ label: 'Απάντηση στο portal', url: appUrl(portalLink(params.projectId)), variant: 'primary' }],
  });
  try {
    await sendTrackedEmail({
      to: params.to.email,
      subject: `[${params.projectName}] ${reminder ? 'Υπενθύμιση: ' : ''}Ερώτημα της ομάδας`,
      html,
      projectId: params.projectId,
      userId: params.senderId,
      note: reminder ? 'customer-question-reminder' : 'customer-question',
      bodyPreview: params.question,
    });
  } catch (e) {
    // Το ερώτημα έχει ήδη αποθηκευτεί και φαίνεται στο portal· το email είναι ειδοποίηση.
    console.warn('[customer question email] failed', e);
  }
}

/** Οι χρήστες portal του πελάτη του έργου, για τον επιλογέα παραλήπτη. */
export async function listCustomersForProject(projectId: string) {
  await requireStaffProject(projectId);
  return listProjectCustomers(projectId);
}

export async function askCustomerQuestion(
  projectId: string,
  input: { askedToId: string; question: string; meetingNoteId?: string | null },
): Promise<Result<{ id: string }>> {
  const { user, project } = await requireStaffProject(projectId);
  const question = input.question.trim();
  if (question.length < 2) return { ok: false, error: 'Το ερώτημα είναι πολύ σύντομο.' };
  if (question.length > 4000) return { ok: false, error: 'Το ερώτημα είναι πολύ μεγάλο.' };
  if (!(await isProjectCustomer(projectId, input.askedToId))) {
    return { ok: false, error: 'Ο παραλήπτης δεν είναι χρήστης portal του πελάτη του έργου.' };
  }
  if (input.meetingNoteId) {
    const meeting = await prisma.meetingNote.findUnique({
      where: { id: input.meetingNoteId },
      select: { projectId: true },
    });
    if (meeting?.projectId !== projectId) return { ok: false, error: 'Η σύσκεψη δεν ανήκει στο έργο.' };
  }

  const created = await prisma.customerQuestion.create({
    data: {
      projectId,
      askedById: user.id,
      askedToId: input.askedToId,
      question,
      meetingNoteId: input.meetingNoteId ?? null,
    },
    select: { id: true, createdAt: true, askedTo: { select: { id: true, name: true, email: true } } },
  });

  await createNotifications([
    {
      userId: created.askedTo.id,
      title: 'Νέο ερώτημα από την ομάδα',
      message: `Η ομάδα του έργου ${project.name} χρειάζεται μια απάντηση.`,
      type: 'question',
      link: portalLink(projectId),
    },
  ]);
  if (created.askedTo.email) {
    await emailCustomer({
      kind: 'question',
      projectId,
      projectName: project.name,
      projectColor: project.color,
      to: created.askedTo,
      senderId: user.id,
      question,
      askedAt: created.createdAt,
    });
  }

  revalidate(projectId);
  return { ok: true, id: created.id };
}

export async function remindCustomerQuestion(projectId: string, questionId: string): Promise<Result> {
  const { user, project } = await requireStaffProject(projectId);
  const q = await prisma.customerQuestion.findUnique({
    where: { id: questionId },
    select: {
      projectId: true,
      question: true,
      answeredAt: true,
      createdAt: true,
      lastReminderAt: true,
      askedTo: { select: { id: true, name: true, email: true } },
    },
  });
  if (!q || q.projectId !== projectId) return { ok: false, error: 'Το ερώτημα δεν βρέθηκε.' };
  if (q.answeredAt) return { ok: false, error: 'Το ερώτημα έχει ήδη απαντηθεί.' };
  if (!canSendReminder(q.lastReminderAt)) {
    return { ok: false, error: 'Στάλθηκε υπενθύμιση πριν από λιγότερο από μία ώρα.' };
  }

  await prisma.customerQuestion.update({
    where: { id: questionId },
    data: { reminderCount: { increment: 1 }, lastReminderAt: new Date() },
  });
  await createNotifications([
    {
      userId: q.askedTo.id,
      title: 'Φιλική υπενθύμιση — ζητείται απάντηση',
      message: `Η ομάδα του έργου ${project.name} περιμένει την απάντησή σας.`,
      type: 'question',
      link: portalLink(projectId),
    },
  ]);
  if (q.askedTo.email) {
    await emailCustomer({
      kind: 'reminder',
      projectId,
      projectName: project.name,
      projectColor: project.color,
      to: q.askedTo,
      senderId: user.id,
      question: q.question,
      askedAt: q.createdAt,
    });
  }

  revalidate(projectId);
  return { ok: true };
}

/**
 * Απάντηση από τον ίδιο τον παραλήπτη, είτε μέσα από την εφαρμογή είτε από το portal.
 * Ίδιος κανόνας με το portal scope: ο παραλήπτης ΚΑΙ πελάτης του έργου.
 */
export async function answerCustomerQuestion(questionId: string, answer: string): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: 'Απαιτείται σύνδεση.' };
  const text = answer.trim().slice(0, 5000);
  if (!text) return { ok: false, error: 'Η απάντηση είναι κενή.' };

  const q = await prisma.customerQuestion.findUnique({
    where: { id: questionId },
    select: {
      projectId: true,
      askedToId: true,
      answeredAt: true,
      createdAt: true,
      question: true,
      askedBy: { select: { id: true, name: true, email: true } },
      project: { select: { name: true, color: true } },
    },
  });
  if (
    !q ||
    q.askedToId !== session.user.id ||
    !(await isProjectCustomer(q.projectId, session.user.id))
  ) {
    return { ok: false, error: 'Το ερώτημα δεν βρέθηκε.' };
  }
  if (q.answeredAt) return { ok: false, error: 'Το ερώτημα έχει ήδη απαντηθεί.' };

  // updateMany με answeredAt: null ώστε δύο ταυτόχρονες απαντήσεις να μη γράψουν η μία πάνω στην άλλη.
  const answeredAt = new Date();
  const { count } = await prisma.customerQuestion.updateMany({
    where: { id: questionId, answeredAt: null },
    data: { answer: text, answeredAt },
  });
  if (count === 0) return { ok: false, error: 'Το ερώτημα έχει ήδη απαντηθεί.' };

  const responder = session.user.name ?? session.user.email;
  await createNotifications([
    {
      userId: q.askedBy.id,
      title: 'Ο πελάτης απάντησε',
      message: `${responder} απάντησε σε ${formatDurationGr(q.createdAt, answeredAt)} στο έργο ${q.project.name}.`,
      type: 'question',
      link: `/projects/${q.projectId}?tab=questions`,
    },
  ]);
  if (q.askedBy.email) {
    try {
      await sendTrackedEmail({
        to: q.askedBy.email,
        subject: `[${q.project.name}] Απάντηση πελάτη`,
        html: emailLayout({
          recipientName: q.askedBy.name ?? q.askedBy.email,
          header: {
            kicker: { text: 'Απάντηση πελάτη', tone: 'success' },
            eyebrow: { text: q.project.name, color: q.project.color ?? undefined },
            title: `Απάντησε σε ${formatDurationGr(q.createdAt, answeredAt)}`,
          },
          body: `${quote({ body: q.question, tone: 'info' })}${quote({ body: text, tone: 'success' })}`,
          actions: [
            { label: 'Άνοιγμα ερωτημάτων', url: appUrl(`/projects/${q.projectId}?tab=questions`), variant: 'primary' },
          ],
        }),
        projectId: q.projectId,
        userId: session.user.id,
        note: 'customer-question-answer',
        bodyPreview: text,
      });
    } catch (e) {
      console.warn('[customer answer email] failed', e);
    }
  }

  revalidate(q.projectId);
  return { ok: true };
}

const ALREADY_LINKED = 'Η απάντηση είναι ήδη συνδεδεμένη με task.';

async function loadAnswered(projectId: string, questionId: string) {
  const q = await prisma.customerQuestion.findUnique({
    where: { id: questionId },
    select: {
      projectId: true,
      question: true,
      answer: true,
      answeredAt: true,
      taskId: true,
      askedTo: { select: { name: true, email: true } },
    },
  });
  if (!q || q.projectId !== projectId) return { ok: false as const, error: 'Το ερώτημα δεν βρέθηκε.' };
  if (!q.answer || !q.answeredAt) return { ok: false as const, error: 'Το ερώτημα δεν έχει απαντηθεί ακόμα.' };
  if (q.taskId) return { ok: false as const, error: ALREADY_LINKED };
  return { ok: true as const, q: { ...q, answer: q.answer, answeredAt: q.answeredAt } };
}

export async function createTaskFromCustomerAnswer(
  projectId: string,
  questionId: string,
): Promise<Result<{ taskId: string }>> {
  const { user } = await requireStaffProject(projectId);
  const loaded = await loadAnswered(projectId, questionId);
  if (!loaded.ok) return loaded;
  const { q } = loaded;

  const { title, description } = taskFromAnswer({
    question: q.question,
    answer: q.answer,
    answeredByName: q.askedTo.name ?? q.askedTo.email,
    answeredAt: q.answeredAt,
  });
  // Αν κάποιος άλλος το συνέδεσε στο μεταξύ, το rollback σβήνει και το νέο task.
  const taskId = await prisma
    .$transaction(async (tx) => {
      const created = await tx.task.create({
        data: { projectId, title, description, status: 'todo', createdById: user.id },
        select: { id: true },
      });
      const { count } = await tx.customerQuestion.updateMany({
        where: { id: questionId, taskId: null },
        data: { taskId: created.id },
      });
      if (count === 0) throw new Error(ALREADY_LINKED);
      return created.id;
    })
    .catch((e: unknown) => (e instanceof Error && e.message === ALREADY_LINKED ? null : Promise.reject(e)));
  if (!taskId) return { ok: false, error: ALREADY_LINKED };

  revalidate(projectId);
  return { ok: true, taskId };
}

export async function linkCustomerAnswerToTask(
  projectId: string,
  questionId: string,
  taskId: string,
): Promise<Result> {
  const { user } = await requireStaffProject(projectId);
  const loaded = await loadAnswered(projectId, questionId);
  if (!loaded.ok) return loaded;
  const { q } = loaded;
  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { projectId: true } });
  if (task?.projectId !== projectId) return { ok: false, error: 'Το task δεν ανήκει στο έργο.' };

  const { description } = taskFromAnswer({
    question: q.question,
    answer: q.answer,
    answeredByName: q.askedTo.name ?? q.askedTo.email,
    answeredAt: q.answeredAt,
  });
  // Το Q&A μπαίνει ως εσωτερικό σχόλιο, ώστε όποιος δουλεύει το task να βλέπει την απάντηση.
  const linked = await prisma.$transaction(async (tx) => {
    const { count } = await tx.customerQuestion.updateMany({
      where: { id: questionId, taskId: null },
      data: { taskId },
    });
    if (count === 0) return false;
    await tx.comment.create({ data: { taskId, authorId: user.id, content: description } });
    return true;
  });
  if (!linked) return { ok: false, error: ALREADY_LINKED };

  revalidate(projectId);
  return { ok: true };
}
