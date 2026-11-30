import type { VaultCategory, VaultEnvironment } from './vault-types';
import type { VaultRequestStatus } from './vault-request-policy';

export type VaultRequestMessageView = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: Date;
};

export type VaultRequestView = {
  id: string;
  label: string;
  category: VaultCategory;
  environment: VaultEnvironment;
  description: string;
  status: VaultRequestStatus;
  requesterId: string;
  requesterName: string;
  providerId: string;
  providerName: string;
  taskId: string;
  taskTitle: string;
  taskStatus: string;
  secretId: string | null;
  providerConfirmedAt: Date | null;
  requesterConfirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  messages: VaultRequestMessageView[];
};

export type VaultRequestCreateInput = {
  providerId: string;
  label: string;
  category: VaultCategory;
  environment: VaultEnvironment;
  description: string;
};

export type VaultRequestSubmitInput = {
  value: string;
  note?: string;
};
