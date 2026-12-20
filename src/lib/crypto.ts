import { EncryptedEnvelope, VaultPayload } from '../types/vault';

export const PBKDF2_ITERATIONS = 310000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface DerivedSessionKey {
  key: CryptoKey;
  authKey: string;
  salt: string;
  iterations: number;
}

/**
 * Derives two independent 256-bit values from the master password + salt:
 *  - bytes[0..31]: non-extractable AES-256-GCM encryption key (never leaves browser)
 *  - bytes[32..63]: hashed with SHA-256 to produce the server auth verifier key
 */
export async function deriveVaultSession(
  masterPassword: string,
  saltBytes: Uint8Array<ArrayBuffer>,
  iterations: number = PBKDF2_ITERATIONS
): Promise<DerivedSessionKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(masterPassword),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    512
  );

  const full = new Uint8Array(bits);
  const encKeyBytes = full.slice(0, 32);
  const authSeedBytes = full.slice(32, 64);

  const encKey = await crypto.subtle.importKey(
    'raw',
    encKeyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const authHashBuf = await crypto.subtle.digest('SHA-256', authSeedBytes);
  const authKey = bytesToBase64(new Uint8Array(authHashBuf));

  // Best-effort zeroization of intermediate raw key material
  encKeyBytes.fill(0);
  authSeedBytes.fill(0);
  full.fill(0);

  return {
    key: encKey,
    authKey,
    salt: bytesToBase64(saltBytes),
    iterations,
  };
}

export async function createEncryptedVault(
  payload: VaultPayload,
  masterPassword: string
): Promise<{ envelope: EncryptedEnvelope; session: DerivedSessionKey }> {
  const saltBuffer = new ArrayBuffer(16);
  const saltBytes = new Uint8Array(saltBuffer);
  crypto.getRandomValues(saltBytes);
  const session = await deriveVaultSession(masterPassword, saltBytes, PBKDF2_ITERATIONS);
  const envelope = await encryptWithSessionKey(payload, session);
  return { envelope, session };
}

export async function encryptWithSessionKey(
  payload: VaultPayload,
  session: DerivedSessionKey
): Promise<EncryptedEnvelope> {
  const ivBuffer = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuffer);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    session.key,
    encoded
  );

  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: session.iterations,
    salt: session.salt,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptEnvelopeWithSession(
  envelope: EncryptedEnvelope,
  session: DerivedSessionKey
): Promise<VaultPayload> {
  if (!envelope || envelope.v !== 1 || envelope.kdf !== 'PBKDF2-SHA256') {
    throw new Error('Unsupported or corrupted vault format.');
  }

  const ivBytes = base64ToBytes(envelope.iv);
  const ctBytes = base64ToBytes(envelope.ct);

  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes },
      session.key,
      ctBytes
    );
  } catch {
    throw new Error('Incorrect master password or corrupted ciphertext.');
  }

  const text = new TextDecoder().decode(plainBuffer);
  const payload = JSON.parse(text) as VaultPayload;
  if (!payload || !Array.isArray(payload.vaults) || !Array.isArray(payload.items)) {
    throw new Error('Vault data failed integrity validation.');
  }
  return payload;
}

export async function decryptEnvelope(
  envelope: EncryptedEnvelope,
  masterPassword: string
): Promise<{ payload: VaultPayload; session: DerivedSessionKey }> {
  if (!envelope || envelope.v !== 1 || envelope.kdf !== 'PBKDF2-SHA256') {
    throw new Error('Unsupported or corrupted vault format.');
  }
  const saltBytes = base64ToBytes(envelope.salt);
  const session = await deriveVaultSession(
    masterPassword,
    saltBytes,
    envelope.iterations || PBKDF2_ITERATIONS
  );
  const payload = await decryptEnvelopeWithSession(envelope, session);
  return { payload, session };
}

/**
 * RFC 6238 TOTP generator using Web Crypto HMAC-SHA1.
 */
function base32ToBytes(secret: string): Uint8Array<ArrayBuffer> {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (!cleaned) {
    throw new Error('Invalid Base32 secret.');
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  const buffer = new ArrayBuffer(out.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < out.length; i++) {
    bytes[i] = out[i];
  }
  return bytes;
}

export function extractTotpSecret(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase().startsWith('otpauth://')) {
    try {
      const parsed = new URL(trimmed);
      return (parsed.searchParams.get('secret') || '').replace(/\s+/g, '');
    } catch {
      return '';
    }
  }
  return trimmed.replace(/\s+/g, '');
}

export async function generateTotpCode(
  rawSecret: string,
  period: number = 30,
  digits: number = 6,
  timestampMs: number = Date.now()
): Promise<{ code: string; remaining: number; period: number }> {
  const secret = extractTotpSecret(rawSecret);
  const keyBytes = base32ToBytes(secret);
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const epochSec = Math.floor(timestampMs / 1000);
  const counter = Math.floor(epochSec / period);
  const remaining = period - (epochSec % period);

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const signature = await crypto.subtle.sign('HMAC', key, counterBuf);
  const hmac = new Uint8Array(signature);
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = Math.pow(10, digits);
  const code = (binCode % mod).toString().padStart(digits, '0');
  return { code, remaining, period };
}

export function createId(prefix: string = 'id'): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}
