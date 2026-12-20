export type ItemCategory =
  | 'login'
  | 'card'
  | 'note'
  | 'identity'
  | 'ssh_key'
  | 'api_credential'
  | 'wifi';

export interface CustomField {
  id: string;
  label: string;
  value: string;
  type: 'text' | 'concealed' | 'url' | 'email' | 'otp';
}

export interface PasswordHistoryEntry {
  value: string;
  changedAt: string;
}

export interface VaultItem {
  id: string;
  vaultId: string;
  category: ItemCategory;
  title: string;
  favorite: boolean;
  archived: boolean;
  trashed: boolean;
  trashedAt?: string;
  tags: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  passwordUpdatedAt?: string;
  passwordHistory?: PasswordHistoryEntry[];
  customFields: CustomField[];

  // Login fields
  username?: string;
  email?: string;
  password?: string;
  urls?: string[];
  totpSecret?: string;

  // Card fields
  cardholderName?: string;
  cardNumber?: string;
  cardBrand?: string;
  expiryMonth?: string;
  expiryYear?: string;
  cvv?: string;
  cardPin?: string;
  billingZip?: string;

  // Identity fields
  fullName?: string;
  company?: string;
  jobTitle?: string;
  identityEmail?: string;
  phone?: string;
  address?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  birthDate?: string;

  // SSH Key fields
  publicKey?: string;
  privateKey?: string;
  passphrase?: string;
  fingerprint?: string;
  keyHost?: string;

  // API Credential fields
  apiKey?: string;
  apiSecret?: string;
  apiEndpoint?: string;
  apiEnvironment?: string;

  // Wi-Fi fields
  networkName?: string;
  networkPassword?: string;
  securityType?: string;
  routerUrl?: string;
}

export interface Vault {
  id: string;
  name: string;
  description?: string;
  color: 'blue' | 'emerald' | 'amber' | 'violet' | 'slate';
  createdAt: string;
}

export type AutoLockMinutes = 0 | 1 | 5 | 15 | 30;
export type ClipboardClearSeconds = 0 | 15 | 30 | 60;

export interface VaultSettings {
  autoLockMinutes: AutoLockMinutes;
  clipboardClearSeconds: ClipboardClearSeconds;
  colorPasswords: boolean;
  defaultSort: 'title-asc' | 'updated-desc' | 'created-desc';
}

export interface VaultPayload {
  vaults: Vault[];
  items: VaultItem[];
  settings: VaultSettings;
}

export interface EncryptedEnvelope {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ct: string; // base64
  updatedAt: string;
}

export interface VaultMeta {
  createdAt: string;
  lastUnlockedAt: string;
  hint?: string;
}

export type NavView =
  | { type: 'all' }
  | { type: 'favorites' }
  | { type: 'watchtower' }
  | { type: 'generator' }
  | { type: 'category'; category: ItemCategory }
  | { type: 'tag'; tag: string }
  | { type: 'archive' }
  | { type: 'trash' };

export type WatchtowerSeverity = 'critical' | 'warning' | 'info';
export type WatchtowerKind =
  | 'weak'
  | 'reused'
  | 'no-2fa'
  | 'expiring-card'
  | 'expired-card'
  | 'stale';

export interface WatchtowerFinding {
  id: string;
  itemId: string;
  kind: WatchtowerKind;
  severity: WatchtowerSeverity;
  title: string;
  detail: string;
}

export const CATEGORY_META: Record<
  ItemCategory,
  { label: string; plural: string; description: string }
> = {
  login: {
    label: 'Login',
    plural: 'Logins',
    description: 'Website or app credentials with optional 2FA',
  },
  card: {
    label: 'Credit Card',
    plural: 'Credit Cards',
    description: 'Payment cards, expiry dates, and security codes',
  },
  note: {
    label: 'Secure Note',
    plural: 'Secure Notes',
    description: 'Recovery codes, private records, and confidential text',
  },
  identity: {
    label: 'Identity',
    plural: 'Identities',
    description: 'Personal contact details, addresses, and profiles',
  },
  ssh_key: {
    label: 'SSH Key',
    plural: 'SSH Keys',
    description: 'Public/private key pairs and server fingerprints',
  },
  api_credential: {
    label: 'API Credential',
    plural: 'API Credentials',
    description: 'Access tokens, client secrets, and service endpoints',
  },
  wifi: {
    label: 'Wi-Fi',
    plural: 'Wi-Fi',
    description: 'Wireless network names, passwords, and router access',
  },
};

export const DEFAULT_SETTINGS: VaultSettings = {
  autoLockMinutes: 15,
  clipboardClearSeconds: 30,
  colorPasswords: true,
  defaultSort: 'title-asc',
};
