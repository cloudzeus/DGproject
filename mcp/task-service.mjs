import {
  McpServiceError,
  assertCanApprove,
  assertCondition,
  buildTaskDescription,
  hasDependencyCycle,
  timerUpdate,
  unfinishedDependencies,
} from "./workflow.mjs";
import {
  decodeFileContent,
  deleteBunnyObject,
  downloadAttachment,
  MAX_ATTACHMENT_BYTES,
  readAttachmentFromPath,
  safeFileName,
  uploadAttachmentToBunny,
} from "./attachments.mjs";

const TASK_INCLUDE = {
  project: {
    include: {
      workspace: { select: { id: true, name: true } },
      owner: { select: { id: true, name: true, email: true } },
      approver: { select: { id: true, name: true, email: true } },
    },
  },
  assignees: { include: { user: { select: { id: true, name: true, email: true, isAIAgent: true, agentKey: true } } } },
  dependencies: { include: { dependsOn: { select: { id: true, title: true, status: true } } } },
  comments: { include: { author: { select: { id: true, name: true, email: true, agentKey: true } } }, orderBy: { createdAt: "asc" } },
  attachments: true,
  resolutions: {
    orderBy: { submittedAt: "desc" },
    include: {
      agent: { select: { id: true, name: true, email: true } },
      reviewedBy: { select: { id: true, name: true, email: true } },
    },
  },
};

export class TaskService {
  constructor(prisma, {
    operatorUserId = process.env.MCP_OPERATOR_USER_ID,
    operatorUserEmail = process.env.MCP_OPERATOR_USER_EMAIL,
    now = () => new Date(),
    onStatusChange = null,
    resolutionEmail = null,
    ticketMail = null,
  } = {}) {
    this.prisma = prisma;
    this.operatorUserId = operatorUserId?.trim() || null;
    this.operatorUserEmail = operatorUserEmail?.trim() || null;
    this.now = now;
    this.onStatusChange = onStatusChange;
    this.resolutionEmail = resolutionEmail;
    this.ticketMail = ticketMail;
  }

  async operator(tx = this.prisma) {
    assertCondition(this.operatorUserEmail || this.operatorUserId, "CONFIGURATION_REQUIRED", "Set MCP_OPERATOR_USER_EMAIL (recommended) or MCP_OPERATOR_USER_ID for user assignments and reviews.");
    const where = this.operatorUserEmail ? { email: this.operatorUserEmail } : { id: this.operatorUserId };
    const user = await tx.user.findUnique({ where });
    assertCondition(user && !user.isAIAgent, "OPERATOR_NOT_FOUND", "The configured MCP operator user does not exist or is an AI agent. Sign in to the PMS with that Microsoft account first.");
    return user;
  }

  async agent(tx, agentKey) {
    const agent = await tx.user.findUnique({ where: { agentKey } });
    assertCondition(agent?.isAIAgent, "AGENT_NOT_FOUND", `AI agent '${agentKey}' is not registered. Call register_agent first.`);
    return agent;
  }

  async registerAgent({ agent_key, display_name }) {
    return this.prisma.user.upsert({
      where: { agentKey: agent_key },
      create: {
        email: `agent-${agent_key}@mcp.local`,
        name: display_name,
        agentKey: agent_key,
        isAIAgent: true,
        userType: "employee",
        role: "member",
      },
      update: { name: display_name, isAIAgent: true, userType: "employee" },
      select: { id: true, name: true, agentKey: true, isAIAgent: true, createdAt: true },
    });
  }

  async listAgents() {
    return this.prisma.user.findMany({
      where: { isAIAgent: true },
      select: { id: true, name: true, agentKey: true, createdAt: true },
      orderBy: { name: "asc" },
    });
  }

