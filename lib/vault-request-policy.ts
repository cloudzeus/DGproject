export type VaultRequestStatus =
  | 'pending'
  | 'awaiting_requester_confirmation'
  | 'changes_requested'
  | 'confirmed';

export type VaultRequestAccess = {
  requesterId: string;
  providerId: string;
  status: VaultRequestStatus;
  secretId: string | null;
  providerConfirmedAt: Date | null;
  requesterConfirmedAt: Date | null;
};

export function canAccessVaultRequest(
  userId: string,
  request: Pick<VaultRequestAccess, 'requesterId' | 'providerId'>,
): boolean {
  return userId === request.requesterId || userId === request.providerId;
}

export function canSubmitVaultRequest(
  userId: string,
  request: VaultRequestAccess,
): boolean {
  return userId === request.providerId
    && (request.status === 'pending' || request.status === 'changes_requested');
}

export function canReviewVaultRequest(
  userId: string,
  request: VaultRequestAccess,
): boolean {
  return userId === request.requesterId
    && request.status === 'awaiting_requester_confirmation'
    && request.secretId !== null
    && request.providerConfirmedAt !== null;
}

export function canConfirmVaultRequest(
  userId: string,
  request: VaultRequestAccess,
): boolean {
  return canReviewVaultRequest(userId, request);
}

export function isDualConfirmedVaultRequest(
  request: Pick<VaultRequestAccess, 'status' | 'providerConfirmedAt' | 'requesterConfirmedAt'>,
): boolean {
  return request.status === 'confirmed'
    && request.providerConfirmedAt !== null
    && request.requesterConfirmedAt !== null;
}
