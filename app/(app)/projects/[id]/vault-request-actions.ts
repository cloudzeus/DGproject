'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { encryptVaultValue, VaultCryptoError } from '@/lib/vault-crypto';
import {
  canAccessVaultRequest,
  canConfirmVaultRequest,
  canReviewVaultRequest,
  canSubmitVaultRequest,
} from '@/lib/vault-request-policy';
import type { VaultRequestCreateInput, VaultRequestSubmitInput } from '@/lib/vault-request-types';
import { canAccessProjectVault } from '@/lib/vault-policy';
import { listVaultShareRecipients } from '@/lib/vault-data';
import { computeInProgressTimerUpdate } from '@/lib/task-in-progress-timer';

const metadataSchema = z.object({
  providerId: z.string().min(1).max(191),
  label: z.string().trim().min(2).max(120).regex(/^[^\r\n\0]+$/),
  category: z.enum(['api_key', 'connection_string', 'credential', 'other']),
  environment: z.enum(['development', 'staging', 'production', 'other']),
  description: z.string().trim().min(2).max(4000),
});

const submissionSchema = z.object({
  value: z.string().min(1).max(32_768),
  note: z.string().trim().max(4000).optional(),
});

const messageSchema = z.string().trim().min(2).max(4000);

type ActionResult = { ok: boolean; error?: string; requestId?: string; taskId?: string; secretId?: string };

async function requireParticipant(projectId: string) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) throw new Error('Η συνεδρία έληξε. Συνδέσου ξανά.');

  const [user, project] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, isAIAgent: true, mustChangePassword: true, role: true, userType: true, companyId: true },
    }),
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        workspaceId: true,
        ownerId: true,
        primaryCompanyId: true,
        members: { select: { userId: true } },
      },
    }),
  ]);
  if (!user || user.isAIAgent || user.mustChangePassword) throw new Error('Δεν έχεις πρόσβαση σε αυτή την ενέργεια.');
  if (!project) throw new Error('Το έργο δεν βρέθηκε.');

  if (!canAccessProjectVault(user, project)) {
    throw new Error('Δεν έχεις πρόσβαση στα αιτήματα Vault αυτού του έργου.');
  }
  return { user, project };
}

async function requireRequest(projectId: string, requestId: string) {
  const context = await requireParticipant(projectId);
  const request = await prisma.vaultRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      projectId: true,
      taskId: true,
      requesterId: true,
      providerId: true,
      requester: { select: { userType: true } },
      provider: { select: { userType: true } },
      secretId: true,
      label: true,
      category: true,
      environment: true,
      status: true,
      providerConfirmedAt: true,
      requesterConfirmedAt: true,
      secret: { select: { id: true, createdById: true } },
      task: {
        select: {
          status: true,
          inProgressStartedAt: true,
          inProgressAccumulatedMs: true,
        },
      },
    },
  });
  if (!request || request.projectId !== projectId || !canAccessVaultRequest(context.user.id, request)) {
    throw new Error('Το αίτημα Vault δεν βρέθηκε.');
  }
  return { ...context, request };
}

function requestLink(projectId: string, requestId: string, userType: string) {
  const prefix = userType === 'customer' ? '/portal' : '';
  return `${prefix}/projects/${projectId}?tab=vault&request=${requestId}`;
}

