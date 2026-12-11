import test from "node:test";
import assert from "node:assert/strict";
import { TaskService } from "./task-service.mjs";

function fake({ status = "triaged", role = "admin" } = {}) {
  const log = { messages: [], updates: [], emails: [], notified: [] };
  const prisma = {
    user: { findFirst: async () => ({ id: "u1", role, isAIAgent: false, email: "op@example.com" }), findUnique: async () => ({ id: "u1", role, isAIAgent: false, email: "op@example.com" }) },
    ticket: {
      findUnique: async () => ({ id: "t1", code: "TKT-1", status }),
      update: async (a) => { log.updates.push(a); return {}; },
    },
    ticketMessage: { create: async (a) => { log.messages.push(a.data); return { id: "m1" }; } },
    $transaction: async (ops) => Promise.all(ops),
  };
  const ticketMail = {
    senderNameFor: async () => "Op",
    reporterRecipients: async () => [{ to: "customer@example.com", code: "TKT-1" }],
    sendClarification: async (r) => log.emails.push(["clarify", r.to, r.question]),
    sendRejected: async (r) => log.emails.push(["reject", r.to, r.reason]),
    notifyReporter: async (id) => log.notified.push(id),
  };
  return { log, service: new TaskService(prisma, { operatorUserEmail: "op@example.com", ticketMail }) };
}

test("clarification writes the reply, sets needs_info, emails only when asked", async () => {
  const a = fake();
  const r = await a.service.requestTicketClarification({ ticket_id: "t1", message: "Ποιο eshop;", notify_customer: false });
  assert.equal(r.status, "needs_info");
  assert.equal(a.log.messages[0].direction, "outbound");
  assert.equal(a.log.updates[0].data.status, "needs_info");
  assert.equal(a.log.emails.length, 0);
  const b = fake();
  await b.service.requestTicketClarification({ ticket_id: "t1", message: "Ποιο eshop;", notify_customer: true });
  assert.deepEqual(b.log.emails[0], ["clarify", "customer@example.com", "Ποιο eshop;"]);
  assert.equal(b.log.notified.length, 1);
});

test("reject writes the reason as reply, emails only when asked, refuses closed tickets and non-managers", async () => {
  const a = fake();
  const r = await a.service.rejectTicket({ ticket_id: "t1", reason: "Δεν φορτώνουμε Excel απευθείας" });
  assert.equal(r.status, "rejected");
  assert.equal(a.log.messages[0].body, "Δεν φορτώνουμε Excel απευθείας");
  assert.equal(a.log.emails.length, 0);
  await assert.rejects(fake({ status: "closed" }).service.rejectTicket({ ticket_id: "t1", reason: "xxxxx" }), /cannot be rejected/);
  await assert.rejects(fake({ role: "member" }).service.rejectTicket({ ticket_id: "t1", reason: "xxxxx" }), /admin or manager/);
});

test("create_ticket opens a ticket in the MCP source with the next code, retrying on a code clash", async () => {
  let creates = 0; const made = [];
  const prisma = {
    user: { findUnique: async () => ({ id: "u1", role: "manager", isAIAgent: false }) },
    project: { findUnique: async () => ({ id: "p1" }) },
    ticketSource: { findUnique: async () => ({ id: "s-mcp" }) },
    ticket: {
      findFirst: async () => ({ code: `TKT-2026-${String(41 + creates).padStart(4, "0")}` }),
      create: async (a) => { creates++; if (creates === 1) throw Object.assign(new Error("dup"), { code: "P2002" }); made.push(a.data); return { id: "t9", code: a.data.code, status: "new" }; },
      findUnique: async () => ({ status: "triaged", aiTitle: "Τίτλος" }),
    },
  };
  let analyzed = null;
  const service = new TaskService(prisma, { operatorUserEmail: "op@example.com", now: () => new Date("2026-12-11T10:00:00Z"), ticketMail: { analyze: async (id) => { analyzed = id; } } });
  const r = await service.createTicket({ subject: "DEMO", body: "κείμενο", reporter_email: "demo@example.com", project_id: "p1" });
  assert.equal(r.code, "TKT-2026-0043");
  assert.equal(r.status, "triaged");
  assert.equal(made[0].sourceId, "s-mcp");
  assert.equal(made[0].originProjectId, "p1");
  assert.equal(analyzed, "t9");
});
