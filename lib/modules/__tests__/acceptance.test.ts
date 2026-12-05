import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyAcceptanceResponse, assertNoOpenRequest } from '../acceptance'
import type { AcceptanceTx, ResponseTx } from '../acceptance'

function fakeTx(found: { id: string } | null, calls: unknown[] = []): AcceptanceTx {
  return {
    acceptanceRequest: {
      async findFirst(args: unknown) {
        calls.push(args)
        return found
      },
    },
  } as AcceptanceTx
}

test('assertNoOpenRequest throws when a pending request already exists', async () => {
  await assert.rejects(
    () => assertNoOpenRequest(fakeTx({ id: 'existing' }), { projectId: 'p1', requirementId: 'r1', scope: 'module' }),
    /αίτημα/,
  )
})

test('assertNoOpenRequest passes when the only earlier requests are reserved or cancelled', async () => {
  await assertNoOpenRequest(fakeTx(null), { projectId: 'p1', requirementId: 'r1', scope: 'module' })
})

test('assertNoOpenRequest looks only for pending requests of this module', async () => {
  const calls: unknown[] = []
  await assertNoOpenRequest(fakeTx(null, calls), { projectId: 'p1', requirementId: 'r1', scope: 'module' })
  assert.deepEqual(calls, [{ where: { projectId: 'p1', requirementId: 'r1', scope: 'module', status: 'pending' } }])
})

test('a project-scope request is checked with requirementId null, not ignored', async () => {
  const calls: unknown[] = []
  await assertNoOpenRequest(fakeTx(null, calls), { projectId: 'p1', requirementId: null, scope: 'project' })
  assert.deepEqual(calls, [{ where: { projectId: 'p1', requirementId: null, scope: 'project', status: 'pending' } }])
})

type ResponseCalls = { updates: unknown[]; moduleUpdates: unknown[] }

function fakeResponseTx(count: number, requirementId: string | null, calls: ResponseCalls): ResponseTx {
  return {
    acceptanceRequest: {
      async findUnique() {
        return { requirementId, scope: requirementId === null ? 'project' : 'module' }
      },
      async updateMany(args: unknown) {
        calls.updates.push(args)
        return { count }
      },
    },
    projectRequirement: {
      async update(args: unknown) {
        calls.moduleUpdates.push(args)
        return {}
      },
    },
  } as unknown as ResponseTx
}

const response = {
  requestId: 'req1',
  outcome: 'accepted' as const,
  comment: null,
  evidence: {
    kind: 'portal' as const,
    ip: '203.0.113.9',
    userAgent: 'test-agent',
    respondedById: 'client-user',
    emailMessageId: null,
    attachmentId: null,
    fromDesignated: true,
    note: null,
  },
}

test('a request that already has respondedAt is never overwritten', async () => {
  const calls: ResponseCalls = { updates: [], moduleUpdates: [] }
  await assert.rejects(() => applyAcceptanceResponse(fakeResponseTx(0, 'r1', calls), response), /απαντηθεί/)
  assert.deepEqual(calls.moduleUpdates, [], 'the module status is not touched when nobody was first')
})

test('the conditional update only matches a request that has not responded yet', async () => {
  const calls: ResponseCalls = { updates: [], moduleUpdates: [] }
  await applyAcceptanceResponse(fakeResponseTx(1, 'r1', calls), response)
  assert.equal(calls.updates.length, 1)
  const where = (calls.updates[0] as { where: Record<string, unknown> }).where
  assert.deepEqual(where, { id: 'req1', respondedAt: null })
})

test('accepting sets the module to accepted and stamps when it became agreed', async () => {
  const calls: ResponseCalls = { updates: [], moduleUpdates: [] }
  await applyAcceptanceResponse(fakeResponseTx(1, 'r1', calls), response)
  const data = (calls.moduleUpdates[0] as { data: Record<string, unknown> }).data
  assert.equal(data.acceptanceStatus, 'accepted')
  assert.equal(data.contractedById, 'client-user')
  assert.ok(data.contractedAt instanceof Date)
})

test('reserving unlocks the module and stamps no agreement', async () => {
  const calls: ResponseCalls = { updates: [], moduleUpdates: [] }
  await applyAcceptanceResponse(fakeResponseTx(1, 'r1', calls), {
    ...response,
    outcome: 'reserved',
    comment: 'Λείπει η στήλη ΑΦΜ',
  })
  const data = (calls.moduleUpdates[0] as { data: Record<string, unknown> }).data
  assert.equal(data.acceptanceStatus, 'reserved')
  assert.equal(data.contractedAt, undefined)
})

test('a project-scope response touches no module row', async () => {
  const calls: ResponseCalls = { updates: [], moduleUpdates: [] }
  await applyAcceptanceResponse(fakeResponseTx(1, null, calls), response)
  assert.deepEqual(calls.moduleUpdates, [])
})
