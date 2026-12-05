import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canAcceptInPortal, canRequestAcceptance, projectHasStarted } from '../policy'

const NOW = new Date('2026-12-05T10:00:00Z')

const liveProject = {
  ownerId: 'owner',
  approverId: 'approver',
  status: 'active',
  startDate: null as Date | null,
  isInternal: false,
  primaryCompanyId: 'company-1',
}

const scope = { companyId: 'company-1', projectIds: ['project-1'] }

const pendingRequest = { requestedToId: 'client-user', projectId: 'project-1', status: 'pending' }

const clientUser = { id: 'client-user', userType: 'customer', companyId: 'company-1' }

test('project in planning with no start date cannot be asked for acceptance', () => {
  assert.equal(projectHasStarted({ status: 'planning', startDate: null }, NOW), false)
})

test('active project can, past start date can', () => {
  assert.equal(projectHasStarted({ status: 'active', startDate: null }, NOW), true)
  assert.equal(projectHasStarted({ status: 'planning', startDate: new Date('2026-11-01') }, NOW), true)
})

test('a future start date does not count as started', () => {
  assert.equal(projectHasStarted({ status: 'planning', startDate: new Date('2027-01-01') }, NOW), false)
})

test('owner, approver and admin may request; a plain member may not', () => {
  assert.equal(canRequestAcceptance({ id: 'owner', role: 'member' }, liveProject, NOW).allowed, true)
  assert.equal(canRequestAcceptance({ id: 'approver', role: 'member' }, liveProject, NOW).allowed, true)
  assert.equal(canRequestAcceptance({ id: 'someone', role: 'admin' }, liveProject, NOW).allowed, true)

  const refused = canRequestAcceptance({ id: 'someone', role: 'member' }, liveProject, NOW)
  assert.equal(refused.allowed, false)
  assert.ok(refused.reason && refused.reason.length > 0, 'the refusal says why')
})

test('a manager who is neither owner nor approver may not request', () => {
  assert.equal(canRequestAcceptance({ id: 'someone', role: 'manager' }, liveProject, NOW).allowed, false)
})

test('internal project or project without a client may never request', () => {
  const internal = canRequestAcceptance({ id: 'owner', role: 'admin' }, { ...liveProject, isInternal: true }, NOW)
  assert.equal(internal.allowed, false)

  const noClient = canRequestAcceptance(
    { id: 'owner', role: 'admin' },
    { ...liveProject, primaryCompanyId: null },
    NOW,
  )
  assert.equal(noClient.allowed, false)
})

test('a project that has not started may not be asked, even by an admin', () => {
  const result = canRequestAcceptance(
    { id: 'owner', role: 'admin' },
    { ...liveProject, status: 'planning', startDate: null },
    NOW,
  )
  assert.equal(result.allowed, false)
  assert.match(result.reason ?? '', /ξεκινήσει/)
})

test('only the designated recipient may accept in the portal', () => {
  assert.equal(canAcceptInPortal(clientUser, pendingRequest, scope), true)
  assert.equal(canAcceptInPortal({ ...clientUser, id: 'other-client' }, pendingRequest, scope), false)
})

test('employee, supplier, or customer without a company is refused', () => {
  assert.equal(canAcceptInPortal({ ...clientUser, userType: 'employee' }, pendingRequest, scope), false)
  assert.equal(canAcceptInPortal({ ...clientUser, userType: 'supplier' }, pendingRequest, scope), false)
  assert.equal(canAcceptInPortal({ ...clientUser, companyId: null }, pendingRequest, scope), false)
  assert.equal(canAcceptInPortal({ ...clientUser, userType: undefined }, pendingRequest, scope), false)
})

test('customer of another company is refused even for the right request', () => {
  assert.equal(canAcceptInPortal({ ...clientUser, companyId: 'company-2' }, pendingRequest, scope), false)
})

test('project outside the portal scope projectIds is refused', () => {
  assert.equal(canAcceptInPortal(clientUser, { ...pendingRequest, projectId: 'project-9' }, scope), false)
})

test('an already answered request cannot be accepted again', () => {
  assert.equal(canAcceptInPortal(clientUser, { ...pendingRequest, status: 'accepted' }, scope), false)
  assert.equal(canAcceptInPortal(clientUser, { ...pendingRequest, status: 'reserved' }, scope), false)
  assert.equal(canAcceptInPortal(clientUser, { ...pendingRequest, status: 'cancelled' }, scope), false)
})

test('changing the project contact does not affect who may answer an existing request', () => {
  // Ο έλεγχος διαβάζει ΜΟΝΟ το request.requestedToId. Αν διάβαζε την τρέχουσα
  // επαφή του έργου, μια αλλαγή επαφής θα ακύρωνε ένα σταλμένο αίτημα.
  const requestSentToOldContact = { ...pendingRequest, requestedToId: 'old-contact' }
  assert.equal(canAcceptInPortal({ ...clientUser, id: 'old-contact' }, requestSentToOldContact, scope), true)
  assert.equal(canAcceptInPortal({ ...clientUser, id: 'new-contact' }, requestSentToOldContact, scope), false)
})
