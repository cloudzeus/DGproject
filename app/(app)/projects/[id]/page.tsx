import { notFound } from 'next/navigation';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { ProjectDetail } from './project-detail';
import { MembersManager } from './members-manager';
import { ApproverSelector } from './approver-selector';
import { ProjectActionsBar } from './project-actions-bar';
import { ProjectCompaniesManager } from './project-companies-manager';
import type { ProjectFileItem } from './project-files';
import type { ProjectEmail } from './project-emails-tab';
import type { HistoryEntry } from './project-history-tab';
import type { VaultEligibleUser } from './project-vault-tab';
import type { VaultAuditEntry, VaultSecretMetadata } from '@/lib/vault-types';
import type { VaultRequestView } from '@/lib/vault-request-types';
import type { EmailTrackingInfo } from '@/components/email/email-tracking-badge';
import { refreshProjectEmailTracking } from '@/lib/email-tracking';

function trackingInfo(email: {
  status: string;
  mailgunMessageId: string | null;
  deliveredAt: Date | null;
  openedAt: Date | null;
  openCount: number;
  deliveryError: string | null;
}): EmailTrackingInfo | null {
  if (!email.mailgunMessageId && !email.deliveryError) return null;
  return {
    status: email.status === 'failed'
      ? 'failed'
      : email.openedAt ? 'opened' : email.deliveredAt ? 'delivered' : 'sent',
    deliveredAt: email.deliveredAt,
    openedAt: email.openedAt,
    openCount: email.openCount,
    error: email.deliveryError,
  };
}

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [session, project, allUsers, taskAttachments, questionAttachments, meetings, regressionCount] = await Promise.all([
    auth(),
    prisma.project.findUnique({
      where: { id },
      include: {
        owner: true,
        primaryCompany: { select: { id: true, NAME: true, AFM: true } },
        companies: {
          select: { id: true, role: true, company: { select: { id: true, NAME: true, AFM: true } } },
          orderBy: { role: 'asc' },
        },
        members: { include: { user: true } },
        approver: { select: { id: true, name: true, email: true, image: true } },
        // Customer contact (User with userType=customer) — its email is the
        // default recipient for the "Νέο email" mailto launcher.
        // customerUserId can be null for internal projects.
        tasks: {
          where: { mergedIntoId: null },
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          include: {
            creator: { select: { id: true, name: true, email: true, image: true } },
            requesters: { include: { user: { select: { id: true, name: true, email: true, image: true } } } },
            watchers: { include: { user: { select: { id: true, name: true, email: true, image: true } } } },
            vaultRequest: { select: { status: true } },
            assignees: { include: { user: true } },
            activities: {
              where: { action: 'completed' },
              orderBy: { createdAt: 'asc' },
              select: {
                action: true,
                taskId: true,
                actorId: true,
                createdAt: true,
                actor: { select: { id: true, name: true, email: true, image: true } },
              },
            },
            attachments: {
              select: { id: true, name: true, title: true, size: true, mimeType: true, url: true, createdAt: true },
              orderBy: { createdAt: 'desc' },
            },
            dependencies: {
              select: { dependsOnId: true },
            },
            comments: {
              orderBy: { createdAt: 'asc' },
              include: {
                author: { select: { id: true, name: true, email: true, image: true, userType: true } },
              },
            },
            questions: {
              orderBy: { createdAt: 'desc' },
              include: {
                askedBy: { select: { id: true, name: true, email: true, image: true } },
                askedTo: { select: { id: true, name: true, email: true, image: true } },
                attachments: {
                  orderBy: { createdAt: 'asc' },
                  select: {
                    id: true,
                    kind: true,
                    uploadedById: true,
                    name: true,
                    title: true,
                    size: true,
                    mimeType: true,
                    url: true,
                  },
                },
              },
            },
          },
        },
        attachments: {
          where: { taskId: null },
          orderBy: { createdAt: 'desc' },
          include: {
            uploadedBy: { select: { name: true, email: true, userType: true } },
          },
        },
      },
    }),
    prisma.user.findMany({
      select: { id: true, name: true, email: true, image: true, role: true },
      orderBy: { name: 'asc' },
    }),
    prisma.attachment.findMany({
      where: { task: { projectId: id }, taskId: { not: null } },
      include: {
        uploadedBy: { select: { name: true, email: true, userType: true } },
        task: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.taskQuestionAttachment.findMany({
      where: { question: { task: { projectId: id } } },
      include: {
        uploadedBy: { select: { name: true, email: true, userType: true } },
        question: {
          select: {
            id: true,
            question: true,
            answer: true,
            answeredAt: true,
            askedBy: { select: { name: true, email: true } },
            askedTo: { select: { name: true, email: true } },
            task: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.meetingNote.findMany({
      where: { projectId: id },
      orderBy: { startedAt: 'desc' },
      select: {
        id: true,
        subject: true,
        startedAt: true,
        endedAt: true,
        durationSec: true,
        summary: true,
        decisions: true,
        actionItems: true,
        risks: true,
        openQuestions: true,
        status: true,
        autoTasksCreated: true,
        autoTasksNeedReview: true,
        llmProvider: true,
        llmModel: true,
        llmDurationMs: true,
        teamsJoinUrl: true,
        teamsEventId: true,
        transcriptVtt: true,
        processedAt: true,
        createdAt: true,
        organizer: { select: { id: true, name: true, email: true, image: true } },
        attendees: {
          orderBy: { email: 'asc' },
          select: { id: true, email: true, name: true, response: true, respondedAt: true },
        },
        momDeliveries: {
          select: { id: true, status: true, recipientEmail: true, openedAt: true, deliveredAt: true },
        },
      },
    }),
    // Regressions: tasks that moved from review back to in_progress. Signal of
    // rework / quality issues — surfaced in the project Reports tab.
    // MySQL JSON paths use the `$.field` string format (Postgres would use ['field']).
    prisma.activity.count({
      where: {
        projectId: id,
        action: 'moved',
        AND: [
          { metadata: { path: '$.from', equals: 'review' } },
          { metadata: { path: '$.to', equals: 'in_progress' } },
        ],
      },
    }),
  ]);

  if (!project) notFound();

  // Look up the customer contact's email separately — Project.customerUserId
  // is just a foreign-key column with no Prisma relation, so we can't
  // include it. Skipped when the project has no linked customer.
  const customerEmail = project.customerUserId
    ? (await prisma.user.findUnique({
        where: { id: project.customerUserId },
        select: { email: true },
      }))?.email ?? null
    : null;

  const role = session?.user?.role;
  const sessionUserId = session?.user?.id ?? '';
  const isPrivileged = role === 'admin' || role === 'manager';
  const isCustomer = session?.user?.userType === 'customer';

  if (!isCustomer) {
    try {
      await refreshProjectEmailTracking(id);
    } catch (error) {
      console.warn('[email tracking] project refresh failed:', error);
    }
  }

  // Όλη η ομάδα, για την ανάθεση βημάτων της πρότασης: ο ανάδοχος δεν
  // περιορίζεται στα μέλη του έργου — στη μετατροπή, όποιος λείπει προστίθεται.
  const proposalTeam = isPrivileged
    ? await prisma.user.findMany({
        where: { userType: 'employee' },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
      })
    : [];
  // Το User.name είναι nullable στο σχήμα· το UI πέφτει στο email όταν λείπει.
  const proposalTeamOptions = proposalTeam.map((u) => ({
    id: u.id,
    name: u.name ?? '',
    email: u.email,
  }));

  // Η τελευταία ανάλυση πρότασης — μόνο για admin/manager, όπως η κοστολόγηση:
  // η πρόταση και τα αποσπάσματά της περιέχουν τιμές. Μόνο η τελευταία, γιατί
  // αυτή είναι το τρέχον πλάνο· οι παλιότερες μένουν στη βάση για ιστορικό.
  const proposalAnalysisRaw = isPrivileged
    ? await prisma.proposalAnalysis.findFirst({
        where: { projectId: id },
        orderBy: { createdAt: 'desc' },
        include: { items: { orderBy: [{ kind: 'asc' }, { order: 'asc' }, { createdAt: 'asc' }] } },
      })
    : null;
  const proposalAnalysis = proposalAnalysisRaw
    ? {
        id: proposalAnalysisRaw.id,
        fileName: proposalAnalysisRaw.fileName,
        status: proposalAnalysisRaw.status,
        aiError: proposalAnalysisRaw.aiError,
        summary: proposalAnalysisRaw.summary,
        charCount: proposalAnalysisRaw.charCount,
        chunkCount: proposalAnalysisRaw.chunkCount,
        ocrPageCount: proposalAnalysisRaw.ocrPageCount,
        ocrTruncated: proposalAnalysisRaw.ocrTruncated,
        ocrWarning: proposalAnalysisRaw.ocrWarning,
        createdAt: proposalAnalysisRaw.createdAt.toISOString(),
        items: proposalAnalysisRaw.items.map((i) => ({
          id: i.id,
          kind: i.kind,
          title: i.title,
          description: i.description,
          suggestedDueDate: i.suggestedDueDate ? i.suggestedDueDate.toISOString().slice(0, 10) : null,
          suggestedOffsetDays: i.suggestedOffsetDays,
          estimatedHours: i.estimatedHours,
          priority: i.priority,
          visibility: i.visibility,
          requirementCategory: i.requirementCategory,
          sourceQuote: i.sourceQuote,
          confidence: i.confidence,
          manual: i.manual,
          assigneeId: i.assigneeId,
          clarification: i.clarification,
          regeneratedFromId: i.regeneratedFromId,
          status: i.status,
        })),
      }
    : null;

  // Costing data fetched only for admin/manager — viewers/members never see
  // the tab and never get the catalog payload (which can be large).
  const costLinesRaw = isPrivileged
    ? await prisma.projectCostLine.findMany({
        where: { projectId: id },
        orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
        include: {
          item: { select: { code: true, name: true, unitName: true } },
          createdBy: { select: { name: true, email: true } },
        },
      })
    : [];
  const catalogItems = isPrivileged
    ? await prisma.softoneItem.findMany({
        where: { isActive: true },
        orderBy: [{ kind: 'asc' }, { name: 'asc' }],
        select: {
          mtrl: true,
          code: true,
          name: true,
          unitPrice: true,
          vatRate: true,
          unitName: true,
          groupName: true,
          kind: true,
        },
      })
    : [];

  // Members + viewers (clients) may only access projects where they are the owner or an
  // explicit member. Show 404 (not 403) so we don't leak existence of foreign projects.
  if (!isPrivileged) {
    const isOwner = project.ownerId === sessionUserId;
    const isMember = project.members.some((m) => m.userId === sessionUserId);
    if (!isOwner && !isMember) notFound();
  }

  const canEdit =
    role === 'admin' || role === 'manager' || sessionUserId === project.ownerId;

  // Contract text is deliberately never selected for the client payload.
  const contractRaw = !isCustomer && canEdit
    ? await prisma.projectContract.findUnique({
        where: { projectId: id },
        select: {
          fileName: true, charCount: true, createdAt: true,
          uploadedBy: { select: { name: true, email: true } },
          checks: { orderBy: { createdAt: 'desc' }, select: { taskId: true, coverage: true, confidence: true, evidence: true, explanation: true, createdAt: true } },
        },
      })
    : null;
  const contract = contractRaw ? {
    fileName: contractRaw.fileName,
    charCount: contractRaw.charCount,
    uploadedByName: contractRaw.uploadedBy.name ?? contractRaw.uploadedBy.email,
    createdAt: contractRaw.createdAt.toISOString(),
  } : null;
  const contractChecks = new Map((contractRaw?.checks ?? []).map((check) => [check.taskId, {
    coverage: check.coverage, confidence: check.confidence, evidence: check.evidence,
    explanation: check.explanation, createdAt: check.createdAt.toISOString(),
  }]));

  // Personal vault: list only secrets created by the current user or explicitly
  // shared with them. Neither admins nor project owners can bypass this boundary.
  const vaultSecretVisibility = {
    OR: [
      { createdById: sessionUserId },
      { shares: { some: { userId: sessionUserId } } },
    ],
  };
  const [vaultSecretsRaw, vaultAuditRaw, vaultRequestsRaw] = await Promise.all([
    prisma.vaultSecret.findMany({
      where: { projectId: id, ...vaultSecretVisibility },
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
        shares: { select: { userId: true } },
      },
    }),
    prisma.vaultAuditLog.findMany({
      where: {
        projectId: id,
        OR: [
          { secret: { is: vaultSecretVisibility } },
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
    prisma.vaultRequest.findMany({
      where: {
        projectId: id,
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
  const vaultRequests: VaultRequestView[] = vaultRequestsRaw.map((request) => ({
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
  const vaultEligibleUsersMap = new Map<string, VaultEligibleUser>();
  if (!project.owner.isAIAgent && project.owner.id !== sessionUserId) {
    vaultEligibleUsersMap.set(project.owner.id, {
      id: project.owner.id,
      name: project.owner.name ?? project.owner.email,
      email: project.owner.email,
    });
  }
  for (const member of project.members) {
    if (member.user.isAIAgent || member.user.id === sessionUserId || vaultEligibleUsersMap.has(member.user.id)) continue;
    vaultEligibleUsersMap.set(member.user.id, {
      id: member.user.id,
      name: member.user.name ?? member.user.email,
      email: member.user.email,
    });
  }
  const vaultEligibleUsers = [...vaultEligibleUsersMap.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'el'),
  );

  const projectMemberOptionsMap = new Map<string, { id: string; name: string; email: string }>();
  for (const member of project.members) {
    projectMemberOptionsMap.set(member.user.id, {
      id: member.user.id,
      name: member.user.name ?? member.user.email,
      email: member.user.email,
    });
  }
  projectMemberOptionsMap.set(project.owner.id, {
    id: project.owner.id,
    name: project.owner.name ?? project.owner.email,
    email: project.owner.email,
  });
  const projectMemberOptions = [...projectMemberOptionsMap.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'el'),
  );

  // Project participants for Q&A: members + owner (deduped)
  const questionMembersMap = new Map<string, { id: string; name: string; email: string; avatarUrl?: string }>();
  for (const m of project.members) {
    questionMembersMap.set(m.user.id, {
      id: m.user.id,
      name: m.user.name ?? m.user.email,
      email: m.user.email,
      avatarUrl: m.user.image ?? undefined,
    });
  }
  if (project.owner) {
    questionMembersMap.set(project.owner.id, {
      id: project.owner.id,
      name: project.owner.name ?? project.owner.email,
      email: project.owner.email,
      avatarUrl: project.owner.image ?? undefined,
    });
  }
  const questionMembers = Array.from(questionMembersMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'el'),
  );

  const currentUserId = sessionUserId;

  const normalized = {
    id: project.id,
    name: project.name,
    description: project.description,
    color: project.color,
    status: project.status,
    dueDate: project.dueDate,
    projectCode: project.projectCode,
    customerEmail,
    hasCustomer: project.primaryCompanyId !== null,
    members: project.members.map((m) => ({
      name: m.user.name ?? m.user.email,
      avatarUrl: m.user.image ?? undefined,
    })),
    tasks: project.tasks.map((t) => {
      // For customer users, redact tasks they're not assigned to: only title and
      // status are visible — no description, dates, assignees, attachments, or
      // questions. Assigned tasks pass through with full detail so they can act
      // on their own work and answer questions.
      const isInvolved = isCustomer && (
        t.assignees.some((a) => a.user.id === sessionUserId) ||
        t.requesters.some((r) => r.user.id === sessionUserId) ||
        t.watchers.some((w) => w.user.id === sessionUserId)
      );
      if (isCustomer && !isInvolved) {
        return {
          id: t.id,
          title: t.title,
          description: null,
          status: t.status,
          priority: t.priority,
          startDate: null,
          dueDate: null,
          estimatedHours: null,
          billableHours: null,
          vaultRequestStatus: t.vaultRequest?.status ?? null,
          createdAt: null,
          completedAt: null,
          addToCalendar: false,
          addToTeams: false,
          inProgressStartedAt: null,
          inProgressAccumulatedMs: 0,
          dependencyIds: [] as string[],
          requester: null,
          requesters: [] as never[],
          watchers: [] as never[],
          completionActivities: [] as never[],
          assignees: [] as { id: string; name: string; avatarUrl?: string }[],
          attachments: [] as never[],
          questions: [] as never[],
          comments: [] as never[],
          visibility: 'shared' as const,
          _redacted: true as const,
        };
      }
      return {
      id: t.id,
      title: t.title,
      visibility: t.visibility,
      description: t.description,
      status: t.status,
      priority: t.priority,
      startDate: t.startDate,
      dueDate: t.dueDate,
      estimatedHours: t.estimatedHours,
      billableHours: isCustomer ? null : t.billableHours,
      vaultRequestStatus: t.vaultRequest?.status ?? null,
      createdAt: isCustomer ? null : t.createdAt,
      completedAt: t.completedAt,
      addToCalendar: t.addToCalendar,
      addToTeams: t.addToTeams,
      inProgressStartedAt: t.inProgressStartedAt,
      // BigInt is non-serializable across the RSC boundary — convert to a
      // plain number. Safe up to ~285k years of accumulated time.
      inProgressAccumulatedMs: Number(t.inProgressAccumulatedMs),
      dependencyIds: t.dependencies.map((d) => d.dependsOnId),
      requester: {
        id: (t.requesters[0]?.user ?? t.creator).id,
        name: (t.requesters[0]?.user ?? t.creator).name ?? (t.requesters[0]?.user ?? t.creator).email,
        email: (t.requesters[0]?.user ?? t.creator).email,
      },
      requesters: (t.requesters.length > 0 ? t.requesters.map((r) => r.user) : [t.creator]).map((user) => ({
        id: user.id,
        name: user.name ?? user.email,
        email: user.email,
      })),
      watchers: t.watchers.map((watcher) => ({
        id: watcher.user.id,
        name: watcher.user.name ?? watcher.user.email,
        email: watcher.user.email,
      })),
      completionActivities: t.activities.map((activity) => ({
        action: activity.action,
        taskId: activity.taskId,
        actorId: activity.actorId,
        createdAt: activity.createdAt,
        actor: {
          id: activity.actor.id,
          name: activity.actor.name ?? activity.actor.email,
          email: activity.actor.email,
          avatarUrl: activity.actor.image ?? undefined,
        },
      })),
      assignees: t.assignees.map((a) => ({
        id: a.user.id,
        name: a.user.name ?? a.user.email,
        avatarUrl: a.user.image ?? undefined,
      })),
      attachments: t.attachments.map((a) => ({
        id: a.id,
        name: a.name,
        title: a.title,
        size: a.size,
        mimeType: a.mimeType,
        url: a.url,
        createdAt: a.createdAt,
      })),
      questions: t.questions.map((q) => ({
        id: q.id,
        parentId: q.parentId,
        question: q.question,
        answer: q.answer,
        answeredAt: q.answeredAt,
        createdAt: q.createdAt,
        askedBy: {
          id: q.askedBy.id,
          name: q.askedBy.name ?? q.askedBy.email,
          email: q.askedBy.email,
          avatarUrl: q.askedBy.image ?? undefined,
        },
        askedTo: {
          id: q.askedTo.id,
          name: q.askedTo.name ?? q.askedTo.email,
          email: q.askedTo.email,
          avatarUrl: q.askedTo.image ?? undefined,
        },
        attachments: q.attachments.map((a) => ({
          id: a.id,
          kind: a.kind,
          uploadedById: a.uploadedById,
          name: a.name,
          title: a.title,
          size: a.size,
          mimeType: a.mimeType,
          url: a.url,
        })),
      })),
      comments: t.comments.map((c) => ({
        id: c.id,
        content: c.content,
        visibility: c.visibility,
        createdAt: c.createdAt.toISOString(),
        author: {
          id: c.author.id,
          name: c.author.name ?? c.author.email,
          email: c.author.email,
          avatarUrl: c.author.image ?? undefined,
        },
        authorIsCustomer: c.author.userType === 'customer',
      })),
      };
    }),
  };

  const projectAttachments = project.attachments.map((a) => ({
    id: a.id,
    name: a.name,
    title: a.title,
    size: a.size,
    mimeType: a.mimeType,
    url: a.url,
    uploadedByName: a.uploadedBy.name ?? a.uploadedBy.email,
    visibility: a.visibility,
    fromCustomer: a.uploadedBy.userType === 'customer',
  }));

  // Aggregate every file attached to the project — at the project level, on a task,
  // or as part of a question/answer thread — into a single browse list.
  const aggregatedFiles: ProjectFileItem[] = [
    ...project.attachments.map((a) => ({
      id: `proj-${a.id}`,
      kind: 'project' as const,
      name: a.name,
      title: a.title,
      size: a.size,
      mimeType: a.mimeType,
      url: a.url,
      createdAt: a.createdAt,
      uploadedByName: a.uploadedBy.name ?? a.uploadedBy.email,
      context: null,
    })),
    ...taskAttachments.map((a) => ({
      id: `task-${a.id}`,
      kind: 'task' as const,
      name: a.name,
      title: a.title,
      size: a.size,
      mimeType: a.mimeType,
      url: a.url,
      createdAt: a.createdAt,
      uploadedByName: a.uploadedBy.name ?? a.uploadedBy.email,
      context: a.task
        ? {
            taskId: a.task.id,
            taskTitle: a.task.title,
          }
        : null,
    })),
    ...questionAttachments.map((a) => ({
      id: `q-${a.id}`,
      kind: 'question' as const,
      questionKind: a.kind, // 'question' | 'answer'
      name: a.name,
      title: a.title,
      size: a.size,
      mimeType: a.mimeType,
      url: a.url,
      createdAt: a.createdAt,
      uploadedByName: a.uploadedBy.name ?? a.uploadedBy.email,
      context: {
        taskId: a.question.task.id,
        taskTitle: a.question.task.title,
        questionPreview: a.question.question,
        answerPreview: a.question.answer,
        askedByName: a.question.askedBy.name ?? a.question.askedBy.email,
        askedToName: a.question.askedTo.name ?? a.question.askedTo.email,
        answeredAt: a.question.answeredAt,
      },
    })),
  ].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());

  const memberUsers = project.members.map((m) => ({
    id: m.user.id,
    name: m.user.name ?? '',
    email: m.user.email,
    image: m.user.image,
    role: m.user.role,
    // Ιδιότητα στη σχέση μέλους–έργου· τηλέφωνα από τον χρήστη.
    title: m.title,
    responsibilities: m.responsibilities,
    visibleToCustomer: m.visibleToCustomer,
    phone: m.user.phone,
    mobile: m.user.mobile,
  }));

  const userOptions = allUsers.map((u) => ({ id: u.id, name: u.name ?? '', email: u.email }));

  // Normalize meetings for the new "Συναντήσεις" tab. We keep the raw Json
  // arrays (decisions/actionItems/risks/openQuestions) as the inner type since
  // they were stored by the LLM pipeline and the tab only counts/displays them.
  // Customers do not see the meetings tab at all (we have no attendee model to
  // tell which meetings they actually joined), so skip serializing the payload.
  const meetingsForClient = isCustomer ? [] : meetings.map((m) => ({
    id: m.id,
    subject: m.subject,
    startedAt: m.startedAt,
    endedAt: m.endedAt,
    durationSec: m.durationSec,
    summary: m.summary,
    decisions: m.decisions as unknown[] | null,
    actionItems: m.actionItems as unknown[] | null,
    risks: m.risks as unknown[] | null,
    openQuestions: m.openQuestions as unknown[] | null,
    status: m.status,
    autoTasksCreated: m.autoTasksCreated,
    autoTasksNeedReview: m.autoTasksNeedReview,
    llmProvider: m.llmProvider,
    llmModel: m.llmModel,
    llmDurationMs: m.llmDurationMs,
    teamsJoinUrl: m.teamsJoinUrl,
    teamsEventId: m.teamsEventId,
    attendees: m.attendees.map((a) => ({
      id: a.id,
      email: a.email,
      name: a.name,
      response: a.response,
      respondedAt: a.respondedAt,
    })),
    hasTranscript: !!m.transcriptVtt && m.transcriptVtt.length > 0,
    processedAt: m.processedAt,
    createdAt: m.createdAt,
    organizer: {
      id: m.organizer.id,
      name: m.organizer.name ?? m.organizer.email,
      email: m.organizer.email,
      avatarUrl: m.organizer.image ?? undefined,
    },
    momDeliveries: m.momDeliveries.map((d) => ({
      id: d.id,
      status: d.status,
      recipientEmail: d.recipientEmail,
      openedAt: d.openedAt,
      deliveredAt: d.deliveredAt,
    })),
  }));

  const costLines = costLinesRaw.map((l) => ({
    id: l.id,
    softoneItemMtrl: l.softoneItemMtrl,
    kind: l.kind,
    quantity: l.quantity,
    unitPriceSnapshot: l.unitPriceSnapshot,
    vatRateSnapshot: l.vatRateSnapshot,
    notes: l.notes,
    itemCode: l.item.code,
    itemName: l.item.name,
    itemUnitName: l.item.unitName,
    createdByName: l.createdBy.name ?? l.createdBy.email,
    createdAt: l.createdAt,
  }));

  // ─── Email tab + Communication history ─────────────────────────────────
  // Customers don't see either tab, so we skip the work for them.
  const [emailRows, activityRows, taskQuestionRows, meetingRowsForHistory, memberRowsForHistory, costLinesForHistory] = isCustomer
    ? [[], [], [], [], [], []]
    : await Promise.all([
        prisma.emailMessage.findMany({
          where: { projectId: id },
          orderBy: [{ receivedAt: 'desc' }, { sentAt: 'desc' }],
          include: { task: { select: { id: true, title: true } } },
          take: 200,
        }),
        prisma.activity.findMany({
          where: { projectId: id },
          orderBy: { createdAt: 'desc' },
          include: {
            actor: { select: { id: true, name: true, email: true, image: true } },
            task: { select: { id: true, title: true } },
          },
          take: 200,
        }),
        prisma.taskQuestion.findMany({
          where: { task: { projectId: id } },
          orderBy: { createdAt: 'desc' },
          include: {
            askedBy: { select: { id: true, name: true, email: true, image: true } },
            askedTo: { select: { id: true, name: true, email: true, image: true } },
            task: { select: { id: true, title: true } },
          },
          take: 100,
        }),
        prisma.meetingNote.findMany({
          where: { projectId: id },
          orderBy: { startedAt: 'desc' },
          select: {
            id: true,
            subject: true,
            startedAt: true,
            durationSec: true,
            summary: true,
            organizer: { select: { id: true, name: true, email: true, image: true } },
          },
          take: 100,
        }),
        prisma.projectMember.findMany({
          where: { projectId: id },
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, name: true, email: true, image: true } } },
        }),
        prisma.projectCostLine.findMany({
          where: { projectId: id },
          orderBy: { createdAt: 'desc' },
          include: {
            createdBy: { select: { id: true, name: true, email: true, image: true } },
            item: { select: { name: true } },
          },
          take: 100,
        }),
      ]);

  const emails: ProjectEmail[] = emailRows.map((e) => ({
    id: e.id,
    direction: e.direction,
    status: e.status,
    subject: e.subject,
    fromAddress: e.fromAddress,
    toAddresses: e.toAddresses,
    bodyPreview: e.bodyPreview,
    receivedAt: e.receivedAt,
    sentAt: e.sentAt,
    conversationId: e.conversationId,
    llmAction: e.llmAction,
    taskId: e.taskId,
    taskTitle: e.task?.title ?? null,
    tracking: trackingInfo(e),
  }));

  const latestTaskTracking = new Map<string, EmailTrackingInfo>();
  const latestQuestionTracking = new Map<
    string,
    { question: EmailTrackingInfo | null; answer: EmailTrackingInfo | null }
  >();

  for (const email of emailRows) {
    const tracking = trackingInfo(email);
    if (!tracking) continue;

    if (email.taskId && !latestTaskTracking.has(email.taskId)) {
      latestTaskTracking.set(email.taskId, tracking);
    }

    if (
      email.questionId &&
      (email.appliedNote === 'question' || email.appliedNote === 'answer')
    ) {
      const current = latestQuestionTracking.get(email.questionId)
        ?? { question: null, answer: null };
      if (!current[email.appliedNote]) current[email.appliedNote] = tracking;
      latestQuestionTracking.set(email.questionId, current);
    }
  }

  const normalizedWithTracking = {
    ...normalized,
    tasks: normalized.tasks.map((task) => ({
      ...task,
      emailTracking: latestTaskTracking.get(task.id) ?? null,
      questions: task.questions.map((question) => {
        const tracking = latestQuestionTracking.get(question.id);
        return {
          ...question,
          questionEmail: tracking?.question ?? null,
          answerEmail: tracking?.answer ?? null,
        };
      }),
    })),
  };

  // Unified activity timeline. Builds one HistoryEntry per source row so the
  // tab can render a single sorted/grouped list. Order matters less than the
  // identifying `kind` — the client sorts by `at` per day-group.
  const historyEntries: HistoryEntry[] = [
    ...activityRows
      .filter((a) => a.task) // only task-scoped activity is meaningful in the timeline
      .map<HistoryEntry>((a) => ({
        kind: 'task',
        id: a.id,
        at: a.createdAt,
        actor: { id: a.actor.id, name: a.actor.name ?? a.actor.email, avatarUrl: a.actor.image ?? undefined },
        action: a.action,
        taskTitle: a.task!.title,
        taskId: a.task!.id,
        // metadata can have { from, to, field, comment } etc.; surface as raw text
        detail:
          a.metadata && typeof a.metadata === 'object'
            ? JSON.stringify(a.metadata, null, 2)
            : null,
      })),
    ...emailRows.map<HistoryEntry>((e) => ({
      kind: 'email',
      id: e.id,
      at: (e.receivedAt ?? e.sentAt ?? e.ingestedAt) as Date,
      actor: {
        name: e.direction === 'outbound' ? e.fromAddress : e.fromAddress,
      },
      direction: e.direction,
      subject: e.subject,
      from: e.fromAddress,
      to: e.toAddresses,
      preview: e.bodyPreview,
      llmAction: e.llmAction,
      taskTitle: e.task?.title ?? null,
    })),
    ...taskQuestionRows.map<HistoryEntry>((q) => ({
      kind: 'question',
      id: q.id,
      at: q.createdAt,
      actor: { id: q.askedBy.id, name: q.askedBy.name ?? q.askedBy.email, avatarUrl: q.askedBy.image ?? undefined },
      taskTitle: q.task.title,
      question: q.question,
      askedToName: q.askedTo.name ?? q.askedTo.email,
      answer: q.answer,
      answeredAt: q.answeredAt,
    })),
    ...meetingRowsForHistory.map<HistoryEntry>((m) => ({
      kind: 'meeting',
      id: m.id,
      at: m.startedAt,
      actor: { id: m.organizer.id, name: m.organizer.name ?? m.organizer.email, avatarUrl: m.organizer.image ?? undefined },
      subject: m.subject,
      summary: m.summary,
      durationSec: m.durationSec,
    })),
    ...memberRowsForHistory.map<HistoryEntry>((m) => ({
      kind: 'member',
      id: m.id,
      at: m.createdAt,
      actor: { id: m.user.id, name: m.user.name ?? m.user.email, avatarUrl: m.user.image ?? undefined },
      memberName: m.user.name ?? m.user.email,
      memberRole: m.role,
    })),
    ...costLinesForHistory.map<HistoryEntry>((c) => ({
      kind: 'cost',
      id: c.id,
      at: c.createdAt,
      actor: {
        id: c.createdBy.id,
        name: c.createdBy.name ?? c.createdBy.email,
        avatarUrl: c.createdBy.image ?? undefined,
      },
      itemName: c.item.name,
      quantity: c.quantity,
      amount: c.quantity * c.unitPriceSnapshot,
    })),
  ];

  const catalogProducts = catalogItems
    .filter((i) => i.kind === 'product')
    .map((i) => ({
      mtrl: i.mtrl,
      code: i.code,
      name: i.name,
      unitPrice: i.unitPrice,
      vatRate: i.vatRate,
      unitName: i.unitName,
      groupName: i.groupName,
      kind: i.kind,
    }));
  const catalogServices = catalogItems
    .filter((i) => i.kind === 'service')
    .map((i) => ({
      mtrl: i.mtrl,
      code: i.code,
      name: i.name,
      unitPrice: i.unitPrice,
      vatRate: i.vatRate,
      unitName: i.unitName,
      groupName: i.groupName,
      kind: i.kind,
    }));

  return (
    <>
      <ProjectDetail
        project={normalizedWithTracking}
        projectMembers={projectMemberOptions}
        questionMembers={questionMembers}
        currentUserId={currentUserId}
        isPrivileged={isPrivileged}
        isCustomer={isCustomer}
        canEdit={canEdit}
        projectAttachments={projectAttachments}
        aggregatedFiles={aggregatedFiles}
        meetings={meetingsForClient}
        regressionCount={regressionCount}
        costLines={costLines}
        proposalAnalysis={proposalAnalysis}
        proposalTeam={proposalTeamOptions}
        contract={contract}
        contractTasks={canEdit && !isCustomer ? project.tasks.map((task) => ({
          id: task.id, title: task.title, status: task.status,
          check: contractChecks.get(task.id) ?? null,
        })) : []}
        canUploadContract={!isCustomer && sessionUserId === project.ownerId}
        catalogProducts={catalogProducts}
        catalogServices={catalogServices}
        emails={emails}
        historyEntries={historyEntries}
        vaultSecrets={vaultSecrets}
        vaultAuditEntries={vaultAuditEntries}
        vaultRequests={vaultRequests}
        currentUserEmail={session?.user?.email ?? ''}
        vaultEligibleUsers={vaultEligibleUsers}
      />
      <div className="p-6 lg:p-8 max-w-[1600px] mx-auto space-y-4">
        <div className="flex items-center justify-end">
          <ProjectActionsBar
            project={{
              id: project.id,
              name: project.name,
              description: project.description,
              technologyStack: project.technologyStack,
              color: project.color,
              status: project.status,
              dueDate: project.dueDate,
              ownerId: project.ownerId,
              memberIds: project.members.map((m) => m.userId),
              primaryCompany: project.primaryCompany,
              isInternal: project.isInternal,
            }}
            users={userOptions}
            canEdit={canEdit}
            sessionEmail={session?.user?.email ?? ''}
          />
        </div>
        <ApproverSelector
          projectId={project.id}
          canEdit={canEdit}
          approver={
            project.approver
              ? {
                  id: project.approver.id,
                  name: project.approver.name ?? '',
                  email: project.approver.email,
                  image: project.approver.image,
                }
              : null
          }
          allUsers={allUsers.map((u) => ({ id: u.id, name: u.name ?? '', email: u.email, image: u.image ?? null }))}
        />
        <MembersManager
          projectId={project.id}
          canEdit={canEdit}
          projectHasCustomer={project.primaryCompanyId !== null}
          ownerId={project.ownerId}
          members={memberUsers}
          allUsers={allUsers.map((u) => ({
            id: u.id,
            name: u.name ?? '',
            email: u.email,
            image: u.image,
            role: u.role,
          }))}
        />
        {/* Οι συσχετίσεις εταιριών θέλουν admin/manager: το canEdit περιλαμβάνει
            και τον ιδιοκτήτη έργου, που δεν αρκεί για τα actions. */}
        <ProjectCompaniesManager
          projectId={project.id}
          canManage={isPrivileged}
          client={project.primaryCompany}
          associates={project.companies}
        />
      </div>
    </>
  );
}
