import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAccessVaultRequest,
  canConfirmVaultRequest,
  canReviewVaultRequest,
  canSubmitVaultRequest,
  isDualConfirmedVaultRequest,
  type VaultRequestAccess,
} from './vault-request-policy';

const now = new Date('2026-11-30T08:00:00.000Z');
const pending: VaultRequestAccess = {
  requesterId: 'requester',
  providerId: 'provider',
  status: 'pending',
  secretId: null,
  providerConfirmedAt: null,
  requesterConfirmedAt: null,
};
const awaiting: VaultRequestAccess = {
  ...pending,
  status: 'awaiting_requester_confirmation',
  secretId: 'secret',
  providerConfirmedAt: now,
};

test('only the requester and provider can access a request, including admins by id alone', () => {
  assert.equal(canAccessVaultRequest('requester', pending), true);
  assert.equal(canAccessVaultRequest('provider', pending), true);
  assert.equal(canAccessVaultRequest('admin', pending), false);
  assert.equal(canAccessVaultRequest('another-member', pending), false);
});

test('only the provider submits, and only while awaiting an initial or corrected value', () => {
  assert.equal(canSubmitVaultRequest('provider', pending), true);
  assert.equal(canSubmitVaultRequest('requester', pending), false);
  assert.equal(canSubmitVaultRequest('provider', { ...pending, status: 'changes_requested' }), true);
  assert.equal(canSubmitVaultRequest('provider', awaiting), false);
  assert.equal(canSubmitVaultRequest('provider', { ...pending, status: 'confirmed' }), false);
});

test('only the requester reviews a provider-confirmed submission with a secret', () => {
  assert.equal(canReviewVaultRequest('requester', awaiting), true);
  assert.equal(canReviewVaultRequest('provider', awaiting), false);
  assert.equal(canReviewVaultRequest('requester', { ...awaiting, secretId: null }), false);
  assert.equal(canReviewVaultRequest('requester', { ...awaiting, providerConfirmedAt: null }), false);
  assert.equal(canReviewVaultRequest('requester', pending), false);
});

test('requester confirmation is forbidden outside the awaiting state', () => {
  assert.equal(canConfirmVaultRequest('requester', awaiting), true);
  assert.equal(canConfirmVaultRequest('provider', awaiting), false);
  assert.equal(canConfirmVaultRequest('requester', { ...awaiting, status: 'changes_requested' }), false);
});

test('completion requires both persisted confirmations', () => {
  assert.equal(isDualConfirmedVaultRequest({ ...awaiting, status: 'confirmed', requesterConfirmedAt: now }), true);
  assert.equal(isDualConfirmedVaultRequest({ ...awaiting, status: 'confirmed', requesterConfirmedAt: null }), false);
  assert.equal(isDualConfirmedVaultRequest({ ...awaiting, requesterConfirmedAt: now }), false);
  assert.equal(isDualConfirmedVaultRequest({ ...pending, providerConfirmedAt: now, requesterConfirmedAt: now }), false);
});
