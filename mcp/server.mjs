import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { toMcpError, toMcpResult } from "./task-service.mjs";
import { attachmentToMcpResult } from "./attachments.mjs";

const agentKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{1,48}$/, "Use 2-49 lowercase letters, digits, dots, underscores, or hyphens.");
const taskStatus = z.enum(["backlog", "todo", "in_progress", "review", "done"]);
const taskPriority = z.enum(["low", "medium", "high", "urgent"]);
const ticketStatus = z.enum(["new", "analyzing", "triaged", "converted", "resolved", "closed", "rejected", "needs_info", "merged"]);
const ticketCategory = z.enum(["bug", "feature", "support", "question", "billing", "other"]);

export function createMcpServer(service) {
  const server = new McpServer({ name: "a-sisyphus-project-tasks", version: "1.0.0" });

  function register(name, description, inputSchema, handler) {
    server.registerTool(name, { description, inputSchema }, async (args) => {
      try {
        return toMcpResult(await handler(args));
      } catch (error) {
        console.error(`[mcp:${name}]`, error);
        return toMcpError(error);
      }
    });
  }

  register("register_agent", "Register or rename the calling AI agent. Use a stable agent_key in every subsequent call.", {
    agent_key: agentKey,
    display_name: z.string().min(1).max(100),
  }, (args) => service.registerAgent(args));

  register("list_agents", "List AI agents registered in the PMS.", {}, () => service.listAgents());

  register("list_projects", "List real PMS projects with their tasks and approval owners.", {}, () => service.listProjects());

  register("create_project", "Create a real PMS project owned by the configured human operator. Uses the operator's default workspace unless workspace_id is supplied.", {
    name: z.string().min(2).max(300),
    description: z.string().max(30000).optional(),
    workspace_id: z.string().min(1).optional(),
    status: z.enum(["planning", "active", "on_hold", "completed", "archived"]).default("planning"),
    color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#0078D4"),
    icon: z.string().min(1).max(50).optional(),
    start_date: z.string().datetime().optional(),
    due_date: z.string().datetime().optional(),
    is_internal: z.boolean().default(false),
    primary_company_id: z.string().min(1).optional(),
  }, (args) => service.createProject(args));

  register("get_project_context", "Get a PMS project, workspace, members, tasks and attachments.", {
    project_id: z.string().min(1),
  }, (args) => service.getProjectContext(args));

  register("list_tasks", "List real PMS tasks. Filter by project, status, priority or assigned AI agent.", {
    project_id: z.string().min(1),
    status: taskStatus.optional(),
    priority: taskPriority.optional(),
    assigned_to: agentKey.optional(),
  }, (args) => service.listTasks(args));

  register("get_task", "Get the full task package: project context, assignees, dependencies, comments, attachments and resolutions.", {
    task_id: z.string().min(1),
  }, (args) => service.getTask(args));

  register("get_task_feed", "Get the combined task feed of PMS comments, activities and resolution attempts, newest first.", {
    task_id: z.string().min(1),
    limit: z.number().int().min(1).max(500).default(100),
  }, (args) => service.getTaskFeed(args));

  register("list_files", "List real PMS attachments for one task, or all attachments belonging to one project.", {
    task_id: z.string().min(1).optional(),
    project_id: z.string().min(1).optional(),
  }, (args) => service.listFiles(args));

  server.registerTool("read_file", {
    description: "Read a PMS attachment from the CDN. Returns text inline, screenshots as MCP image content, and other binary files as embedded resources. Maximum 10 MiB.",
    inputSchema: { attachment_id: z.string().min(1) },
  }, async (args) => {
    try {
      return attachmentToMcpResult(await service.readFile(args));
    } catch (error) {
      console.error("[mcp:read_file]", error);
      return toMcpError(error);
    }
  });

  register("upload_file", "Upload a file up to 10 MiB to one PMS project or assigned task using the existing Bunny CDN. Provide exactly one parent and either text_content or canonical content_base64.", {
    task_id: z.string().min(1).optional(),
    project_id: z.string().min(1).optional(),
    agent_key: agentKey,
    file_name: z.string().min(1).max(255),
    title: z.string().max(500).optional(),
    mime_type: z.string().max(150).optional(),
    text_content: z.string().max(10 * 1024 * 1024).optional(),
    content_base64: z.string().max(14_000_000).optional(),
    visibility: z.enum(["internal", "shared"]).default("internal"),
  }, (args) => service.uploadFile(args));

  register("upload_task_attachment", "Upload a local file up to 10 MiB to an assigned PMS task. The MCP server reads file_path directly from disk; no base64 is required. PNG and JPEG MIME types are detected automatically.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    file_path: z.string().min(1).max(4096),
    file_name: z.string().min(1).max(255).optional(),
    title: z.string().max(500).optional(),
    mime_type: z.string().max(150).optional(),
    visibility: z.enum(["internal", "shared"]).default("internal"),
  }, (args) => service.uploadTaskAttachment(args));

  register("create_task", "Create a task in the real PMS as the configured human operator. Acceptance criteria and related files are added to its description.", {
    project_id: z.string().min(1),
    title: z.string().min(1).max(500),
    description: z.string().max(30000).optional(),
    acceptance_criteria: z.array(z.string().min(1)).max(100).default([]),
    related_files: z.array(z.string().min(1)).max(100).default([]),
    priority: taskPriority.default("medium"),
    visibility: z.enum(["internal", "shared"]).default("internal"),
    dependency_task_ids: z.array(z.string().min(1)).max(100).default([]),
    due_date: z.string().datetime().optional(),
    estimated_hours: z.number().positive().max(100000).optional(),
  }, (args) => service.createTask(args));

  register("update_task", "Update estimated hours and dependencies on an existing assigned PMS task. Omitted fields remain unchanged; dependencies are added or removed without replacing the rest.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    hours: z.number().min(0).max(100000).optional(),
    dependencies: z.object({
      add: z.array(z.string().min(1)).max(100).default([]),
      remove: z.array(z.string().min(1)).max(100).default([]),
    }).optional(),
  }, (args) => service.updateTask(args));

  register("assign_tasks", "Assign selected PMS tasks to an AI agent on behalf of the human operator. Existing agents are protected unless force=true.", {
    task_ids: z.array(z.string().min(1)).min(1).max(50),
    agent_key: agentKey,
    force: z.boolean().default(false),
  }, (args) => service.assignTasks(args));

  register("start_task", "Start an assigned task after checking that every PMS dependency is done. Also resumes a blocked task.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
  }, (args) => service.startTask(args));

  register("release_task", "Release the calling agent's assignment and return the task to todo.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
  }, (args) => service.releaseTask(args));

  register("report_progress", "Add an internal progress update to the PMS task feed.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    message: z.string().min(1).max(5000),
  }, (args) => service.reportProgress(args));

  register("add_task_comment", "Add an AI comment to the PMS task feed. Use visibility=shared to make it visible in the customer portal; the default remains internal.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    comment: z.string().min(1).max(5000),
    visibility: z.enum(["internal", "shared"]).default("internal"),
  }, (args) => service.addTaskComment(args));

  register("report_blocker", "Mark an in-progress AI task as blocked and record the reason in the PMS feed.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    reason: z.string().min(1).max(5000),
  }, (args) => service.reportBlocker(args));

  register("submit_resolution", "Submit a resolution attempt and move the PMS task to review. It is not done until human approval.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    summary: z.string().min(1).max(30000),
    changes: z.array(z.string().min(1)).max(500).default([]),
    commits: z.array(z.string().min(1)).max(100).default([]),
    test_results: z.array(z.object({
      name: z.string().min(1),
      status: z.enum(["passed", "failed", "skipped"]),
      details: z.string().max(10000).optional(),
    })).max(200).default([]),
    artifacts: z.array(z.string().min(1)).max(200).default([]),
    remaining_issues: z.string().max(10000).optional(),
  }, (args) => service.submitResolution(args));

  register("request_changes", "Reject the latest submitted resolution with human feedback and return the task to the AI agent.", {
    task_id: z.string().min(1),
    feedback: z.string().min(1).max(10000),
  }, (args) => service.requestChanges(args));

  register("approve_resolution", "Approve the latest resolution as the configured operator and mark the PMS task done, respecting project approver rules.", {
    task_id: z.string().min(1),
  }, (args) => service.approveResolution(args));

  register("send_task_resolution_email", "Send the latest submitted or approved resolution as a real Outlook email from the configured operator. Use only with user-confirmed recipients. Records success/failure in project email history and prevents duplicate sends of the same resolution.", {
    task_id: z.string().min(1),
    agent_key: agentKey,
    to: z.array(z.string().trim().email()).min(1).max(20),
    cc: z.array(z.string().trim().email()).max(20).default([]),
    subject: z.string().trim().min(1).max(500).optional(),
  }, (args) => service.sendTaskResolutionEmail(args));

  // ─── Tickets & questions (Phase 7 extension) ──────────────────────────
  register("list_tickets", "List support tickets with their AI-triage suggestion. Filter by status, category, or project.", {
    status: ticketStatus.optional(),
    category: ticketCategory.optional(),
    project_id: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(200).default(50),
  }, (args) => service.listTickets(args));

  register("get_ticket", "Get one ticket in full: original body, the in/out message thread, events, requirements, attachments, AI triage and the linked task (if converted).", {
    ticket_id: z.string().min(1),
  }, (args) => service.getTicket(args));

  register("create_ticket", "Open a ticket as the configured operator (admin/manager) for a request that arrived by email, phone or meeting. No receipt email goes to the reporter. Runs the PMS AI triage unless analyze is false.", {
    subject: z.string().trim().min(3).max(255),
    body: z.string().trim().min(1).max(20000),
    reporter_email: z.string().trim().email(),
    reporter_name: z.string().trim().max(200).optional(),
    project_id: z.string().min(1).optional(),
    priority: taskPriority.optional(),
    analyze: z.boolean().default(true),
  }, (args) => service.createTicket(args));

  register("request_ticket_clarification", "Ask the ticket reporter for clarification as the configured operator (admin/manager): writes the message to the ticket thread and sets status needs_info. Emails the customer and notifies the portal only when notify_customer is true.", {
    ticket_id: z.string().min(1),
    message: z.string().trim().min(5).max(3000),
    notify_customer: z.boolean().default(true),
  }, (args) => service.requestTicketClarification(args));

  register("reject_ticket", "Reject a ticket as the configured operator (admin/manager): writes the reason to the ticket thread and sets status rejected. Emails the customer only when notify_customer is true.", {
    ticket_id: z.string().min(1),
    reason: z.string().trim().min(5).max(3000),
    notify_customer: z.boolean().default(false),
  }, (args) => service.rejectTicket(args));

  register("list_task_questions", "List directed Q&A on a task. Set unanswered=true for only the open questions.", {
    task_id: z.string().min(1),
    unanswered: z.boolean().default(false),
  }, (args) => service.listTaskQuestions(args));

  register("answer_task_question", "Answer a directed task question as the configured operator. Writes to the PMS and clears reminders.", {
    question_id: z.string().min(1),
    answer: z.string().min(1).max(10000),
  }, (args) => service.answerTaskQuestion(args));

  register("list_customer_questions", "List customer questions on a project. Set unanswered=true for only the open ones.", {
    project_id: z.string().min(1),
    unanswered: z.boolean().default(false),
  }, (args) => service.listCustomerQuestions(args));

  register("answer_customer_question", "Answer a customer question as the configured operator. Writes to the PMS and clears reminders.", {
    question_id: z.string().min(1),
    answer: z.string().min(1).max(10000),
  }, (args) => service.answerCustomerQuestion(args));

  register("search_knowledge", "Search the knowledge base (prior resolved problems + solutions) by keyword.", {
    query: z.string().min(1).max(500),
    limit: z.number().int().min(1).max(50).default(10),
  }, (args) => service.searchKnowledge(args));

  return server;
}
