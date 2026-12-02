import 'server-only';

import { prisma } from '@/lib/prisma';
import type { VaultRequestView } from '@/lib/vault-request-types';
import type { VaultAuditEntry, VaultSecretMetadata } from '@/lib/vault-types';

export async function listVisibleVault(projectId: string, sessionUserId: string, ownAuditOnly = false) {
  const vaultSecretVisibility = {
    OR: [
      { createdById: sessionUserId },
      { shares: { some: { userId: sessionUserId } } },
    ],
  };
  const [vaultSecretsRaw, vaultAuditRaw] = await Promise.all([
    prisma.vaultSecret.findMany({
      where: { projectId, ...vaultSecretVisibility },
      orderBy: [{ environment: 'asc' }, { label: 'asc' }],
      select: {
        id: true,
        label: true,
        category: true,
        environment: true,
        version: true,
        createdById: true,
        createdAt: true,
        updatedAt: true,
        createdBy: { select: { name: true, email: true } },
        updatedBy: { select: { name: true, email: true } },
        shares: { where: { secret: { createdById: sessionUserId } }, select: { userId: true } },
      },
    }),
    prisma.vaultAuditLog.findMany({
      where: {
        projectId,
        OR: [
          { secret: { is: vaultSecretVisibility }, ...(ownAuditOnly ? { actorId: sessionUserId } : {}) },
          { actorId: sessionUserId, secretId: null },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        action: true,
        createdAt: true,
        secret: { select: { label: true } },
        actor: { select: { name: true, email: true } },
      },
    }),
  ]);
  const vaultSecrets: VaultSecretMetadata[] = vaultSecretsRaw.map((secret) => ({
    id: secret.id,
    label: secret.label,
    category: secret.category,
    environment: secret.environment,
    version: secret.version,
    createdAt: secret.createdAt,
    updatedAt: secret.updatedAt,
    createdByName: secret.createdBy?.name ?? secret.createdBy?.email ?? 'Διαγραμμένος χρήστης',
    updatedByName: secret.updatedBy ? secret.updatedBy.name ?? secret.updatedBy.email : null,
    ownedByMe: secret.createdById === sessionUserId,
    sharedUserIds: secret.createdById === sessionUserId ? secret.shares.map((share) => share.userId) : [],
  }));
  const vaultAuditEntries: VaultAuditEntry[] = vaultAuditRaw.map((entry) => ({
    id: entry.id,
    action: entry.action,
    secretLabel: entry.secret?.label ?? null,
    actorName: entry.actor?.name ?? entry.actor?.email ?? 'Διαγραμμένος χρήστης',
    createdAt: entry.createdAt,
  }));
  return { vaultSecrets, vaultAuditEntries };
}

export async function listVaultShareRecipients(
  projectId: string,
  actorId: string,
  { primaryCompanyId, customerView }: { primaryCompanyId: string | null; customerView: boolean },
) {
  const users = await prisma.user.findMany({
    where: {
      id: { not: actorId },
      isAIAgent: false,
      OR: [
        ...(primaryCompanyId ? [{ userType: 'customer' as const, companyId: primaryCompanyId }] : []),
        {
          userType: { not: 'customer' },
          OR: [
            ...(!customerView ? [{ ownedProjects: { some: { id: projectId } } }] : []),
            { projectMemberships: { some: { projectId, ...(customerView ? { visibleToCustomer: true } : {}) } } },
          ],
        },
      ],
    },
    select: { id: true, name: true, email: true, userType: true },
  });

  return users.map((user) => ({ ...user, name: user.name ?? user.email }))
    .sort((a, b) => a.name.localeCompare(b.name, 'el'));
}

export async function listProjectVaultRequests(projectId: string, sessionUserId: string): Promise<VaultRequestView[]> {
  const vaultRequestsRaw = await prisma.vaultRequest.findMany({
    where: {
      projectId,
      OR: [{ requesterId: sessionUserId }, { providerId: sessionUserId }],
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      label: true,
      category: true,
      environment: true,
      description: true,
      status: true,
      requesterId: true,
      providerId: true,
      taskId: true,
      secretId: true,
      providerConfirmedAt: true,
      requesterConfirmedAt: true,
      createdAt: true,
      updatedAt: true,
      requester: { select: { name: true, email: true } },
      provider: { select: { name: true, email: true } },
      task: { select: { title: true, status: true } },
      messages: {
        orderBy: { createdAt: 'asc' },
        take: 50,
        select: {
          id: true,
          authorId: true,
          body: true,
          createdAt: true,
          author: { select: { name: true, email: true } },
        },
      },
    },
  });
  return vaultRequestsRaw.map((request) => ({
    id: request.id,
    label: request.label,
    category: request.category,
    environment: request.environment,
    description: request.description,
    status: request.status,
    requesterId: request.requesterId,
    requesterName: request.requester.name ?? request.requester.email,
    providerId: request.providerId,
    providerName: request.provider.name ?? request.provider.email,
    taskId: request.taskId,
    taskTitle: request.task.title,
    taskStatus: request.task.status,
    secretId: request.secretId,
    providerConfirmedAt: request.providerConfirmedAt,
    requesterConfirmedAt: request.requesterConfirmedAt,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    messages: request.messages.map((entry) => ({
      id: entry.id,
      authorId: entry.authorId,
      authorName: entry.author.name ?? entry.author.email,
      body: entry.body,
      createdAt: entry.createdAt,
    })),
  }));
}
