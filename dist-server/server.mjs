// server.ts
import "dotenv/config";
import express from "express";
import fs2 from "fs";
import path2 from "path";

// server/db.ts
import Database from "better-sqlite3";
import crypto from "crypto";
import fs from "fs";
import path from "path";
var DEFAULT_VAULT_ID = "default";
var MAX_BACKUPS = 15;
function resolveDatabasePath() {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), "data", "keystone.db");
}
function hashAuthKey(authKey) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(authKey, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyAuthKey(authKey, storedVerifier) {
  const parts = storedVerifier.split(":");
  if (parts.length !== 2) return false;
  const [salt, storedHex] = parts;
  if (!salt || !storedHex) return false;
  try {
    const derived = crypto.scryptSync(authKey, salt, 64);
    const stored = Buffer.from(storedHex, "hex");
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}
function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
function createDatabase(dbPath = resolveDatabasePath()) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  let db2;
  try {
    db2 = new Database(dbPath);
  } catch (err) {
    const uid = typeof process.getuid === "function" ? process.getuid() : "unknown";
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Unable to open SQLite database at "${dbPath}" (running as uid=${uid}): ${message}. Ensure the directory exists and is writable.`
    );
  }
  db2.pragma("journal_mode = WAL");
  db2.pragma("foreign_keys = ON");
  db2.pragma("busy_timeout = 5000");
  db2.exec(`
    CREATE TABLE IF NOT EXISTS vault_store (
      id TEXT PRIMARY KEY,
      kdf TEXT NOT NULL,
      iterations INTEGER NOT NULL,
      salt TEXT NOT NULL,
      iv TEXT NOT NULL,
      ct TEXT NOT NULL,
      auth_verifier TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      hint TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_unlocked_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vault_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vault_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      reason TEXT NOT NULL,
      kdf TEXT NOT NULL,
      iterations INTEGER NOT NULL,
      salt TEXT NOT NULL,
      iv TEXT NOT NULL,
      ct TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (vault_id) REFERENCES vault_store(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_vault_backups_vault_created
      ON vault_backups (vault_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      vault_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (vault_id) REFERENCES vault_store(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires
      ON sessions (expires_at);
  `);
  return db2;
}
var VaultRepository = class {
  constructor(db2) {
    this.db = db2;
    this.stmts = {
      getVault: db2.prepare(
        `SELECT * FROM vault_store WHERE id = ?`
      ),
      getVaultStatus: db2.prepare(
        `SELECT id, kdf, iterations, salt, revision, hint, created_at, updated_at, last_unlocked_at
         FROM vault_store WHERE id = ?`
      ),
      insertVault: db2.prepare(`
        INSERT INTO vault_store
          (id, kdf, iterations, salt, iv, ct, auth_verifier, revision, hint, created_at, updated_at, last_unlocked_at)
        VALUES
          (@id, @kdf, @iterations, @salt, @iv, @ct, @auth_verifier, 1, @hint, @now, @now, @now)
      `),
      updateVaultContent: db2.prepare(`
        UPDATE vault_store
        SET iv = @iv, ct = @ct, revision = revision + 1, updated_at = @now
        WHERE id = @id AND revision = @expectedRevision
      `),
      updateVaultContentForce: db2.prepare(`
        UPDATE vault_store
        SET iv = @iv, ct = @ct, revision = revision + 1, updated_at = @now
        WHERE id = @id
      `),
      rotateVaultKey: db2.prepare(`
        UPDATE vault_store
        SET kdf = @kdf,
            iterations = @iterations,
            salt = @salt,
            iv = @iv,
            ct = @ct,
            auth_verifier = @auth_verifier,
            hint = @hint,
            revision = revision + 1,
            updated_at = @now
        WHERE id = @id
      `),
      touchUnlocked: db2.prepare(`
        UPDATE vault_store SET last_unlocked_at = ? WHERE id = ?
      `),
      deleteVault: db2.prepare(`DELETE FROM vault_store WHERE id = ?`),
      insertBackup: db2.prepare(`
        INSERT INTO vault_backups
          (vault_id, revision, reason, kdf, iterations, salt, iv, ct, created_at)
        VALUES
          (@vault_id, @revision, @reason, @kdf, @iterations, @salt, @iv, @ct, @now)
      `),
      listBackups: db2.prepare(`
        SELECT id, revision, reason, created_at, kdf, iterations, length(ct) AS size_bytes
        FROM vault_backups
        WHERE vault_id = ?
        ORDER BY id DESC
        LIMIT 25
      `),
      getBackup: db2.prepare(`
        SELECT * FROM vault_backups WHERE id = ? AND vault_id = ?
      `),
      pruneBackups: db2.prepare(`
        DELETE FROM vault_backups
        WHERE vault_id = ?
          AND id NOT IN (
            SELECT id FROM vault_backups WHERE vault_id = ? ORDER BY id DESC LIMIT ?
          )
      `),
      insertSession: db2.prepare(`
        INSERT INTO sessions (token_hash, vault_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `),
      getSession: db2.prepare(`
        SELECT * FROM sessions WHERE token_hash = ?
      `),
      deleteSession: db2.prepare(`DELETE FROM sessions WHERE token_hash = ?`),
      deleteAllSessionsForVault: db2.prepare(`DELETE FROM sessions WHERE vault_id = ?`),
      pruneExpiredSessions: db2.prepare(`DELETE FROM sessions WHERE expires_at <= ?`),
      ping: db2.prepare(`SELECT 1 AS ok`),
      countBackups: db2.prepare(
        `SELECT COUNT(*) AS cnt FROM vault_backups WHERE vault_id = ?`
      )
    };
  }
  healthCheck() {
    const res = this.stmts.ping.get();
    const backups = this.stmts.countBackups.get(DEFAULT_VAULT_ID);
    return {
      ok: res?.ok === 1,
      backupCount: backups?.cnt ?? 0
    };
  }
  getStatus() {
    const row = this.stmts.getVaultStatus.get(DEFAULT_VAULT_ID);
    if (!row) {
      return { initialized: false };
    }
    const backups = this.stmts.countBackups.get(DEFAULT_VAULT_ID);
    return {
      initialized: true,
      kdf: row.kdf,
      iterations: row.iterations,
      salt: row.salt,
      revision: row.revision,
      hint: row.hint || void 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastUnlockedAt: row.last_unlocked_at,
      backupCount: backups?.cnt ?? 0
    };
  }
  getVault() {
    return this.stmts.getVault.get(DEFAULT_VAULT_ID);
  }
  setupVault(params) {
    const tx = this.db.transaction(() => {
      const existing = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      if (existing) {
        return { created: false };
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const verifier = hashAuthKey(params.authKey);
      this.stmts.insertVault.run({
        id: DEFAULT_VAULT_ID,
        kdf: params.kdf,
        iterations: params.iterations,
        salt: params.salt,
        iv: params.iv,
        ct: params.ct,
        auth_verifier: verifier,
        hint: params.hint ? params.hint.slice(0, 120) : null,
        now
      });
      const created = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      return { created: true, vault: created };
    });
    return tx();
  }
  updateVault(params) {
    const tx = this.db.transaction(() => {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      if (typeof params.expectedRevision === "number") {
        const result = this.stmts.updateVaultContent.run({
          id: DEFAULT_VAULT_ID,
          iv: params.iv,
          ct: params.ct,
          expectedRevision: params.expectedRevision,
          now
        });
        if (result.changes === 0) {
          return { conflict: true };
        }
      } else {
        this.stmts.updateVaultContentForce.run({
          id: DEFAULT_VAULT_ID,
          iv: params.iv,
          ct: params.ct,
          now
        });
      }
      return {
        conflict: false,
        vault: this.stmts.getVault.get(DEFAULT_VAULT_ID)
      };
    });
    return tx();
  }
  createSnapshot(reason) {
    const tx = this.db.transaction(() => {
      const current = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      if (!current) return null;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const info = this.stmts.insertBackup.run({
        vault_id: current.id,
        revision: current.revision,
        reason: reason.slice(0, 64),
        kdf: current.kdf,
        iterations: current.iterations,
        salt: current.salt,
        iv: current.iv,
        ct: current.ct,
        now
      });
      this.stmts.pruneBackups.run(current.id, current.id, MAX_BACKUPS);
      return this.stmts.getBackup.get(Number(info.lastInsertRowid), current.id) || null;
    });
    return tx();
  }
  listBackups() {
    return this.stmts.listBackups.all(DEFAULT_VAULT_ID).map((b) => ({
      id: b.id,
      revision: b.revision,
      reason: b.reason,
      kdf: b.kdf,
      iterations: b.iterations,
      sizeBytes: b.size_bytes,
      createdAt: b.created_at
    }));
  }
  getBackup(backupId) {
    return this.stmts.getBackup.get(backupId, DEFAULT_VAULT_ID);
  }
  rotateKey(params) {
    const tx = this.db.transaction(() => {
      const current = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      if (!current) return void 0;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      this.stmts.insertBackup.run({
        vault_id: current.id,
        revision: current.revision,
        reason: "Before master password change",
        kdf: current.kdf,
        iterations: current.iterations,
        salt: current.salt,
        iv: current.iv,
        ct: current.ct,
        now
      });
      this.stmts.pruneBackups.run(current.id, current.id, MAX_BACKUPS);
      this.stmts.rotateVaultKey.run({
        id: DEFAULT_VAULT_ID,
        kdf: params.kdf,
        iterations: params.iterations,
        salt: params.salt,
        iv: params.iv,
        ct: params.ct,
        auth_verifier: hashAuthKey(params.newAuthKey),
        hint: params.hint ? params.hint.slice(0, 120) : null,
        now
      });
      return this.stmts.getVault.get(DEFAULT_VAULT_ID);
    });
    return tx();
  }
  touchUnlocked() {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.stmts.touchUnlocked.run(now, DEFAULT_VAULT_ID);
    return now;
  }
  deleteVault() {
    this.stmts.deleteVault.run(DEFAULT_VAULT_ID);
  }
  createSession(ttlHours = 12) {
    const now = Date.now();
    this.stmts.pruneExpiredSessions.run(now);
    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = now + ttlHours * 60 * 60 * 1e3;
    this.stmts.insertSession.run(hashSessionToken(token), DEFAULT_VAULT_ID, now, expiresAt);
    return { token, expiresAt };
  }
  validateSession(token) {
    const now = Date.now();
    const row = this.stmts.getSession.get(hashSessionToken(token));
    if (!row) return false;
    if (row.expires_at <= now) {
      this.stmts.deleteSession.run(row.token_hash);
      return false;
    }
    return true;
  }
  revokeSession(token) {
    this.stmts.deleteSession.run(hashSessionToken(token));
  }
  revokeAllOtherSessions(keepToken) {
    const keepHash = hashSessionToken(keepToken);
    this.db.prepare(`DELETE FROM sessions WHERE vault_id = ? AND token_hash != ?`).run(DEFAULT_VAULT_ID, keepHash);
  }
  revokeAllSessions() {
    this.stmts.deleteAllSessionsForVault.run(DEFAULT_VAULT_ID);
  }
};

// server.ts
var PORT = Number(process.env.PORT || 3e3);
var HOST = "0.0.0.0";
var NODE_ENV = process.env.NODE_ENV || "development";
var SESSION_TTL_HOURS = Math.max(1, Math.min(168, Number(process.env.SESSION_TTL_HOURS || 12)));
var DB_PATH = resolveDatabasePath();
var db = createDatabase(DB_PATH);
var repo = new VaultRepository(db);
var unlockAttempts = /* @__PURE__ */ new Map();
var UNLOCK_WINDOW_MS = 15 * 60 * 1e3;
var UNLOCK_MAX_ATTEMPTS = 15;
function checkRateLimit(key) {
  const now = Date.now();
  const bucket = unlockAttempts.get(key);
  if (!bucket || bucket.resetAt <= now) {
    unlockAttempts.set(key, { count: 1, resetAt: now + UNLOCK_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= UNLOCK_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1e3))
    };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}
function resetRateLimit(key) {
  unlockAttempts.delete(key);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of unlockAttempts.entries()) {
    if (v.resetAt <= now) unlockAttempts.delete(k);
  }
}, 5 * 60 * 1e3).unref();
var BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
function isValidBase64(val, minLen = 8, maxLen = 4e6) {
  return typeof val === "string" && val.length >= minLen && val.length <= maxLen && BASE64_REGEX.test(val);
}
function isValidAuthKey(val) {
  return typeof val === "string" && val.length >= 32 && val.length <= 256;
}
function isValidIterations(val) {
  return typeof val === "number" && Number.isInteger(val) && val >= 1e5 && val <= 2e6;
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length >= 16 ? token : null;
}
function requireSession(req, res, next) {
  const token = extractBearerToken(req);
  if (!token || !repo.validateSession(token)) {
    res.status(401).json({ error: "Vault is locked or session expired." });
    return;
  }
  req.sessionToken = token;
  next();
}
function formatVaultResponse(row) {
  return {
    envelope: {
      v: 1,
      kdf: "PBKDF2-SHA256",
      iterations: row.iterations,
      salt: row.salt,
      iv: row.iv,
      ct: row.ct,
      updatedAt: row.updated_at
    },
    revision: row.revision,
    hint: row.hint || void 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUnlockedAt: row.last_unlocked_at
  };
}
async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.use(express.json({ limit: "5mb" }));
  app.get("/api/health", (_req, res) => {
    try {
      const check = repo.healthCheck();
      if (!check.ok) {
        res.status(503).json({ ok: false, database: "sqlite" });
        return;
      }
      res.json({
        ok: true,
        database: "sqlite",
        status: "healthy"
      });
    } catch {
      res.status(503).json({ ok: false, database: "sqlite" });
    }
  });
  app.get("/api/vault/status", (_req, res) => {
    const status = repo.getStatus();
    res.json({
      ...status,
      storage: "sqlite"
    });
  });
  app.post("/api/vault/setup", (req, res) => {
    const { envelope, authKey, hint } = req.body ?? {};
    if (!envelope || envelope.v !== 1 || envelope.kdf !== "PBKDF2-SHA256" || !isValidIterations(envelope.iterations) || !isValidBase64(envelope.salt, 16, 128) || !isValidBase64(envelope.iv, 12, 64) || !isValidBase64(envelope.ct, 16, 4e6) || !isValidAuthKey(authKey)) {
      res.status(400).json({ error: "Invalid encrypted vault payload." });
      return;
    }
    const cleanHint = typeof hint === "string" ? hint.trim().slice(0, 120) : void 0;
    const result = repo.setupVault({
      kdf: "PBKDF2-SHA256",
      iterations: envelope.iterations,
      salt: envelope.salt,
      iv: envelope.iv,
      ct: envelope.ct,
      authKey,
      hint: cleanHint
    });
    if (!result.created || !result.vault) {
      res.status(409).json({ error: "A vault is already initialized on this server." });
      return;
    }
    const { token, expiresAt } = repo.createSession(SESSION_TTL_HOURS);
    res.status(201).json({
      token,
      expiresAt,
      ...formatVaultResponse(result.vault)
    });
  });
  app.post("/api/vault/unlock", (req, res) => {
    const rateKey = `unlock:${req.ip || "unknown"}`;
    const limit = checkRateLimit(rateKey);
    if (!limit.allowed) {
      res.setHeader("Retry-After", String(limit.retryAfterSec));
      res.status(429).json({
        error: `Too many unlock attempts. Try again in ${limit.retryAfterSec} seconds.`
      });
      return;
    }
    const { authKey } = req.body ?? {};
    if (!isValidAuthKey(authKey)) {
      res.status(400).json({ error: "Invalid unlock credentials." });
      return;
    }
    const vault = repo.getVault();
    if (!vault) {
      res.status(404).json({ error: "No vault exists on this server yet." });
      return;
    }
    if (!verifyAuthKey(authKey, vault.auth_verifier)) {
      res.status(401).json({ error: "Incorrect master password." });
      return;
    }
    resetRateLimit(rateKey);
    const unlockedAt = repo.touchUnlocked();
    const { token, expiresAt } = repo.createSession(SESSION_TTL_HOURS);
    res.json({
      token,
      expiresAt,
      ...formatVaultResponse({ ...vault, last_unlocked_at: unlockedAt })
    });
  });
  app.get("/api/vault", requireSession, (_req, res) => {
    const vault = repo.getVault();
    if (!vault) {
      res.status(404).json({ error: "Vault not found." });
      return;
    }
    res.json(formatVaultResponse(vault));
  });
  app.put("/api/vault", requireSession, (req, res) => {
    const { iv, ct, expectedRevision } = req.body ?? {};
    if (!isValidBase64(iv, 12, 64) || !isValidBase64(ct, 16, 4e6)) {
      res.status(400).json({ error: "Invalid encrypted vault data." });
      return;
    }
    if (expectedRevision !== void 0 && (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 1)) {
      res.status(400).json({ error: "Invalid revision number." });
      return;
    }
    const result = repo.updateVault({ iv, ct, expectedRevision });
    if (result.conflict || !result.vault) {
      res.status(409).json({
        error: "Vault was updated in another tab or device. Reload and unlock to sync."
      });
      return;
    }
    res.json({
      revision: result.vault.revision,
      updatedAt: result.vault.updated_at
    });
  });
  app.post("/api/vault/rotate-key", requireSession, (req, res) => {
    const { currentAuthKey, newAuthKey, envelope, hint } = req.body ?? {};
    if (!isValidAuthKey(currentAuthKey) || !isValidAuthKey(newAuthKey) || !envelope || envelope.v !== 1 || envelope.kdf !== "PBKDF2-SHA256" || !isValidIterations(envelope.iterations) || !isValidBase64(envelope.salt, 16, 128) || !isValidBase64(envelope.iv, 12, 64) || !isValidBase64(envelope.ct, 16, 4e6)) {
      res.status(400).json({ error: "Invalid key rotation payload." });
      return;
    }
    const existing = repo.getVault();
    if (!existing) {
      res.status(404).json({ error: "Vault not found." });
      return;
    }
    if (!verifyAuthKey(currentAuthKey, existing.auth_verifier)) {
      res.status(401).json({ error: "Current master password is incorrect." });
      return;
    }
    const cleanHint = typeof hint === "string" ? hint.trim().slice(0, 120) : existing.hint || void 0;
    const updated = repo.rotateKey({
      kdf: "PBKDF2-SHA256",
      iterations: envelope.iterations,
      salt: envelope.salt,
      iv: envelope.iv,
      ct: envelope.ct,
      newAuthKey,
      hint: cleanHint
    });
    if (!updated) {
      res.status(500).json({ error: "Failed to rotate master key." });
      return;
    }
    if (req.sessionToken) {
      repo.revokeAllOtherSessions(req.sessionToken);
    }
    res.json({
      ...formatVaultResponse(updated),
      backupCount: repo.listBackups().length
    });
  });
  app.post("/api/vault/lock", (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      repo.revokeSession(token);
    }
    res.json({ ok: true });
  });
  app.get("/api/vault/backups", requireSession, (_req, res) => {
    res.json({ backups: repo.listBackups() });
  });
  app.post("/api/vault/backups", requireSession, (req, res) => {
    const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim().slice(0, 64) : "Manual snapshot";
    const created = repo.createSnapshot(reason);
    if (!created) {
      res.status(404).json({ error: "Vault not found." });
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
        createdAt: created.created_at
      }
    });
  });
  app.get("/api/vault/backups/:id", requireSession, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid backup ID." });
      return;
    }
    const backup = repo.getBackup(id);
    if (!backup) {
      res.status(404).json({ error: "Snapshot not found." });
      return;
    }
    res.json({
      v: 1,
      kdf: backup.kdf,
      iterations: backup.iterations,
      salt: backup.salt,
      iv: backup.iv,
      ct: backup.ct,
      updatedAt: backup.created_at
    });
  });
  app.delete("/api/vault", requireSession, (req, res) => {
    const { authKey } = req.body ?? {};
    if (!isValidAuthKey(authKey)) {
      res.status(400).json({ error: "Master password verification required." });
      return;
    }
    const vault = repo.getVault();
    if (!vault) {
      res.status(404).json({ error: "Vault not found." });
      return;
    }
    if (!verifyAuthKey(authKey, vault.auth_verifier)) {
      res.status(401).json({ error: "Incorrect master password." });
      return;
    }
    repo.revokeAllSessions();
    repo.deleteVault();
    res.json({ ok: true });
  });
  app.use("/api/*", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });
  if (NODE_ENV === "production") {
    const distDir = path2.resolve(process.cwd(), "dist");
    const indexPath = path2.join(distDir, "index.html");
    app.use(express.static(distDir, { index: false }));
    app.get("*", (_req, res) => {
      if (fs2.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(503).send("Application build missing. Run npm run build.");
      }
    });
  } else {
    if (process.env.ENABLE_HMR !== "true") {
      process.env.DISABLE_HMR = "true";
    }
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.ENABLE_HMR === "true",
        ws: process.env.ENABLE_HMR === "true" ? void 0 : false
      },
      appType: "spa"
    });
    if (process.env.ENABLE_HMR !== "true") {
      app.get("/@vite/client", (_req, res) => {
        res.type("application/javascript").send(`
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
  app.use((err, _req, res, _next) => {
    if (err.type === "entity.too.large") {
      res.status(413).json({ error: "Payload too large." });
      return;
    }
    if (NODE_ENV !== "production") {
      console.error("Server error:", err.message);
    }
    res.status(500).json({ error: "Internal server error." });
  });
  const server = app.listen(PORT, HOST, () => {
    console.log(`Keystone server listening on http://${HOST}:${PORT} (db: ${DB_PATH})`);
  });
  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5e3).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
startServer().catch((err) => {
  console.error("Failed to start Keystone server:", err);
  process.exit(1);
});
