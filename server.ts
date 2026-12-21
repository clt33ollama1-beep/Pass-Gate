import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  createDatabase,
  resolveDatabasePath,
  VaultRepository,
  verifyAuthKey,
} from './server/db.ts';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const NODE_ENV = process.env.NODE_ENV || 'development';
const SESSION_TTL_HOURS = Math.max(1, Math.min(168, Number(process.env.SESSION_TTL_HOURS || 12)));
const DB_PATH = resolveDatabasePath();

const db = createDatabase(DB_PATH);
const repo = new VaultRepository(db);

// Simple in-memory rate limiter for authentication attempts
interface RateBucket {
  count: number;
  resetAt: number;
}
const unlockAttempts = new Map<string, RateBucket>();
const UNLOCK_WINDOW_MS = 15 * 60 * 1000;
const UNLOCK_MAX_ATTEMPTS = 15;

function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = unlockAttempts.get(key);
  if (!bucket || bucket.resetAt <= now) {
    unlockAttempts.set(key, { count: 1, resetAt: now + UNLOCK_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= UNLOCK_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function resetRateLimit(key: string): void {
  unlockAttempts.delete(key);
}

// Periodically clean up stale rate-limit buckets
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of unlockAttempts.entries()) {
    if (v.resetAt <= now) unlockAttempts.delete(k);
  }
}, 5 * 60 * 1000).unref();

const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

function isValidBase64(val: unknown, minLen: number = 8, maxLen: number = 4_000_000): val is string {
  return (
    typeof val === 'string' &&
    val.length >= minLen &&
    val.length <= maxLen &&
    BASE64_REGEX.test(val)
  );
}

function isValidAuthKey(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 32 && val.length <= 256;
}

function isValidIterations(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 100_000 && val <= 2_000_000;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 16 ? token : null;
}

interface AuthedRequest extends Request {
  sessionToken?: string;
}

function requireSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !repo.validateSession(token)) {
    res.status(401).json({ error: 'Vault is locked or session expired.' });
    return;
  }
  req.sessionToken = token;
  next();
}

