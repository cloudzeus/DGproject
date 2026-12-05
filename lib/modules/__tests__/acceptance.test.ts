import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertNoOpenRequest } from '../acceptance'
import type { AcceptanceTx } from '../acceptance'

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
