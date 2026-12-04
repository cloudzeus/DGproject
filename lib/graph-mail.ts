// Microsoft Graph mail integration. Separate from the NextAuth Azure provider
// because we need incremental consent — base sign-in stays scope-minimal, and
// the user opts into Mail.Read / Mail.Send via /api/mail/connect/* only if they
// want the inbox feature. Refresh tokens are stored per-user in
// `UserMailConnection` and rotated transparently here.

import { prisma } from '@/lib/prisma';
import { getAppToken } from '@/lib/microsoft-graph';

const TENANT_ID = process.env.TENANT_ID ?? 'common';
const CLIENT_ID = process.env.APPLICATION_ID ?? '';
const CLIENT_SECRET = process.env.CLIENT_SECRET_VALUE ?? '';

// Granted scopes for the mail connection. Mail.Read is for ingest; Mail.Send
// lets the app compose & send mail on the user's behalf (from /projects, task
// detail, and question threads). Outbound mail always carries the routing tag
// in a hidden footer so replies route themselves back to the right project.
export const MAIL_SCOPES = [
  'offline_access',
  'openid',
  'profile',
  'email',
  'https://graph.microsoft.com/Mail.Read',
  'https://graph.microsoft.com/Mail.Send',
] as const;

export function getMailRedirectUri(): string {
  const base = process.env.NEXTAUTH_URL?.replace(/\/$/, '') ?? '';
  return `${base}/api/mail/connect/callback`;
}

export function buildAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: getMailRedirectUri(),
    response_mode: 'query',
    scope: MAIL_SCOPES.join(' '),
    state,
    // No `prompt=consent` here — admin consent for Mail.Read/Mail.Send is
    // already granted at the tenant level. Forcing consent here triggers
    // AADSTS90094 in tenants where user consent is disabled, because AAD
    // tries to ask the user to consent even though admin already did.
  });
  return `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/authorize?${params}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
  id_token?: string;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(
    `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        ...body,
      }),
    },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Microsoft token endpoint ${res.status}: ${text}`);
  }
  return (await res.json()) as TokenResponse;
}

export async function exchangeCodeForTokens(code: string): Promise<TokenResponse> {
  return tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: getMailRedirectUri(),
    scope: MAIL_SCOPES.join(' '),
  });
}

async function refreshTokens(refreshToken: string): Promise<TokenResponse> {
  return tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: MAIL_SCOPES.join(' '),
  });
}

// Extract tenant + object id from the id_token without verifying signature —
// we trust the response only because we just exchanged it server-side over TLS.
export function decodeIdTokenClaims(idToken: string): { tid?: string; oid?: string; email?: string } {
  try {
    const payload = idToken.split('.')[1];
    const json = Buffer.from(payload, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return {};
  }
}

// Returns a valid (refreshed if needed) access token for the user's mailbox.
// Throws if the user has no connection or the refresh failed.
export async function getMailAccessToken(userId: string): Promise<string> {
  const conn = await prisma.userMailConnection.findUnique({ where: { userId } });
  if (!conn) throw new Error('Mailbox not connected');

  // Refresh ~2 minutes before expiry to avoid edge-case 401s.
  if (conn.expiresAt.getTime() - Date.now() > 2 * 60 * 1000) {
    return conn.accessToken;
  }

  const fresh = await refreshTokens(conn.refreshToken);
  const expiresAt = new Date(Date.now() + fresh.expires_in * 1000);
  await prisma.userMailConnection.update({
    where: { userId },
    data: {
      accessToken: fresh.access_token,
      // Microsoft rotates refresh tokens — always persist the new one.
      refreshToken: fresh.refresh_token ?? conn.refreshToken,
      scopes: fresh.scope,
      expiresAt,
    },
  });
  return fresh.access_token;
}

// ─── Graph API wrappers ───────────────────────────────────────────────────

export function isApplicationMailMode(): boolean {
  return process.env.MICROSOFT_MAIL_SEND_MODE?.trim().toLowerCase() === 'application';
}

export function isApplicationMailReadMode(): boolean {
  return process.env.MICROSOFT_MAIL_READ_MODE?.trim().toLowerCase() === 'application';
}

function getApplicationMailbox(): string {
  const mailbox = process.env.SHARED_MAILBOX_ADDRESS?.trim();
  if (!mailbox) {
    throw new Error('SHARED_MAILBOX_ADDRESS is required when MICROSOFT_MAIL_SEND_MODE=application.');
  }
  return mailbox;
}

function getProjectReadMailbox(): string {
  const mailbox = process.env.MICROSOFT_PROJECT_MAILBOX_ADDRESS?.trim();
  if (!mailbox) {
    throw new Error('MICROSOFT_PROJECT_MAILBOX_ADDRESS is required when MICROSOFT_MAIL_READ_MODE=application.');
  }
  return mailbox;
}

// The address persisted in EmailMessage must be the mailbox Graph actually uses.
export function getMailFromAddress(userAddress: string): string {
  return isApplicationMailMode() ? getApplicationMailbox() : userAddress;
}

async function getMailSendContext(userId: string): Promise<{ token: string; basePath: string }> {
  if (isApplicationMailMode()) {
    const mailbox = getApplicationMailbox();
    return {
      token: await getAppToken(),
      basePath: `/users/${encodeURIComponent(mailbox)}`,
    };
  }
  return { token: await getMailAccessToken(userId), basePath: '/me' };
}

async function getMailReadContext(userId: string): Promise<{ token: string; basePath: string }> {
  if (isApplicationMailReadMode()) {
    const mailbox = getProjectReadMailbox();
    return {
      token: await getAppToken(),
      basePath: `/users/${encodeURIComponent(mailbox)}`,
    };
  }
  return { token: await getMailAccessToken(userId), basePath: '/me' };
}

export type GraphMessage = {
  id: string;
  conversationId: string;
  internetMessageId: string;
  subject: string;
  bodyPreview: string;
  body?: { contentType: 'html' | 'text'; content: string };
  from: { emailAddress: { name?: string; address: string } };
  toRecipients: { emailAddress: { name?: string; address: string } }[];
  ccRecipients?: { emailAddress: { name?: string; address: string } }[];
  receivedDateTime: string;
};

async function graphFetch(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Graph ${init?.method ?? 'GET'} ${path} → ${res.status}: ${text}`);
  }
  // sendMail returns 202 with no body
  if (res.status === 202 || res.status === 204) return null;
  return res.json();
}

