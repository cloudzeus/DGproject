import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "./server.mjs";

test("ticket & question MCP tools register and route to the service", async () => {
  const calls = {};
  const echo = (name) => async (args) => { calls[name] = args; return { ok: name, ...args }; };
  const service = {
    listTickets: echo("listTickets"),
    getTicket: echo("getTicket"),
    listTaskQuestions: echo("listTaskQuestions"),
    answerTaskQuestion: echo("answerTaskQuestion"),
    listCustomerQuestions: echo("listCustomerQuestions"),
    answerCustomerQuestion: echo("answerCustomerQuestion"),
    searchKnowledge: echo("searchKnowledge"),
  };
  const server = createMcpServer(service);
  const client = new Client({ name: "tickets-questions-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ["list_tickets", "get_ticket", "list_task_questions", "answer_task_question", "list_customer_questions", "answer_customer_question", "search_knowledge"]) {
      assert.ok(names.includes(n), `missing tool ${n}`);
    }

    // list_tickets exposes the status + category enums
    const lt = tools.find((t) => t.name === "list_tickets");
    assert.deepEqual(lt.inputSchema.properties.status.enum, ["new", "analyzing", "triaged", "converted", "resolved", "closed", "rejected", "needs_info", "merged"]);
    assert.deepEqual(lt.inputSchema.properties.category.enum, ["bug", "feature", "support", "question", "billing", "other"]);

    // routing + defaults
    const res = await client.callTool({ name: "list_tickets", arguments: { status: "triaged" } });
    assert.equal(JSON.parse(res.content[0].text).status, "triaged");
    assert.equal(calls.listTickets.limit, 50); // default applied

    const ans = await client.callTool({ name: "answer_task_question", arguments: { question_id: "q1", answer: "ok" } });
    assert.equal(JSON.parse(ans.content[0].text).ok, "answerTaskQuestion");
    assert.equal(calls.answerTaskQuestion.question_id, "q1");

    // empty answer is rejected by the schema
    const bad = await client.callTool({ name: "answer_customer_question", arguments: { question_id: "q2", answer: "" } });
    assert.equal(bad.isError, true);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
});