  async createProject(input) {
    const operator = await this.operator();
    assertCondition(["admin", "manager"].includes(operator.role), "FORBIDDEN", "Only an admin or manager can create projects.");

    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          let workspaceId = input.workspace_id;
          if (workspaceId) {
            const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } });
            assertCondition(workspace, "WORKSPACE_NOT_FOUND", `Workspace '${workspaceId}' was not found.`);
          } else {
            const existing = await tx.workspace.findFirst({ where: { ownerId: operator.id }, orderBy: { createdAt: "asc" }, select: { id: true } });
            workspaceId = existing?.id ?? (await tx.workspace.create({ data: { name: "Default Workspace", ownerId: operator.id }, select: { id: true } })).id;
          }

          const year = this.now().getFullYear();
          const lastForYear = await tx.project.findFirst({
            where: { projectCode: { startsWith: `PRJ-${year}-` } },
            orderBy: { projectCode: "desc" },
            select: { projectCode: true },
          });
          const lastSequence = lastForYear?.projectCode?.match(/-(\d+)$/)?.[1];
          const nextSequence = String((lastSequence ? Number.parseInt(lastSequence, 10) : 0) + 1).padStart(3, "0");
          const projectCode = `PRJ-${year}-${nextSequence}`;
          const isInternal = input.is_internal ?? false;

          const project = await tx.project.create({
            data: {
              name: input.name,
              description: input.description?.trim() || null,
              color: input.color ?? "#0078D4",
              icon: input.icon ?? input.name.slice(0, 1).toUpperCase(),
              status: input.status ?? "planning",
              startDate: input.start_date ? new Date(input.start_date) : null,
              dueDate: input.due_date ? new Date(input.due_date) : null,
              ownerId: operator.id,
              workspaceId,
              projectCode,
              isInternal,
              primaryCompanyId: isInternal ? null : input.primary_company_id ?? null,
              members: { create: [{ userId: operator.id }] },
            },
            include: {
              workspace: { select: { id: true, name: true } },
              owner: { select: { id: true, name: true, email: true } },
              members: { include: { user: { select: { id: true, name: true, email: true } } } },
            },
          });
          await tx.activity.create({
            data: {
              workspaceId,
              projectId: project.id,
              actorId: operator.id,
              action: "created",
              targetType: "project",
              metadata: { source: "mcp", projectCode },
            },
          });
          return project;
        });
      } catch (error) {
        lastError = error;
        if (error?.code !== "P2002" || attempt === 2) throw error;
      }
    }
    throw lastError;
  }

  async listProjects() {
    return this.prisma.project.findMany({
      include: {
        workspace: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true, email: true } },
        approver: { select: { id: true, name: true, email: true } },
        tasks: { select: { id: true, status: true, activeAIAgentId: true } },
      },
      orderBy: { updatedAt: "desc" },
    });
  }

  async getProjectContext({ project_id }) {
    const project = await this.prisma.project.findUnique({
      where: { id: project_id },
      include: {
        workspace: { select: { id: true, name: true, description: true } },
        owner: { select: { id: true, name: true, email: true } },
        approver: { select: { id: true, name: true, email: true } },
        members: { include: { user: { select: { id: true, name: true, email: true, isAIAgent: true, agentKey: true } } } },
        tasks: {
          select: { id: true, title: true, status: true, priority: true, activeAIAgentId: true, updatedAt: true },
          orderBy: { updatedAt: "desc" },
        },
        attachments: true,
      },
    });
    assertCondition(project, "PROJECT_NOT_FOUND", `Project '${project_id}' was not found.`);
    return project;
  }

  async listTasks({ project_id, status, priority, assigned_to }) {
    let activeAIAgentId;
    if (assigned_to) activeAIAgentId = (await this.agent(this.prisma, assigned_to)).id;
    return this.prisma.task.findMany({
      where: {
        projectId: project_id,
        ...(status ? { status } : {}),
        ...(priority ? { priority } : {}),
        ...(activeAIAgentId ? { activeAIAgentId } : {}),
      },
      include: {
        assignees: { include: { user: { select: { id: true, name: true, email: true, isAIAgent: true, agentKey: true } } } },
        dependencies: { include: { dependsOn: { select: { id: true, title: true, status: true } } } },
        _count: { select: { comments: true, resolutions: true } },
      },
      orderBy: [{ dueDate: "asc" }, { updatedAt: "desc" }],
    });
  }

  async getTask({ task_id }) {
    const task = await this.prisma.task.findUnique({ where: { id: task_id }, include: TASK_INCLUDE });
    assertCondition(task, "TASK_NOT_FOUND", `Task '${task_id}' was not found.`);
    return task;
  }

  async getTaskFeed({ task_id, limit = 100 }) {
    await this.getTask({ task_id });
    const [comments, activities, resolutions] = await Promise.all([
      this.prisma.comment.findMany({ where: { taskId: task_id }, include: { author: { select: { id: true, name: true, email: true } } } }),
      this.prisma.activity.findMany({ where: { taskId: task_id }, include: { actor: { select: { id: true, name: true, email: true } } } }),
      this.prisma.taskResolution.findMany({ where: { taskId: task_id }, include: { agent: { select: { id: true, name: true, email: true } }, reviewedBy: { select: { id: true, name: true, email: true } } } }),
    ]);

    const feed = [
      ...comments.map((item) => ({ kind: "comment", at: item.createdAt, item })),
      ...activities.map((item) => ({ kind: "activity", at: item.createdAt, item })),
      ...resolutions.map((item) => ({ kind: "resolution", at: item.submittedAt, item })),
    ];
    return feed.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  async listFiles({ task_id, project_id }) {
    assertCondition(Boolean(task_id) !== Boolean(project_id), "INVALID_PARENT", "Provide exactly one of task_id or project_id.");
    if (task_id) {
      assertCondition(await this.prisma.task.findUnique({ where: { id: task_id }, select: { id: true } }), "TASK_NOT_FOUND", `Task '${task_id}' was not found.`);
    } else {
      assertCondition(await this.prisma.project.findUnique({ where: { id: project_id }, select: { id: true } }), "PROJECT_NOT_FOUND", `Project '${project_id}' was not found.`);
    }
    return this.prisma.attachment.findMany({
      where: task_id ? { taskId: task_id } : { projectId: project_id },
      include: { uploadedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  async readFile({ attachment_id }) {
    const attachment = await this.prisma.attachment.findUnique({
      where: { id: attachment_id },
      include: { uploadedBy: { select: { id: true, name: true, email: true } } },
    });
    assertCondition(attachment, "ATTACHMENT_NOT_FOUND", `Attachment '${attachment_id}' was not found.`);
    return downloadAttachment(attachment);
  }

  async uploadTaskAttachment(input) {
    const file = await readAttachmentFromPath(input.file_path);
    return this.uploadFile({
      ...input,
      file_name: input.file_name ?? file.fileName,
      mime_type: input.mime_type ?? file.mimeType,
    }, file.buffer);
  }

  async uploadFile(input, fileBuffer = null) {
    assertCondition(Boolean(input.task_id) !== Boolean(input.project_id), "INVALID_PARENT", "Provide exactly one of task_id or project_id.");
    const [operator, agent] = await Promise.all([this.operator(), this.agent(this.prisma, input.agent_key)]);
    const task = input.task_id
      ? await this.prisma.task.findUnique({ where: { id: input.task_id }, include: { project: true } })
      : null;
    const project = task
      ? task.project
      : await this.prisma.project.findUnique({ where: { id: input.project_id } });
    assertCondition(project, "PARENT_NOT_FOUND", "The target project or task was not found.");
    if (task) {
      assertCondition(task.activeAIAgentId === agent.id, "NOT_ASSIGNED", "Only the assigned AI agent can upload files to this task.");
    }

    const buffer = fileBuffer ?? decodeFileContent(input);
    assertCondition(buffer.length > 0, "EMPTY_FILE", "Empty files cannot be uploaded.");
    assertCondition(buffer.length <= MAX_ATTACHMENT_BYTES, "FILE_TOO_LARGE", `Files cannot exceed ${MAX_ATTACHMENT_BYTES} bytes.`);
    const fileName = safeFileName(input.file_name);
    const mimeType = (input.mime_type ?? (input.text_content != null ? "text/plain" : "application/octet-stream")).toLowerCase();
    assertCondition(/^[\w.+-]+\/[\w.+-]+$/.test(mimeType), "INVALID_MIME_TYPE", "A valid MIME type is required.");
    const parentKind = task ? "task" : "project";
    const parentId = task?.id ?? project.id;
    const uploaded = await uploadAttachmentToBunny({ parentKind, parentId, fileName, mimeType, buffer });

    try {
      return await this.prisma.$transaction(async (tx) => {
        const attachment = await tx.attachment.create({
          data: {
            taskId: task?.id ?? null,
            projectId: project.id,
            name: fileName,
            title: input.title?.trim() || null,
            size: buffer.length,
            mimeType,
            url: uploaded.url,
            source: "local",
            visibility: input.visibility ?? "internal",
            uploadedById: operator.id,
          },
          include: { uploadedBy: { select: { id: true, name: true, email: true } } },
        });
        await tx.activity.create({
          data: {
            workspaceId: project.workspaceId,
            projectId: project.id,
            taskId: task?.id ?? null,
            actorId: operator.id,
            action: "updated",
            targetType: task ? "task" : "project",
            metadata: { source: "mcp", event: "file_uploaded", attachmentId: attachment.id, fileName, parentKind },
          },
        });
        return attachment;
      });
    } catch (error) {
      await deleteBunnyObject(uploaded.storagePath).catch(() => false);
      throw error;
    }
  }

  async createTask(input) {
    const operator = await this.operator();
    const project = await this.prisma.project.findUnique({ where: { id: input.project_id }, select: { id: true, workspaceId: true } });
    assertCondition(project, "PROJECT_NOT_FOUND", `Project '${input.project_id}' was not found.`);

    if (input.dependency_task_ids?.length) {
      const dependencies = await this.prisma.task.findMany({ where: { id: { in: input.dependency_task_ids } }, select: { id: true, projectId: true } });
      assertCondition(dependencies.length === new Set(input.dependency_task_ids).size, "INVALID_DEPENDENCY", "One or more dependency tasks do not exist.");
      assertCondition(dependencies.every((item) => item.projectId === input.project_id), "INVALID_DEPENDENCY", "Dependencies must belong to the same project.");
    }

    return this.prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          projectId: input.project_id,
          title: input.title,
          description: buildTaskDescription(input),
          priority: input.priority ?? "medium",
          status: "todo",
          visibility: input.visibility ?? "internal",
          dueDate: input.due_date ? new Date(input.due_date) : null,
          estimatedHours: input.estimated_hours ?? null,
          addToCalendar: false,
          addToTeams: false,
          createdById: operator.id,
          dependencies: input.dependency_task_ids?.length
            ? { create: input.dependency_task_ids.map((dependsOnId) => ({ dependsOn: { connect: { id: dependsOnId } } })) }
            : undefined,
        },
        include: TASK_INCLUDE,
      });
      await this.logActivity(tx, { task, actorId: operator.id, action: "created", metadata: { source: "mcp" } });
      return task;
    });
  }

  async updateTask(input) {
    const hasHours = input.hours !== undefined;
    const add = [...new Set(input.dependencies?.add ?? [])];
    const remove = [...new Set(input.dependencies?.remove ?? [])];
    assertCondition(hasHours || add.length > 0 || remove.length > 0, "NO_CHANGES", "Provide hours or at least one dependency to add or remove.");
    assertCondition(!add.some((id) => remove.includes(id)), "INVALID_DEPENDENCY", "The same dependency cannot be added and removed in one update.");
    assertCondition(!add.includes(input.task_id), "DEPENDENCY_CYCLE", "A task cannot depend on itself.");

    return this.prisma.$transaction(async (tx) => {
      const [operator, agent] = await Promise.all([this.operator(tx), this.agent(tx, input.agent_key)]);
      const task = await this.requireAssignedTask(tx, input.task_id, agent.id);
      const requestedIds = [...new Set([...add, ...remove])];
      if (requestedIds.length > 0) {
        const dependencyTasks = await tx.task.findMany({
          where: { id: { in: requestedIds } },
          select: { id: true, projectId: true },
        });
        assertCondition(dependencyTasks.length === requestedIds.length, "INVALID_DEPENDENCY", "One or more dependency tasks do not exist.");
        assertCondition(dependencyTasks.every((item) => item.projectId === task.projectId), "INVALID_DEPENDENCY", "Dependencies must belong to the same project.");
      }

      const existing = new Set((task.dependencies ?? []).map((dependency) => dependency.dependsOnId));
      const finalDependencyIds = new Set([...existing].filter((id) => !remove.includes(id)));
      for (const id of add) finalDependencyIds.add(id);
      if (add.length > 0) {
        const edges = await tx.taskDependency.findMany({
          where: { task: { projectId: task.projectId } },
          select: { taskId: true, dependsOnId: true },
        });
        assertCondition(
          !hasDependencyCycle(edges, input.task_id, [...finalDependencyIds]),
          "DEPENDENCY_CYCLE",
          "The requested dependencies would create a dependency cycle.",
        );
      }

      if (remove.length > 0) {
        await tx.taskDependency.deleteMany({ where: { taskId: input.task_id, dependsOnId: { in: remove } } });
      }
      for (const dependsOnId of add) {
        await tx.taskDependency.upsert({
          where: { taskId_dependsOnId: { taskId: input.task_id, dependsOnId } },
          create: { taskId: input.task_id, dependsOnId },
          update: {},
        });
      }

      const updated = await tx.task.update({
        where: { id: input.task_id },
        data: hasHours ? { estimatedHours: input.hours } : {},
        include: TASK_INCLUDE,
      });
      await this.logActivity(tx, {
        task,
        actorId: operator.id,
        action: "updated",
        metadata: {
          source: "mcp",
          event: "task_details_updated",
          estimatedHours: hasHours ? input.hours : null,
          addedDependencies: add,
          removedDependencies: remove,
        },
      });
      return updated;
    });
  }

  async assignTasks({ task_ids, agent_key, force = false }) {
    const operator = await this.operator();
    return this.prisma.$transaction(async (tx) => {
      const agent = await this.agent(tx, agent_key);
      const assigned = [];
      for (const taskId of task_ids) {
        const task = await tx.task.findUnique({ where: { id: taskId }, include: { project: true, activeAIAgent: true } });
        assertCondition(task, "TASK_NOT_FOUND", `Task '${taskId}' was not found.`);
        assertCondition(task.status !== "done" && task.status !== "review", "INVALID_STATE", `Task '${task.title}' cannot be assigned while ${task.status}.`);
        assertCondition(
          force || !task.activeAIAgentId || task.activeAIAgentId === agent.id,
          "ASSIGNMENT_CONFLICT",
          `Task '${task.title}' is assigned to '${task.activeAIAgent?.agentKey}'. Use force=true to reassign it.`,
        );

        await tx.taskAssignee.upsert({
          where: { taskId_userId: { taskId, userId: operator.id } },
          create: { taskId, userId: operator.id },
          update: {},
        });
        const updated = await tx.task.update({
          where: { id: taskId },
          data: {
            activeAIAgentId: agent.id,
            aiBlockedReason: null,
            ...(task.status === "backlog" ? { status: "todo" } : {}),
          },
          include: TASK_INCLUDE,
        });
        await this.logActivity(tx, { task, actorId: operator.id, action: "assigned", metadata: { source: "mcp", agentKey: agent_key, previousAgentId: task.activeAIAgentId, force } });
        assigned.push(updated);
      }
      return assigned;
    });
  }

  async startTask({ task_id, agent_key }) {
    const result = await this.prisma.$transaction(async (tx) => {
      const [operator, agent] = await Promise.all([this.operator(tx), this.agent(tx, agent_key)]);
      const task = await this.requireAssignedTask(tx, task_id, agent.id);
      assertCondition(!["review", "done"].includes(task.status), "INVALID_STATE", `A ${task.status} task cannot be started.`);
      const pending = unfinishedDependencies(task);
      assertCondition(pending.length === 0, "DEPENDENCIES_PENDING", "Task dependencies must be done before work starts.", { dependencies: pending });
      const now = this.now();
      const updated = await tx.task.update({
        where: { id: task_id },
        data: {
          status: "in_progress",
          aiBlockedReason: null,
          startDate: task.startDate ?? now,
          ...timerUpdate(task, "in_progress", now),
        },
        include: TASK_INCLUDE,
      });
      await this.logActivity(tx, { task, actorId: operator.id, action: "moved", metadata: { source: "mcp", from: task.status, to: "in_progress", resumed: Boolean(task.aiBlockedReason) } });
      return { task: updated, from: task.status, actorId: operator.id };
    });
    await this.emitStatusChange(result);
    return result.task;
  }

  async releaseTask({ task_id, agent_key }) {
    const result = await this.prisma.$transaction(async (tx) => {
      const [operator, agent] = await Promise.all([this.operator(tx), this.agent(tx, agent_key)]);
      const task = await this.requireAssignedTask(tx, task_id, agent.id);
      assertCondition(!["review", "done"].includes(task.status), "INVALID_STATE", `A ${task.status} task cannot be released.`);
      const now = this.now();
      const updated = await tx.task.update({
        where: { id: task_id },
        data: {
          activeAIAgentId: null,
          aiBlockedReason: null,
          status: "todo",
          ...timerUpdate(task, "todo", now),
        },
        include: TASK_INCLUDE,
      });
      await tx.taskAssignee.deleteMany({ where: { taskId, userId: operator.id } });
      await this.logActivity(tx, { task, actorId: operator.id, action: "updated", metadata: { source: "mcp", event: "assignment_released", from: task.status, to: "todo" } });
      return { task: updated, from: task.status, actorId: operator.id };
    });
    await this.emitStatusChange(result);
    return result.task;
  }

  async reportProgress({ task_id, agent_key, message }) {
    return this.addAgentComment({ task_id, agent_key, content: message, event: "progress" });
  }

  async addTaskComment({ task_id, agent_key, comment, visibility = "internal" }) {
    return this.addAgentComment({ task_id, agent_key, content: comment, event: "comment", visibility });
  }

  async addAgentComment({ task_id, agent_key, content, event, visibility = "internal" }) {
    return this.prisma.$transaction(async (tx) => {
      const [operator, agent] = await Promise.all([this.operator(tx), this.agent(tx, agent_key)]);
      const task = await this.requireAssignedTask(tx, task_id, agent.id);
      assertCondition(task.status === "in_progress", "INVALID_STATE", "Start the task before adding progress or comments.");
      const comment = await tx.comment.create({ data: { taskId: task_id, authorId: operator.id, content, visibility } });
      await this.logActivity(tx, { task, actorId: operator.id, action: "commented", metadata: { source: "mcp", event, commentId: comment.id, visibility } });
      return comment;
    });
  }

  async reportBlocker({ task_id, agent_key, reason }) {
    return this.prisma.$transaction(async (tx) => {
      const [operator, agent] = await Promise.all([this.operator(tx), this.agent(tx, agent_key)]);
      const task = await this.requireAssignedTask(tx, task_id, agent.id);
      assertCondition(task.status === "in_progress", "INVALID_STATE", "Only an in-progress task can be blocked.");
      const updated = await tx.task.update({ where: { id: task_id }, data: { aiBlockedReason: reason }, include: TASK_INCLUDE });
      const comment = await tx.comment.create({ data: { taskId: task_id, authorId: operator.id, content: `[BLOCKED] ${reason}`, visibility: "internal" } });
      await this.logActivity(tx, { task, actorId: operator.id, action: "updated", metadata: { source: "mcp", event: "blocked", reason, commentId: comment.id } });
      return updated;
    });
  }

  async submitResolution(input) {
    const result = await this.prisma.$transaction(async (tx) => {
      const [operator, agent] = await Promise.all([this.operator(tx), this.agent(tx, input.agent_key)]);
      const task = await this.requireAssignedTask(tx, input.task_id, agent.id);
      assertCondition(task.status === "in_progress", "INVALID_STATE", "Only an in-progress task can submit a resolution.");
      const now = this.now();
      const resolution = await tx.taskResolution.create({
        data: {
          taskId: input.task_id,
          agentId: operator.id,
          summary: input.summary,
          changes: input.changes ?? [],
          commits: input.commits ?? [],
          testResults: input.test_results ?? [],
          artifacts: input.artifacts ?? [],
          remainingIssues: input.remaining_issues ?? null,
        },
        include: {
          agent: { select: { id: true, name: true, email: true } },
          reviewedBy: { select: { id: true, name: true, email: true } },
        },
      });
      const updated = await tx.task.update({
        where: { id: input.task_id },
        data: { status: "review", aiBlockedReason: null, ...timerUpdate(task, "review", now) },
        include: TASK_INCLUDE,
      });
      await this.logActivity(tx, { task, actorId: operator.id, action: "moved", metadata: { source: "mcp", from: task.status, to: "review", resolutionId: resolution.id } });
      return { task: updated, resolution, from: task.status, actorId: operator.id };
    });
    await this.emitStatusChange(result);
    return { task: result.task, resolution: result.resolution };
  }

  async requestChanges({ task_id, feedback }) {
    const operator = await this.operator();
    const result = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.findUnique({ where: { id: task_id }, include: { project: true, resolutions: { orderBy: { submittedAt: "desc" }, take: 1 } } });
      assertCondition(task, "TASK_NOT_FOUND", `Task '${task_id}' was not found.`);
      assertCondition(task.status === "review" && task.resolutions[0]?.status === "submitted", "INVALID_STATE", "The task has no submitted resolution awaiting review.");
      const now = this.now();
      const resolution = await tx.taskResolution.update({
        where: { id: task.resolutions[0].id },
        data: { status: "changes_requested", reviewFeedback: feedback, reviewedById: operator.id, reviewedAt: now },
        include: {
          agent: { select: { id: true, name: true, email: true } },
          reviewedBy: { select: { id: true, name: true, email: true } },
        },
      });
      const updated = await tx.task.update({
        where: { id: task_id },
        data: { status: "in_progress", ...timerUpdate(task, "in_progress", now) },
        include: TASK_INCLUDE,
      });
      await tx.comment.create({ data: { taskId: task_id, authorId: operator.id, content: `[CHANGES REQUESTED] ${feedback}`, visibility: "internal" } });
      await this.logActivity(tx, { task, actorId: operator.id, action: "moved", metadata: { source: "mcp", from: "review", to: "in_progress", resolutionId: resolution.id, feedback } });
      return { task: updated, resolution, from: "review", actorId: operator.id };
    });
    await this.emitStatusChange(result);
    return { task: result.task, resolution: result.resolution };
  }

  async approveResolution({ task_id }) {
    const operator = await this.operator();
    const result = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.findUnique({ where: { id: task_id }, include: { project: true, resolutions: { orderBy: { submittedAt: "desc" }, take: 1 } } });
      assertCondition(task, "TASK_NOT_FOUND", `Task '${task_id}' was not found.`);
      assertCondition(task.status === "review" && task.resolutions[0]?.status === "submitted", "INVALID_STATE", "The task has no submitted resolution awaiting review.");
      assertCanApprove({ project: task.project, user: operator });
      const now = this.now();
      const resolution = await tx.taskResolution.update({
        where: { id: task.resolutions[0].id },
        data: { status: "approved", reviewedById: operator.id, reviewedAt: now },
        include: {
          agent: { select: { id: true, name: true, email: true } },
          reviewedBy: { select: { id: true, name: true, email: true } },
        },
      });
      const updated = await tx.task.update({
        where: { id: task_id },
        data: { status: "done", completedAt: now, ...timerUpdate(task, "done", now) },
        include: TASK_INCLUDE,
      });
      await this.logActivity(tx, { task, actorId: operator.id, action: "completed", metadata: { source: "mcp", resolutionId: resolution.id } });
      return { task: updated, resolution, from: "review", actorId: operator.id };
    });
    await this.emitStatusChange(result);
    return { task: result.task, resolution: result.resolution };
  }

  async sendTaskResolutionEmail(input) {
    assertCondition(this.resolutionEmail?.sendMail && this.resolutionEmail?.render, "EMAIL_NOT_CONFIGURED", "The MCP resolution email integration is not configured.");
    const [operator, agent] = await Promise.all([this.operator(), this.agent(this.prisma, input.agent_key)]);
    const task = await this.requireAssignedTask(this.prisma, input.task_id, agent.id);
    const resolution = task.resolutions[0];
    assertCondition(resolution && ["submitted", "approved"].includes(resolution.status), "INVALID_STATE", "The task has no submitted or approved resolution to email.");

    const normalize = (items) => [...new Set(items.map((item) => item.trim().toLowerCase()).filter(Boolean))];
    const to = normalize(input.to);
    const cc = normalize(input.cc ?? []).filter((item) => !to.includes(item));
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    assertCondition(to.length > 0 && to.every((item) => emailPattern.test(item)), "INVALID_RECIPIENT", "Provide at least one valid To recipient.");
    assertCondition(cc.every((item) => emailPattern.test(item)), "INVALID_RECIPIENT", "One or more Cc recipients are invalid.");

    const rendered = this.resolutionEmail.render({ task, resolution, subject: input.subject });
    const auditKey = `mcp_resolution:${resolution.id}`;
    const existing = await this.prisma.emailMessage.findFirst({
      where: { taskId: task.id, direction: "outbound", appliedNote: { contains: auditKey } },
      orderBy: { ingestedAt: "desc" },
    });
    if (existing?.status === "sent") return { already_sent: true, email: existing };
    assertCondition(existing?.status !== "pending", "EMAIL_SEND_UNKNOWN", "A previous send attempt has an unknown outcome. Check the project email history and Outlook before retrying.");

    const data = {
      direction: "outbound",
      status: "pending",
      projectId: task.projectId,
      taskId: task.id,
      userId: operator.id,
      subject: rendered.subject,
      fromAddress: this.resolutionEmail.getFromAddress?.(operator.email) ?? operator.email,
      toAddresses: to.join(", "),
      ccAddresses: cc.length > 0 ? cc.join(", ") : null,
      bodyHtml: rendered.html,
      bodyPreview: resolution.summary.replace(/<[^>]+>/g, "").slice(0, 280),
      sentAt: null,
      appliedNote: auditKey,
    };
    const message = existing
      ? await this.prisma.emailMessage.update({ where: { id: existing.id }, data })
      : await this.prisma.emailMessage.create({ data });

    try {
      await this.resolutionEmail.sendMail(operator.id, { subject: rendered.subject, bodyHtml: rendered.html, to, cc });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await this.prisma.emailMessage.update({
        where: { id: message.id },
        data: { status: "failed", appliedNote: `${auditKey}; send_failed: ${detail.slice(0, 220)}` },
      });
      throw new McpServiceError("EMAIL_SEND_FAILED", `Outlook send failed: ${detail}`);
    }

    const sent = await this.prisma.emailMessage.update({
      where: { id: message.id },
      data: { status: "sent", sentAt: this.now(), appliedNote: auditKey },
    });
    return { already_sent: false, email: sent };
  }

  async emitStatusChange({ task, from, actorId }) {
    if (!this.onStatusChange || from === task.status) return;
    try {
      await this.onStatusChange({
        taskId: task.id,
        projectId: task.projectId,
        actorId,
        from,
        to: task.status,
        approverId: task.project.approverId,
        taskTitle: task.title,
        projectName: task.project.name,
        createdById: task.createdById,
        ownerId: task.project.ownerId,
        assigneeIds: task.assignees.map((assignee) => assignee.userId),
        source: "mcp",
      });
    } catch (error) {
      console.error(`[mcp:notifications] Status ${from} -> ${task.status} for task ${task.id}:`, error);
    }
  }

  async requireAssignedTask(tx, taskId, agentId) {
    const task = await tx.task.findUnique({ where: { id: taskId }, include: TASK_INCLUDE });
    assertCondition(task, "TASK_NOT_FOUND", `Task '${taskId}' was not found.`);
    assertCondition(task.activeAIAgentId === agentId, "NOT_ASSIGNED", "This task is not assigned to the calling AI agent.");
    return task;
  }

  async logActivity(tx, { task, actorId, action, metadata }) {
    return tx.activity.create({
      data: {
        workspaceId: task.project.workspaceId,
        projectId: task.projectId,
        taskId: task.id,
        actorId,
        action,
        targetType: "task",
        metadata,
      },
    });
  }

  // ─── Tickets (read-only) ────────────────────────────────────────────────
  async listTickets({ status, category, project_id, limit = 50 } = {}) {
    return this.prisma.ticket.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(category ? { aiCategory: category } : {}),
        ...(project_id ? { OR: [{ originProjectId: project_id }, { task: { projectId: project_id } }] } : {}),
      },
      select: {
        id: true, code: true, subject: true, status: true, priority: true,
        reporterName: true, originUrl: true, taskId: true, originProjectId: true,
        aiTitle: true, aiCategory: true, aiPriority: true, aiConfidence: true, aiError: true,
        createdAt: true, updatedAt: true,
        source: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(1, Number(limit) || 50), 200),
    });
  }

  async getTicket({ ticket_id }) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticket_id },
      include: {
        source: { select: { name: true } },
        originProject: { select: { id: true, name: true, projectCode: true } },
        task: { select: { id: true, title: true, status: true, projectId: true } },
        messages: { orderBy: { createdAt: "asc" } },
        events: { orderBy: { createdAt: "asc" } },
        requirements: true,
        attachments: true,
      },
    });
    assertCondition(ticket, "TICKET_NOT_FOUND", `Ticket '${ticket_id}' was not found.`);
    return ticket;
  }

  // ─── Questions (read + answer) ───────────────────────────────────────────
  async listTaskQuestions({ task_id, unanswered = false }) {
    return this.prisma.taskQuestion.findMany({
      where: { taskId: task_id, ...(unanswered ? { answer: null } : {}) },
      include: {
        askedBy: { select: { id: true, name: true, email: true } },
        askedTo: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async answerTaskQuestion({ question_id, answer }) {
    await this.operator();
    const q = await this.prisma.taskQuestion.findUnique({ where: { id: question_id } });
    assertCondition(q, "QUESTION_NOT_FOUND", `Task question '${question_id}' was not found.`);
    return this.prisma.taskQuestion.update({
      where: { id: question_id },
      data: { answer, answeredAt: this.now(), reminderCount: 0, lastReminderAt: null },
      include: {
        askedBy: { select: { id: true, name: true } },
        askedTo: { select: { id: true, name: true } },
      },
    });
  }

  async listCustomerQuestions({ project_id, unanswered = false }) {
    return this.prisma.customerQuestion.findMany({
      where: { projectId: project_id, ...(unanswered ? { answer: null } : {}) },
      include: {
        askedBy: { select: { id: true, name: true, email: true } },
        askedTo: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async answerCustomerQuestion({ question_id, answer }) {
    await this.operator();
    const q = await this.prisma.customerQuestion.findUnique({ where: { id: question_id } });
    assertCondition(q, "QUESTION_NOT_FOUND", `Customer question '${question_id}' was not found.`);
    return this.prisma.customerQuestion.update({
      where: { id: question_id },
      data: { answer, answeredAt: this.now(), reminderCount: 0, lastReminderAt: null },
      include: {
        askedBy: { select: { id: true, name: true } },
        askedTo: { select: { id: true, name: true } },
      },
    });
  }

  // ─── Ticket replies (ίδια λογική με app/(app)/tickets/followup-actions.ts & actions.ts) ───
  // Η απάντηση γράφεται ΠΑΝΤΑ στη συζήτηση του ticket (outbound). Email/ειδοποίηση πελάτη μόνο με notify_customer.
  async ticketReplyContext(ticket_id) {
    const operator = await this.operator();
    assertCondition(["admin", "manager"].includes(operator.role), "FORBIDDEN", "Only an admin or manager can reply to or reject tickets.");
    const ticket = await this.prisma.ticket.findUnique({ where: { id: ticket_id }, select: { id: true, code: true, status: true } });
    assertCondition(ticket, "TICKET_NOT_FOUND", `Ticket '${ticket_id}' was not found.`);
    return { operator, ticket };
  }

  async emailReporters(ticketId, operatorId, send) {
    if (!this.ticketMail) throw new McpServiceError("CONFIGURATION_REQUIRED", "Ticket email services are not configured.");
    const senderName = await this.ticketMail.senderNameFor(operatorId);
    const recipients = await this.ticketMail.reporterRecipients(ticketId);
    for (const r of recipients) await send({ ...r, senderName });
    return recipients.length;
  }

  // Ticket που ανοίγει ο operator για αίτημα που ήρθε αλλιώς (email, τηλέφωνο, demo). Ίδιο μοτίβο με το
  // «ticket από σύσκεψη» (app/api/meetings/[id]/create-ticket): δική του πηγή, χωρίς email παραλαβής στον πελάτη.
  async createTicket({ subject, body, reporter_email, reporter_name, project_id, priority, analyze = true }) {
    const operator = await this.operator();
    assertCondition(["admin", "manager"].includes(operator.role), "FORBIDDEN", "Only an admin or manager can open tickets.");
    if (project_id) {
      const p = await this.prisma.project.findUnique({ where: { id: project_id }, select: { id: true } });
      assertCondition(p, "PROJECT_NOT_FOUND", `Project '${project_id}' was not found.`);
    }
    const source = await this.ticketSource();
    const prefix = `TKT-${this.now().getFullYear()}-`;
    for (let attempt = 0; ; attempt++) {
      const last = await this.prisma.ticket.findFirst({ where: { code: { startsWith: prefix } }, orderBy: { code: "desc" }, select: { code: true } });
      const code = `${prefix}${String(last ? parseInt(last.code.slice(prefix.length), 10) + 1 : 1).padStart(4, "0")}`;
      try {
        const ticket = await this.prisma.ticket.create({
          data: {
            code, sourceId: source.id, reporterEmail: reporter_email, reporterName: reporter_name ?? null,
            originProjectId: project_id ?? null, originUrl: "mcp://operator", subject, body, priority: priority ?? null,
            events: { create: { type: "created", actorId: operator.id, payload: JSON.stringify({ origin: "mcp", operator: operator.id }) } },
          },
          select: { id: true, code: true, status: true, publicToken: true },
        });
        if (analyze && this.ticketMail?.analyze) await this.ticketMail.analyze(ticket.id).catch((e) => console.error("[mcp:create_ticket] analyze failed", e));
        const after = await this.prisma.ticket.findUnique({ where: { id: ticket.id }, select: { status: true, aiTitle: true } });
        return { ticket_id: ticket.id, code: ticket.code, status: after?.status ?? ticket.status, ai_title: after?.aiTitle ?? null };
      } catch (error) {
        if (error?.code !== "P2002" || attempt >= 2) throw error;
      }
    }
  }

  async ticketSource() {
    const existing = await this.prisma.ticketSource.findUnique({ where: { code: "MCP" } });
    if (existing) return existing;
    // Το secret δεν το κρατά κανείς: η πηγή δεν δέχεται εξωτερικές υποβολές (όπως η πηγή «Συσκέψεις»).
    const { default: bcrypt } = await import("bcryptjs");
    const { randomBytes } = await import("node:crypto");
    return this.prisma.ticketSource.upsert({
      where: { code: "MCP" }, update: {},
      create: { code: "MCP", name: "Κονσόλα (operator)", secretHash: await bcrypt.hash(randomBytes(24).toString("base64url"), 10), originUrls: "[]" },
    });
  }

  async requestTicketClarification({ ticket_id, message, notify_customer = true }) {
    const { operator, ticket } = await this.ticketReplyContext(ticket_id);
    assertCondition(["new", "analyzing", "triaged", "converted", "resolved", "needs_info"].includes(ticket.status), "INVALID_STATE", `Ticket ${ticket.code} is '${ticket.status}' and not open for clarification.`);
    const body = String(message).trim();
    const [reply] = await this.prisma.$transaction([
      this.prisma.ticketMessage.create({ data: { ticketId: ticket.id, direction: "outbound", body, authorId: operator.id } }),
      this.prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          ...(ticket.status !== "needs_info" ? { statusBeforeInfo: ticket.status, status: "needs_info" } : {}),
          events: { create: { type: "clarification_requested", payload: JSON.stringify({ kind: "clarification", source: "mcp" }), actorId: operator.id } },
        },
      }),
    ]);
    let emailed = 0;
    if (notify_customer) {
      emailed = await this.emailReporters(ticket.id, operator.id, (r) => this.ticketMail.sendClarification({ ...r, question: body }));
      await this.ticketMail.notifyReporter(ticket.id, { title: "Friendly reminder — ζητείται απάντηση", message: "Η ομάδα χρειάζεται μια απάντηση ή διευκρίνιση για να συνεχίσει.", type: "question", link: `/portal/tickets/${ticket.id}` });
    }
    return { ticket_id: ticket.id, code: ticket.code, status: "needs_info", message_id: reply.id, emailed };
  }

  async rejectTicket({ ticket_id, reason, notify_customer = false }) {
    const { operator, ticket } = await this.ticketReplyContext(ticket_id);
    assertCondition(!["converted", "resolved", "closed", "rejected", "merged"].includes(ticket.status), "INVALID_STATE", `Ticket ${ticket.code} is '${ticket.status}' and cannot be rejected.`);
    const body = String(reason).trim();
    const [reply] = await this.prisma.$transaction([
      this.prisma.ticketMessage.create({ data: { ticketId: ticket.id, direction: "outbound", body, authorId: operator.id } }),
      this.prisma.ticket.update({
        where: { id: ticket.id },
        data: { status: "rejected", events: { create: { type: "rejected", actorId: operator.id, payload: JSON.stringify({ reason: body.slice(0, 1000), source: "mcp" }) } } },
      }),
    ]);
    const emailed = notify_customer ? await this.emailReporters(ticket.id, operator.id, (r) => this.ticketMail.sendRejected({ ...r, reason: body })) : 0;
    return { ticket_id: ticket.id, code: ticket.code, status: "rejected", message_id: reply.id, emailed };
  }

  // ─── Knowledge base (read-only) ──────────────────────────────────────────
  async searchKnowledge({ query, limit = 10 }) {
    const words = String(query || "").split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 3).slice(0, 8);
    const where = words.length
      ? { OR: words.flatMap((w) => [
          { title: { contains: w } }, { problem: { contains: w } },
          { solution: { contains: w } }, { tags: { contains: w } },
        ]) }
      : {};
    return this.prisma.knowledgeEntry.findMany({
      where,
      select: {
        id: true, title: true, problem: true, solution: true, tags: true,
        category: true, isPublic: true, slug: true, projectId: true, ticketId: true, taskId: true, updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
      take: Math.min(Math.max(1, Number(limit) || 10), 50),
    });
  }
}

export function toMcpResult(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item, 2) }],
  };
}

export function toMcpError(error) {
  const code = error instanceof McpServiceError ? error.code : "INTERNAL_ERROR";
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: { code, message: error.message } }, null, 2) }],
  };
}
