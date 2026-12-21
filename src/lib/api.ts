import { EncryptedEnvelope } from '../types/vault';

// Session token is kept strictly in JS memory — never persisted to localStorage/sessionStorage.
let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export interface VaultStatusResponse {
  initialized: boolean;
  storage: 'sqlite';
  kdf?: 'PBKDF2-SHA256';
  iterations?: number;
  salt?: string;
  revision?: number;
  hint?: string;
  createdAt?: string;
  updatedAt?: string;
  lastUnlockedAt?: string;
  backupCount?: number;
}

export interface VaultResponse {
  envelope: EncryptedEnvelope;
  revision: number;
  hint?: string;
  createdAt: string;
  updatedAt: string;
  lastUnlockedAt: string;
}

export interface BackupSummary {
  id: number;
  revision: number;
  reason: string;
  kdf: string;
  iterations: number;
  sizeBytes: number;
  createdAt: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemorySessionToken) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }

  const res = await fetch(path, {
    ...options,
    cache: 'no-store',
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data && typeof data.error === 'string') {
        message = data.error;
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(message, res.status);
  }

  return res.json() as Promise<T>;
}

export async function fetchVaultStatus(): Promise<VaultStatusResponse> {
  return apiRequest<VaultStatusResponse>('/api/vault/status');
}

export async function setupServerVault(params: {
  envelope: EncryptedEnvelope;
  authKey: string;
  hint?: string;
}): Promise<VaultResponse & { token: string; expiresAt: number }> {
  const data = await apiRequest<VaultResponse & { token: string; expiresAt: number }>(
    '/api/vault/setup',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  setSessionToken(data.token);
  return data;
}

export async function unlockServerVault(params: {
  authKey: string;
}): Promise<VaultResponse & { token: string; expiresAt: number }> {
  const data = await apiRequest<VaultResponse & { token: string; expiresAt: number }>(
    '/api/vault/unlock',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  setSessionToken(data.token);
  return data;
}

export async function saveServerVault(params: {
  iv: string;
  ct: string;
  expectedRevision?: number;
}): Promise<{ revision: number; updatedAt: string }> {
  return apiRequest<{ revision: number; updatedAt: string }>('/api/vault', {
    method: 'PUT',
    body: JSON.stringify(params),
  });
}

export async function rotateServerVaultKey(params: {
  currentAuthKey: string;
  newAuthKey: string;
  envelope: EncryptedEnvelope;
  hint?: string;
}): Promise<VaultResponse & { backupCount: number }> {
  return apiRequest<VaultResponse & { backupCount: number }>('/api/vault/rotate-key', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function lockServerVault(): Promise<void> {
  try {
    await apiRequest('/api/vault/lock', { method: 'POST' });
  } catch {
    // ignore lock network errors
  } finally {
    setSessionToken(null);
  }
}

export async function listServerBackups(): Promise<BackupSummary[]> {
  const data = await apiRequest<{ backups: BackupSummary[] }>('/api/vault/backups');
  return data.backups;
}

export async function createServerBackup(reason: string): Promise<BackupSummary> {
  const data = await apiRequest<{ backup: BackupSummary }>('/api/vault/backups', {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return data.backup;
}

export async function downloadServerBackup(id: number): Promise<EncryptedEnvelope> {
  return apiRequest<EncryptedEnvelope>(`/api/vault/backups/${id}`);
}

export async function deleteServerVault(authKey: string): Promise<void> {
  await apiRequest('/api/vault', {
    method: 'DELETE',
    body: JSON.stringify({ authKey }),
  });
  setSessionToken(null);
}