function revalidateVaultRequest(projectId: string) {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/portal/projects/${projectId}`);
  revalidatePath('/board');
  revalidatePath('/dashboard');
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function cryptoErrorMessage(error: unknown): string {
  return error instanceof VaultCryptoError
    ? 'Το κλειδί κρυπτογράφησης του Vault δεν είναι σωστά ρυθμισμένο.'
    : 'Η κρυπτογραφική ενέργεια απέτυχε.';
}

export async function createVaultRequest(
  projectId: string,
  input: VaultRequestCreateInput,
): Promise<ActionResult> {
  const { user, project } = await requireParticipant(projectId);
  const parsed = metadataSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Συμπλήρωσε αποδέκτη, τίτλο, τύπο, περιβάλλον και περιγραφή.' };
  if (parsed.data.providerId === user.id) return { ok: false, error: 'Επίλεξε ένα άλλο μέλος του έργου.' };

  const recipients = await listVaultShareRecipients(projectId, user.id, {
    primaryCompanyId: project.primaryCompanyId,
    customerView: user.userType === 'customer',
  });
  const provider = recipients.find((recipient) => recipient.id === parsed.data.providerId);
  if (!provider) {
    return { ok: false, error: 'Ο αποδέκτης πρέπει να έχει πρόσβαση στο Vault του έργου.' };
  }

  const requestId = randomUUID();
  const taskId = randomUUID();
  await prisma.$transaction(async (tx) => {
    await tx.task.create({
      data: {
        id: taskId,
        projectId,
        title: `Vault: ${parsed.data.label}`,
        description: 'Ασφαλής ανταλλαγή μυστικού με διμερή επιβεβαίωση στο Vault του έργου.',
        status: 'todo',
        visibility: 'internal',
        addToCalendar: false,
        addToTeams: false,
        createdById: user.id,
        requesters: { create: { userId: user.id } },
        assignees: { create: { userId: parsed.data.providerId } },
        vaultRequest: {
          create: {
            id: requestId,
            projectId,
            requesterId: user.id,
            providerId: parsed.data.providerId,
            label: parsed.data.label,
            category: parsed.data.category,
            environment: parsed.data.environment,
            description: parsed.data.description,
          },
        },
      },
    });
    await tx.activity.create({
      data: {
        workspaceId: project.workspaceId,
        projectId,
        taskId,
        actorId: user.id,
        action: 'created',
        targetType: 'task',
        metadata: { source: 'vault_request', requestId },
      },
    });
    await tx.notification.create({
      data: {
        userId: parsed.data.providerId,
        title: 'Νέο αίτημα Vault',
        message: `Ο/Η ${user.name ?? user.email} ζητά το «${parsed.data.label}» στο έργο ${project.name}.`,
        type: 'approval',
        link: requestLink(projectId, requestId, provider.userType),
      },
    });
  });

  revalidateVaultRequest(projectId);
  return { ok: true, requestId, taskId };
}

export async function submitVaultRequest(
  projectId: string,
  requestId: string,
  input: VaultRequestSubmitInput,
): Promise<ActionResult> {
  const { user, project, request } = await requireRequest(projectId, requestId);
  if (!canSubmitVaultRequest(user.id, request)) {
    return { ok: false, error: 'Μόνο ο αποδέκτης μπορεί να υποβάλει τιμή όσο το αίτημα είναι ανοιχτό.' };
  }
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Συμπλήρωσε τη μυστική τιμή. Η σημείωση μπορεί να μείνει κενή.' };
  if (request.secret && request.secret.createdById !== user.id) {
    return { ok: false, error: 'Το συνδεδεμένο μυστικό δεν ανήκει στον αποδέκτη.' };
  }

  const secretId = request.secretId ?? randomUUID();
  let encrypted: ReturnType<typeof encryptVaultValue>;
  try {
    encrypted = encryptVaultValue(parsed.data.value, { projectId, secretId });
  } catch (error) {
    return { ok: false, error: cryptoErrorMessage(error) };
  }

  const now = new Date();
  const timerFields = computeInProgressTimerUpdate(
    request.task.status,
    'review',
    request.task.inProgressStartedAt,
    request.task.inProgressAccumulatedMs,
    now,
  );

  try {
    await prisma.$transaction(async (tx) => {
      if (request.secretId) {
        await tx.vaultSecret.update({
          where: { id: secretId },
          data: {
            label: request.label,
            category: request.category,
            environment: request.environment,
            ...encrypted,
            version: { increment: 1 },
            updatedById: user.id,
          },
        });
      } else {
        await tx.vaultSecret.create({
          data: {
            id: secretId,
            projectId,
            label: request.label,
            category: request.category,
            environment: request.environment,
            ...encrypted,
            createdById: user.id,
          },
        });
      }
      await tx.vaultSecretShare.upsert({
        where: { secretId_userId: { secretId, userId: request.requesterId } },
        create: { secretId, userId: request.requesterId, sharedById: user.id },
        update: { sharedById: user.id },
      });
      const changed = await tx.vaultRequest.updateMany({
        where: { id: requestId, status: { in: ['pending', 'changes_requested'] } },
        data: {
          secretId,
          status: 'awaiting_requester_confirmation',
          providerConfirmedAt: now,
          requesterConfirmedAt: null,
        },
      });
      if (changed.count !== 1) throw new Error('REQUEST_STATE_CHANGED');
      await tx.task.update({
        where: { id: request.taskId },
        data: { status: 'review', completedAt: null, ...timerFields },
      });
      if (parsed.data.note) {
        await tx.vaultRequestMessage.create({
          data: { requestId, authorId: user.id, body: parsed.data.note },
        });
      }
      await tx.vaultAuditLog.create({
        data: {
          projectId,
          secretId,
          actorId: user.id,
          action: request.secretId ? 'updated' : 'created',
          metadata: { source: 'vault_request', requestId, label: request.label },
        },
      });
      await tx.notification.create({
        data: {
          userId: request.requesterId,
          title: 'Υποβλήθηκε μυστικό στο Vault',
          message: `Το «${request.label}» αναμένει τον έλεγχο και την επιβεβαίωσή σου στο έργο ${project.name}.`,
          type: 'approval',
          link: requestLink(projectId, requestId, request.requester.userType),
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: 'Υπάρχει ήδη μυστικό με αυτόν τον τίτλο και περιβάλλον στο προσωπικό Vault του αποδέκτη.' };
    }
    if (error instanceof Error && error.message === 'REQUEST_STATE_CHANGED') {
      return { ok: false, error: 'Η κατάσταση του αιτήματος άλλαξε. Ανανέωσε και δοκίμασε ξανά.' };
    }
    throw error;
  }

  revalidateVaultRequest(projectId);
  return { ok: true, requestId, taskId: request.taskId, secretId };
}

export async function rejectVaultRequest(
  projectId: string,
  requestId: string,
  message: string,
): Promise<ActionResult> {
  const { user, project, request } = await requireRequest(projectId, requestId);
  if (!canReviewVaultRequest(user.id, request)) {
    return { ok: false, error: 'Μόνο ο αιτών μπορεί να ζητήσει διόρθωση μετά την υποβολή.' };
  }
  const parsed = messageSchema.safeParse(message);
  if (!parsed.success) return { ok: false, error: 'Γράψε μια σύντομη απάντηση με το τι πρέπει να διορθωθεί.' };

  const now = new Date();
  const timerFields = computeInProgressTimerUpdate(
    request.task.status,
    'in_progress',
    request.task.inProgressStartedAt,
    request.task.inProgressAccumulatedMs,
    now,
  );
  try {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.vaultRequest.updateMany({
      where: { id: requestId, status: 'awaiting_requester_confirmation', requesterConfirmedAt: null },
      data: { status: 'changes_requested', providerConfirmedAt: null, requesterConfirmedAt: null },
    });
    if (changed.count !== 1) throw new Error('REQUEST_STATE_CHANGED');
    await tx.vaultRequestMessage.create({
      data: { requestId, authorId: user.id, body: parsed.data },
    });
    await tx.task.update({
      where: { id: request.taskId },
      data: { status: 'in_progress', completedAt: null, ...timerFields },
    });
    await tx.activity.create({
      data: {
        workspaceId: project.workspaceId,
        projectId,
        taskId: request.taskId,
        actorId: user.id,
        action: 'moved',
        targetType: 'task',
        metadata: { source: 'vault_request', requestId, from: 'review', to: 'in_progress' },
      },
    });
    await tx.notification.create({
      data: {
        userId: request.providerId,
        title: 'Ζητήθηκε διόρθωση στο Vault',
        message: `Υπάρχει νέα απάντηση για το «${request.label}» στο έργο ${project.name}.`,
        type: 'approval',
        link: requestLink(projectId, requestId, request.provider.userType),
      },
    });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'REQUEST_STATE_CHANGED') {
      return { ok: false, error: 'Η κατάσταση του αιτήματος άλλαξε. Ανανέωσε και δοκίμασε ξανά.' };
    }
    throw error;
  }

  revalidateVaultRequest(projectId);
  return { ok: true, requestId, taskId: request.taskId };
}

export async function confirmVaultRequest(
  projectId: string,
  requestId: string,
): Promise<ActionResult> {
  const { user, project, request } = await requireRequest(projectId, requestId);
  if (!canConfirmVaultRequest(user.id, request)) {
    return { ok: false, error: 'Το αίτημα δεν αναμένει πλέον την επιβεβαίωσή σου.' };
  }

  const now = new Date();
  const timerFields = computeInProgressTimerUpdate(
    request.task.status,
    'done',
    request.task.inProgressStartedAt,
    request.task.inProgressAccumulatedMs,
    now,
  );
  try {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.vaultRequest.updateMany({
        where: {
          id: requestId,
          status: 'awaiting_requester_confirmation',
          providerConfirmedAt: { not: null },
          requesterConfirmedAt: null,
          secretId: { not: null },
        },
        data: { status: 'confirmed', requesterConfirmedAt: now },
      });
      if (changed.count !== 1) throw new Error('REQUEST_STATE_CHANGED');
      await tx.task.update({
        where: { id: request.taskId },
        data: { status: 'done', completedAt: now, ...timerFields },
      });
      await tx.activity.create({
        data: {
          workspaceId: project.workspaceId,
          projectId,
          taskId: request.taskId,
          actorId: user.id,
          action: 'completed',
          targetType: 'task',
          metadata: { source: 'vault_request', requestId, from: request.task.status, to: 'done' },
        },
      });
      await tx.notification.create({
        data: {
          userId: request.providerId,
          title: 'Επιβεβαιώθηκε το μυστικό Vault',
          message: `Ο/Η ${user.name ?? user.email} επιβεβαίωσε το «${request.label}». Η εργασία ολοκληρώθηκε.`,
          type: 'approval',
          link: requestLink(projectId, requestId, request.provider.userType),
        },
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'REQUEST_STATE_CHANGED') {
      return { ok: false, error: 'Η κατάσταση του αιτήματος άλλαξε. Ανανέωσε και δοκίμασε ξανά.' };
    }
    throw error;
  }

  revalidateVaultRequest(projectId);
  return { ok: true, requestId, taskId: request.taskId, secretId: request.secretId ?? undefined };
}
