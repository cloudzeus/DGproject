import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { nextTicketCode } from '@/lib/tickets/codes';
import type { ActionItem } from '@/lib/llm/types';

/**
 * POST /api/meetings/:id/create-ticket   Body: { actionItemIndex, projectId }
 *
 * Ανοίγει ticket από action item σύσκεψης, για ό,τι είναι αίτημα/πρόβλημα του
 * πελάτη και όχι δουλειά της ομάδας. Περνά από την κανονική ροή των tickets
 * (AI triage, κατάσταση, ιστορικό). Reporter είναι το μέλος της ομάδας που το
 * άνοιξε, ώστε τα email κατάστασης να μη φεύγουν στον πελάτη χωρίς να το ξέρει.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id: meetingId } = await ctx.params;
  const session = await auth();
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.user.userType === 'customer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { actionItemIndex?: number; projectId?: string };
  if (typeof body.actionItemIndex !== 'number' || body.actionItemIndex < 0 || !body.projectId) {
    return NextResponse.json({ error: 'actionItemIndex και projectId απαιτούνται' }, { status: 400 });
  }

  const meeting = await prisma.meetingNote.findUnique({
    where: { id: meetingId },
    select: { id: true, subject: true, actionItems: true },
  });
  if (!meeting) return NextResponse.json({ error: 'Η σύσκεψη δεν βρέθηκε' }, { status: 404 });
  const items = (meeting.actionItems ?? []) as unknown as ActionItem[];
  const action = Array.isArray(items) ? items[body.actionItemIndex] : undefined;
  if (!action) return NextResponse.json({ error: 'Το action item δεν βρέθηκε' }, { status: 400 });

  const project = await prisma.project.findUnique({
    where: { id: body.projectId },
    select: { id: true, ownerId: true, members: { select: { userId: true } } },
  });
  if (!project) return NextResponse.json({ error: 'Το έργο δεν βρέθηκε' }, { status: 404 });
  const isPriv = session.user.role === 'admin' || session.user.role === 'manager';
  const isMember =
    project.ownerId === session.user.id || project.members.some((m) => m.userId === session.user.id);
  if (!isPriv && !isMember) return NextResponse.json({ error: 'Χωρίς πρόσβαση στο έργο' }, { status: 403 });

  const source = await meetingTicketSource();
  const ticketBody = [
    action.description,
    action.sourceQuote ? `\nΑπό τη σύσκεψη «${meeting.subject}»: "${action.sourceQuote}"` : '',
  ].join('');

  // Retry: το nextTicketCode μπορεί να συγκρουστεί στο unique code.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ticket = await prisma.ticket.create({
        data: {
          code: await nextTicketCode(),
          sourceId: source.id,
          reporterEmail: session.user.email,
          reporterName: session.user.name ?? null,
          originProjectId: project.id,
          originUrl: `/projects/${project.id}/meetings/${meeting.id}`,
          subject: action.title.slice(0, 255),
          body: ticketBody,
          priority: normalizePriority(action.priority),
          events: {
            create: { type: 'created', payload: JSON.stringify({ origin: 'meeting', meetingId: meeting.id }) },
          },
        },
        select: { id: true, code: true },
      });
      return NextResponse.json({ ok: true, ticket });
    } catch (e) {
      if (attempt === 2 || !(e instanceof Error) || !e.message.includes('Unique constraint')) throw e;
    }
  }
  return NextResponse.json({ error: 'Αποτυχία δημιουργίας ticket' }, { status: 500 });
}

/** Η πηγή «Συσκέψεις» φτιάχνεται την πρώτη φορά. Το secret δεν το κρατά κανείς: δεν δέχεται εξωτερικές υποβολές. */
async function meetingTicketSource() {
  const existing = await prisma.ticketSource.findUnique({ where: { code: 'MEETING' } });
  if (existing) return existing;
  return prisma.ticketSource.upsert({
    where: { code: 'MEETING' },
    update: {},
    create: {
      code: 'MEETING',
      name: 'Συσκέψεις',
      secretHash: await bcrypt.hash(randomBytes(24).toString('base64url'), 10),
      originUrls: '[]',
    },
  });
}

function normalizePriority(p: ActionItem['priority']) {
  return p === 'low' || p === 'medium' || p === 'high' || p === 'urgent' ? p : ('medium' as const);
}