// Search the connected user's mailbox or the dedicated project mailbox for
// messages containing `query` (typically the project tag prefix).
export async function searchMessages(
  userId: string,
  query: string,
  opts: { top?: number } = {},
): Promise<GraphMessage[]> {
  const { token, basePath } = await getMailReadContext(userId);
  const top = Math.min(opts.top ?? 50, 100);
  const params = new URLSearchParams({
    $search: `"${query}"`,
    $top: String(top),
    $select:
      'id,conversationId,internetMessageId,subject,bodyPreview,from,toRecipients,ccRecipients,receivedDateTime',
  });
  const data = await graphFetch(token, `${basePath}/messages?${params}`);
  return (data?.value ?? []) as GraphMessage[];
}

// Lists recent messages (newest first) from the mailbox, body included. Used by
// the ticket-reply ingest: a reply can lose the ticket code from the subject and
// then only the sender address identifies it, so $search on a code is not enough
// — we pull the window and match locally.
export async function listRecentMessages(
  userId: string,
  since: Date,
  opts: { top?: number } = {},
): Promise<GraphMessage[]> {
  const { token, basePath } = await getMailReadContext(userId);
  const params = new URLSearchParams({
    $filter: `receivedDateTime ge ${since.toISOString()}`,
    $orderby: 'receivedDateTime desc',
    $top: String(Math.min(opts.top ?? 50, 100)),
    $select:
      'id,conversationId,internetMessageId,subject,bodyPreview,body,from,toRecipients,ccRecipients,receivedDateTime',
  });
  const data = await graphFetch(token, `${basePath}/messages?${params}`);
  return (data?.value ?? []) as GraphMessage[];
}

export async function getMessage(userId: string, messageId: string): Promise<GraphMessage> {
  const { token, basePath } = await getMailReadContext(userId);
  return (await graphFetch(token, `${basePath}/messages/${encodeURIComponent(messageId)}`)) as GraphMessage;
}

// Sends through either the connected user's mailbox (/me) or the explicitly
// configured tenant mailbox (/users/{mailbox}). Always saves to Sent Items.
export async function sendMail(
  userId: string,
  msg: {
    subject: string;
    bodyHtml: string;
    to: string[];
    cc?: string[];
  },
): Promise<void> {
  const { token, basePath } = await getMailSendContext(userId);
  await graphFetch(token, `${basePath}/sendMail`, {
    method: 'POST',
    body: JSON.stringify({
      message: {
        subject: msg.subject,
        body: { contentType: 'HTML', content: msg.bodyHtml },
        toRecipients: msg.to.map((address) => ({ emailAddress: { address } })),
        ccRecipients: (msg.cc ?? []).map((address) => ({ emailAddress: { address } })),
      },
      saveToSentItems: true,
    }),
  });
}

export type MailAttachment = {
  name: string;
  contentType: string;
  // Raw file bytes, base64-encoded.
  contentBase64: string;
};

// Send with attachments via the draft flow: create draft → attach each file →
// send. The direct /sendMail payload caps around 4MB total, while a draft
// accepts one POSTed fileAttachment of up to ~3MB per request — so the draft
// path covers "many medium files" (the caller enforces per-file/total limits).
// The sent message lands in Sent Items like any Outlook mail.
export async function sendMailWithAttachments(
  userId: string,
  msg: {
    subject: string;
    bodyHtml: string;
    to: string[];
    cc?: string[];
  },
  attachments: MailAttachment[],
): Promise<void> {
  const { token, basePath } = await getMailSendContext(userId);
  const draft = (await graphFetch(token, `${basePath}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      subject: msg.subject,
      body: { contentType: 'HTML', content: msg.bodyHtml },
      toRecipients: msg.to.map((address) => ({ emailAddress: { address } })),
      ccRecipients: (msg.cc ?? []).map((address) => ({ emailAddress: { address } })),
    }),
  })) as { id: string };

  try {
    for (const a of attachments) {
      await graphFetch(token, `${basePath}/messages/${draft.id}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: a.name,
          contentType: a.contentType,
          contentBytes: a.contentBase64,
        }),
      });
    }
    await graphFetch(token, `${basePath}/messages/${draft.id}/send`, { method: 'POST' });
  } catch (err) {
    // Best effort: don't leave half-built drafts in the sender's mailbox.
    await graphFetch(token, `${basePath}/messages/${draft.id}`, { method: 'DELETE' }).catch(() => {});
    throw err;
  }
}

