import { gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { EncryptedEnvelope, VaultPayload } from '../types/vault';

export const PBKDF2_ITERATIONS = 310000;

function hasSubtleCrypto(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined'
  );
}

function getRandomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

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
  key: CryptoKey | null;
  rawKey: Uint8Array | null;
  authKey: string;
  salt: string;
  iterations: number;
}

export function clearSessionKey(session: DerivedSessionKey | null): void {
  if (session?.rawKey) {
    session.rawKey.fill(0);
    session.rawKey = null;
  }
}

/**
 * Derives two independent 256-bit values from the master password + salt:
 *  - bytes[0..31]: AES-256-GCM encryption key (kept strictly in browser memory)
 *  - bytes[32..63]: hashed with SHA-256 to produce the server auth verifier key
 *
 * Uses native Web Crypto API in secure contexts (HTTPS / localhost) and falls
 * back to byte-for-byte compatible @noble/ciphers + @noble/hashes on plain HTTP.
 */
export async function deriveVaultSession(
  masterPassword: string,
  saltBytes: Uint8Array<ArrayBuffer>,
  iterations: number = PBKDF2_ITERATIONS
): Promise<DerivedSessionKey> {
  const encoder = new TextEncoder();
  const pwBytes = encoder.encode(masterPassword);

  if (hasSubtleCrypto()) {
    const subtle = globalThis.crypto.subtle;
    const baseKey = await subtle.importKey(
      'raw',
      pwBytes,
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );

    const bits = await subtle.deriveBits(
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

    const encKey = await subtle.importKey(
      'raw',
      encKeyBytes,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    const authHashBuf = await subtle.digest('SHA-256', authSeedBytes);
    const authKey = bytesToBase64(new Uint8Array(authHashBuf));

    encKeyBytes.fill(0);
    authSeedBytes.fill(0);
    full.fill(0);

    return {
      key: encKey,
      rawKey: null,
      authKey,
      salt: bytesToBase64(saltBytes),
      iterations,
    };
  }

  // Plain HTTP fallback (non-secure context where crypto.subtle is unavailable)
  const full = await pbkdf2Async(sha256, pwBytes, saltBytes, {
    c: iterations,
    dkLen: 64,
  });
  const encKeyBytes = full.slice(0, 32);
  const authSeedBytes = full.slice(32, 64);
  const authKey = bytesToBase64(sha256(authSeedBytes));

  authSeedBytes.fill(0);
  full.fill(0);

  return {
    key: null,
    rawKey: encKeyBytes,
    authKey,
    salt: bytesToBase64(saltBytes),
    iterations,
  };
}

export async function createEncryptedVault(
  payload: VaultPayload,
  masterPassword: string
): Promise<{ envelope: EncryptedEnvelope; session: DerivedSessionKey }> {
  const saltBytes = getRandomBytes(16);
  const session = await deriveVaultSession(masterPassword, saltBytes, PBKDF2_ITERATIONS);
  const envelope = await encryptWithSessionKey(payload, session);
  return { envelope, session };
}

export async function encryptWithSessionKey(
  payload: VaultPayload,
  session: DerivedSessionKey
): Promise<EncryptedEnvelope> {
  const iv = getRandomBytes(12);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  let cipherBytes: Uint8Array;

  if (session.key && hasSubtleCrypto()) {
    const cipherBuffer = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      session.key,
      encoded
    );
    cipherBytes = new Uint8Array(cipherBuffer);
  } else if (session.rawKey) {
    cipherBytes = gcm(session.rawKey, iv).encrypt(encoded);
  } else {
    throw new Error('Vault encryption session is unavailable. Please unlock again.');
  }

  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: session.iterations,
    salt: session.salt,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(cipherBytes),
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

  let plainBytes: Uint8Array;
  try {
    if (session.key && hasSubtleCrypto()) {
      const plainBuffer = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes },
        session.key,
        ctBytes
      );
      plainBytes = new Uint8Array(plainBuffer);
    } else if (session.rawKey) {
      plainBytes = gcm(session.rawKey, ivBytes).decrypt(ctBytes);
    } else {
      throw new Error('No active decryption key.');
    }
  } catch {
    throw new Error('Incorrect master password or corrupted ciphertext.');
  }

  const text = new TextDecoder().decode(plainBytes);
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
 * RFC 6238 TOTP generator using Web Crypto HMAC-SHA1 (or @noble/hashes fallback on HTTP).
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

  const epochSec = Math.floor(timestampMs / 1000);
  const counter = Math.floor(epochSec / period);
  const remaining = period - (epochSec % period);

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  let hmacBytes: Uint8Array;
  if (hasSubtleCrypto()) {
    const subtle = globalThis.crypto.subtle;
    const key = await subtle.importKey(
      'raw',
      keyBytes,
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );
    const signature = await subtle.sign('HMAC', key, counterBuf);
    hmacBytes = new Uint8Array(signature);
  } else {
    hmacBytes = hmac(sha1, keyBytes, new Uint8Array(counterBuf));
  }

  const offset = hmacBytes[hmacBytes.length - 1] & 0x0f;
  const binCode =
    ((hmacBytes[offset] & 0x7f) << 24) |
    ((hmacBytes[offset + 1] & 0xff) << 16) |
    ((hmacBytes[offset + 2] & 0xff) << 8) |
    (hmacBytes[offset + 3] & 0xff);

  const mod = Math.pow(10, digits);
  const code = (binCode % mod).toString().padStart(digits, '0');
  return { code, remaining, period };
}

export function createId(prefix: string = 'id'): string {
  const bytes = getRandomBytes(10);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}
