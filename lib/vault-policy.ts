export type VaultActor = {
  id: string;
  role: 'admin' | 'manager' | 'member' | 'viewer';
  userType: 'employee' | 'customer' | 'supplier';
};

export function canManageVaultSecret(actor: VaultActor, secretOwnerId: string): boolean {
  return actor.id === secretOwnerId;
}

export function canRevealVaultValue(
  actor: VaultActor,
  secretOwnerId: string,
  hasSecretShare: boolean,
): boolean {
  return canManageVaultSecret(actor, secretOwnerId) || hasSecretShare;
}

export function requiresVaultOtp(actor: VaultActor, secretOwnerId: string): boolean {
  return !canManageVaultSecret(actor, secretOwnerId);
}

export function canAccessProjectVault(
  actor: VaultActor & { companyId: string | null },
  project: { primaryCompanyId: string | null; ownerId: string; members: { userId: string }[] },
): boolean {
  if (actor.userType === 'customer') {
    return actor.companyId !== null && actor.companyId === project.primaryCompanyId;
  }
  return actor.role === 'admin' || actor.role === 'manager' || project.ownerId === actor.id
    || project.members.some((member) => member.userId === actor.id);
}