function formatVaultResponse(row: NonNullable<ReturnType<VaultRepository['getVault']>>) {
  return {
    envelope: {
      v: 1 as const,
      kdf: 'PBKDF2-SHA256' as const,
      iterations: row.iterations,
      salt: row.salt,
      iv: row.iv,
      ct: row.ct,
      updatedAt: row.updated_at,
    },
    revision: row.revision,
    hint: row.hint || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUnlockedAt: row.last_unlocked_at,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (frame-compatible for preview iframes; no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Public health endpoint for Docker HEALTHCHECK
  app.get('/api/health', (_req, res) => {
    try {
      const check = repo.healthCheck();
      if (!check.ok) {
        res.status(503).json({ ok: false, database: 'sqlite' });
        return;
      }
      res.json({
        ok: true,
        database: 'sqlite',
        status: 'healthy',
      });
    } catch {
      res.status(503).json({ ok: false, database: 'sqlite' });
    }
  });

  // Public vault status (never exposes ciphertext, verifier, or vault contents)
  app.get('/api/vault/status', (_req, res) => {
    const status = repo.getStatus();
    res.json({
      ...status,
      storage: 'sqlite',
    });
  });

  // First-run atomic vault initialization
  app.post('/api/vault/setup', (req, res) => {
    const { envelope, authKey, hint } = req.body ?? {};
    if (
      !envelope ||
      envelope.v !== 1 ||
      envelope.kdf !== 'PBKDF2-SHA256' ||
      !isValidIterations(envelope.iterations) ||
      !isValidBase64(envelope.salt, 16, 128) ||
      !isValidBase64(envelope.iv, 12, 64) ||
      !isValidBase64(envelope.ct, 16, 4_000_000) ||
      !isValidAuthKey(authKey)
    ) {
      res.status(400).json({ error: 'Invalid encrypted vault payload.' });
      return;
    }

    const cleanHint = typeof hint === 'string' ? hint.trim().slice(0, 120) : undefined;
    const result = repo.setupVault({
      kdf: 'PBKDF2-SHA256',
      iterations: envelope.iterations,
      salt: envelope.salt,
      iv: envelope.iv,
      ct: envelope.ct,
      authKey,
      hint: cleanHint,
    });

    if (!result.created || !result.vault) {
      res.status(409).json({ error: 'A vault is already initialized on this server.' });
      return;
    }

    const { token, expiresAt } = repo.createSession(SESSION_TTL_HOURS);
    res.status(201).json({
      token,
      expiresAt,
      ...formatVaultResponse(result.vault),
    });
  });

  // Unlock vault by verifying scrypt-hashed client authKey
  app.post('/api/vault/unlock', (req, res) => {
    const rateKey = `unlock:${req.ip || 'unknown'}`;
    const limit = checkRateLimit(rateKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        error: `Too many unlock attempts. Try again in ${limit.retryAfterSec} seconds.`,
      });
      return;
    }

    const { authKey } = req.body ?? {};
    if (!isValidAuthKey(authKey)) {
      res.status(400).json({ error: 'Invalid unlock credentials.' });
      return;
    }

    const vault = repo.getVault();
    if (!vault) {
      res.status(404).json({ error: 'No vault exists on this server yet.' });
      return;
    }

    if (!verifyAuthKey(authKey, vault.auth_verifier)) {
      res.status(401).json({ error: 'Incorrect master password.' });
      return;
    }

    resetRateLimit(rateKey);
    const unlockedAt = repo.touchUnlocked();
    const { token, expiresAt } = repo.createSession(SESSION_TTL_HOURS);

    res.json({
      token,
      expiresAt,
      ...formatVaultResponse({ ...vault, last_unlocked_at: unlockedAt }),
    });
  });

  // Authenticated vault fetch
  app.get('/api/vault', requireSession, (_req, res) => {
    const vault = repo.getVault();
    if (!vault) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    res.json(formatVaultResponse(vault));
  });

  // Authenticated encrypted vault update (with optimistic revision check)
  app.put('/api/vault', requireSession, (req, res) => {
    const { iv, ct, expectedRevision } = req.body ?? {};
    if (!isValidBase64(iv, 12, 64) || !isValidBase64(ct, 16, 4_000_000)) {
      res.status(400).json({ error: 'Invalid encrypted vault data.' });
      return;
    }
    if (
      expectedRevision !== undefined &&
      (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) || expectedRevision < 1)
    ) {
      res.status(400).json({ error: 'Invalid revision number.' });
      return;
    }

    const result = repo.updateVault({ iv, ct, expectedRevision });
    if (result.conflict || !result.vault) {
      res.status(409).json({
        error: 'Vault was updated in another tab or device. Reload and unlock to sync.',
      });
      return;
    }

    res.json({
      revision: result.vault.revision,
      updatedAt: result.vault.updated_at,
    });
  });

  // Authenticated master password rotation (auto-creates encrypted backup snapshot first)
  app.post('/api/vault/rotate-key', requireSession, (req: AuthedRequest, res) => {
    const { currentAuthKey, newAuthKey, envelope, hint } = req.body ?? {};
    if (
      !isValidAuthKey(currentAuthKey) ||
      !isValidAuthKey(newAuthKey) ||
      !envelope ||
      envelope.v !== 1 ||
      envelope.kdf !== 'PBKDF2-SHA256' ||
      !isValidIterations(envelope.iterations) ||
      !isValidBase64(envelope.salt, 16, 128) ||
      !isValidBase64(envelope.iv, 12, 64) ||
      !isValidBase64(envelope.ct, 16, 4_000_000)
    ) {
      res.status(400).json({ error: 'Invalid key rotation payload.' });
      return;
    }

    const existing = repo.getVault();
    if (!existing) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    if (!verifyAuthKey(currentAuthKey, existing.auth_verifier)) {
      res.status(401).json({ error: 'Current master password is incorrect.' });
      return;
    }

    const cleanHint = typeof hint === 'string' ? hint.trim().slice(0, 120) : existing.hint || undefined;
    const updated = repo.rotateKey({
      kdf: 'PBKDF2-SHA256',
      iterations: envelope.iterations,
      salt: envelope.salt,
      iv: envelope.iv,
      ct: envelope.ct,
      newAuthKey,
      hint: cleanHint,
    });

    if (!updated) {
      res.status(500).json({ error: 'Failed to rotate master key.' });
      return;
    }

    if (req.sessionToken) {
      repo.revokeAllOtherSessions(req.sessionToken);
    }

    res.json({
      ...formatVaultResponse(updated),
      backupCount: repo.listBackups().length,
    });
  });

  // Lock (revoke current session token)
  app.post('/api/vault/lock', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      repo.revokeSession(token);
    }
    res.json({ ok: true });
  });

  // List encrypted SQLite snapshots
  app.get('/api/vault/backups', requireSession, (_req, res) => {
    res.json({ backups: repo.listBackups() });
  });

  // Create an encrypted snapshot in SQLite
  app.post('/api/vault/backups', requireSession, (req, res) => {
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 64)
        : 'Manual snapshot';
    const created = repo.createSnapshot(reason);
    if (!created) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    res.status(201).json({
      backup: {
        id: created.id,
        revision: created.revision,
        reason: created.reason,
        kdf: created.kdf,
        iterations: created.iterations,
        sizeBytes: created.ct.length,
        createdAt: created.created_at,
      },
    });
  });

  // Download an encrypted snapshot envelope
  app.get('/api/vault/backups/:id', requireSession, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid backup ID.' });
      return;
    }
    const backup = repo.getBackup(id);
    if (!backup) {
      res.status(404).json({ error: 'Snapshot not found.' });
      return;
    }
    res.json({
      v: 1,
      kdf: backup.kdf,
      iterations: backup.iterations,
      salt: backup.salt,
      iv: backup.iv,
      ct: backup.ct,
      updatedAt: backup.created_at,
    });
  });

  // Delete vault (requires valid session AND master password verification)
  app.delete('/api/vault', requireSession, (req, res) => {
    const { authKey } = req.body ?? {};
    if (!isValidAuthKey(authKey)) {
      res.status(400).json({ error: 'Master password verification required.' });
      return;
    }
    const vault = repo.getVault();
    if (!vault) {
      res.status(404).json({ error: 'Vault not found.' });
      return;
    }
    if (!verifyAuthKey(authKey, vault.auth_verifier)) {
      res.status(401).json({ error: 'Incorrect master password.' });
      return;
    }
    repo.revokeAllSessions();
    repo.deleteVault();
    res.json({ ok: true });
  });

  // API 404 fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // Serve Vite dev middleware in development or compiled static dist in production
  if (NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(indexPath);
      } else {
        res.status(503).send('Application build missing. Run npm run build.');
      }
    });
  } else {
    if (process.env.ENABLE_HMR !== 'true') {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.ENABLE_HMR === 'true',
        ws: process.env.ENABLE_HMR === 'true' ? undefined : false,
      },
      appType: 'spa',
    });

    if (process.env.ENABLE_HMR !== 'true') {
      // Vite 8 injects /@vite/client with a fallback WebSocket port (24678) even when
      // hmr/ws are disabled in middlewareMode. Serve a WebSocket-free shim with style support.
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url + (url.includes('?') ? '&' : '?') + queryToInject;
}
export function createHotContext() {
  const hot = {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
  return hot;
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  }

  // Error handler preventing stack trace leaks
  app.use((err: Error & { type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.too.large') {
      res.status(413).json({ error: 'Payload too large.' });
      return;
    }
    if (NODE_ENV !== 'production') {
      console.error('Server error:', err.message);
    }
    res.status(500).json({ error: 'Internal server error.' });
  });

  const server = app.listen(PORT, HOST, () => {
    console.log(`Keystone server listening on http://${HOST}:${PORT} (db: ${DB_PATH})`);
  });

  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Keystone server:', err);
  process.exit(1);
});
