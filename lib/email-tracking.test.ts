import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendTrackedEmail, summarizeMailgunTracking, type TrackedEmailOptions } from './email-tracking';
import type { MailgunEvent } from './mailgun';
import { buildHiddenTagFooter } from './email-tag';

const options: TrackedEmailOptions = {
  to: 'person@example.com',
  subject: 'Status update',
  html: '<p>Task changed</p>',
  projectId: 'project-1',
  taskId: 'task-1',
  questionId: 'question-1',
  userId: 'operator-1',
  note: 'question',
};

test('tracked send enables Mailgun tracking and stores its normalized message id', async () => {
  let sendOptions: Record<string, unknown> = {};
  let audit: Record<string, unknown> = {};
  const result = await sendTrackedEmail(options, {
    send: async (input) => {
      sendOptions = { ...input };
      return { id: '<message@dgsmart.gr>' };
    },
    getFromAddress: async () => 'DGSMART PROJECTS <pms@dgsmart.gr>',
    createRecord: async (data) => { audit = { ...data }; },
    now: () => new Date('2026-11-27T10:00:00.000Z'),
  });

  assert.equal(result.id, '<message@dgsmart.gr>');
  assert.equal(sendOptions.tracking, true);
  assert.equal(audit.mailgunMessageId, 'message@dgsmart.gr');
  assert.equal(audit.questionId, 'question-1');
  assert.equal(audit.taskId, 'task-1');
  assert.equal(audit.fromAddress, 'DGSMART PROJECTS <pms@dgsmart.gr>');
  assert.equal(audit.appliedNote, 'question');
  assert.equal(audit.status, 'sent');
});

test('tracked send signs the body with the sender and appends the routing tag', async () => {
  let sendOptions: Record<string, unknown> = {};
  let audit: Record<string, unknown> = {};
  await sendTrackedEmail(options, {
    send: async (input) => { sendOptions = { ...input }; return { id: 'id@dgsmart.gr' }; },
    getFromAddress: async () => 'DGSMART PROJECTS <pms@dgsmart.gr>',
    createRecord: async (data) => { audit = { ...data }; },
    loadContext: async () => ({ projectCode: 'PRJ-2026-004', senderName: 'Γιάννης Κοζύρης' }),
  });

  const html = String(sendOptions.html);
  assert.match(html, /Στάλθηκε από <strong style="[^"]*">Γιάννης Κοζύρης<\/strong>/);
  assert.match(html, /Απαντήστε απευθείας σε αυτό το email/);
  assert.match(html, /border-radius:10px/);
  assert.match(html, /\[FPM:p=PRJ-2026-004;t=task-1\]/);
  // Ό,τι φεύγει είναι ό,τι κρατάμε στο ιστορικό.
  assert.equal(audit.bodyHtml, html);
});

test('a faint tag footer from the caller moves into the box instead of repeating', async () => {
  let sendOptions: Record<string, unknown> = {};
  const html = `<p>Ερώτηση</p>${buildHiddenTagFooter('PRJ-2026-004', 'task-1')}`;
  await sendTrackedEmail({ ...options, html }, {
    send: async (input) => { sendOptions = { ...input }; return { id: 'id@dgsmart.gr' }; },
    getFromAddress: async () => 'pms@dgsmart.gr',
    createRecord: async () => {},
    loadContext: async () => ({ projectCode: 'PRJ-2026-004', senderName: null }),
  });

  const sent = String(sendOptions.html);
  assert.equal(sent.match(/FPM:p=/g)?.length, 1);
  assert.doesNotMatch(sent, /color:#bbb/);
});

test('a failing context lookup still sends the mail', async () => {
  let sent = false;
  await sendTrackedEmail(options, {
    send: async () => { sent = true; return { id: 'id@dgsmart.gr' }; },
    getFromAddress: async () => 'pms@dgsmart.gr',
    createRecord: async () => {},
    loadContext: async () => { throw new Error('db down'); },
  });
  assert.equal(sent, true);
});

test('failed tracked send is audited and still reported as a failure', async () => {
  let audit: Record<string, unknown> = {};
  await assert.rejects(sendTrackedEmail(options, {
    send: async () => { throw new Error('Mailbox unavailable'); },
    getFromAddress: async () => 'pms@dgsmart.gr',
    createRecord: async (data) => { audit = { ...data }; },
  }), /Mailbox unavailable/);
  assert.equal(audit.status, 'failed');
  assert.equal(audit.deliveryError, 'Mailbox unavailable');
  assert.equal(audit.mailgunMessageId, null);
});

const current = {
  status: 'sent' as const,
  deliveredAt: null,
  openedAt: null,
  openCount: 0,
  lastOpenedAt: null,
  deliveryError: null,
};

function event(eventName: 'delivered' | 'opened' | 'failed', timestamp: number, recipient = 'person@example.com'): MailgunEvent {
  return { event: eventName, timestamp, recipient, message: {} };
}

test('Mailgun delivered/opened events produce real badge timestamps', () => {
  const delivered = summarizeMailgunTracking([
    event('delivered', 100),
    event('delivered', 100, 'other@example.com'),
  ], 'Person <person@example.com>', current);
  assert.equal(delivered.deliveredAt?.toISOString(), new Date(100000).toISOString());
  assert.equal(delivered.openedAt, null);

  const opened = summarizeMailgunTracking([
    event('delivered', 100),
    event('opened', 200),
    event('opened', 300),
  ], 'person@example.com', delivered);
  assert.equal(opened.openedAt?.toISOString(), new Date(200000).toISOString());
  assert.equal(opened.lastOpenedAt?.toISOString(), new Date(300000).toISOString());
  assert.equal(opened.openCount, 2);
});

test('Mailgun failed event marks delivery as failed', () => {
  const failed = summarizeMailgunTracking([event('failed', 100)], 'person@example.com', current);
  assert.equal(failed.status, 'failed');
  assert.match(failed.deliveryError ?? '', /Mailgun delivery failed/);
});
