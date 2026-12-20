import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface VaultRow {
  id: string;
  kdf: string;
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
  auth_verifier: string;
  revision: number;
  hint: string | null;
  created_at: string;
  updated_at: string;
  last_unlocked_at: string;
}

export interface BackupRow {
  id: number;
  vault_id: string;
  revision: number;
  reason: string;
  kdf: string;
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
  created_at: string;
}

export interface SessionRow {
  token_hash: string;
  vault_id: string;
  created_at: number;
  expires_at: number;
}

const DEFAULT_VAULT_ID = 'default';
const MAX_BACKUPS = 15;

export function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'keystone.db');
}

export function hashAuthKey(authKey: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(authKey, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyAuthKey(authKey: string, storedVerifier: string): boolean {
  const parts = storedVerifier.split(':');
  if (parts.length !== 2) return false;
  const [salt, storedHex] = parts;
  if (!salt || !storedHex) return false;
  try {
    const derived = crypto.scryptSync(authKey, salt, 64);
    const stored = Buffer.from(storedHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createDatabase(dbPath: string = resolveDatabasePath()): Database.Database {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  let db: Database.Database;
  try {
    db = new Database(dbPath);
  } catch (err) {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 'unknown';
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Unable to open SQLite database at "${dbPath}" (running as uid=${uid}): ${message}. Ensure the directory exists and is writable.`
    );
  }
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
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

  return db;
}

export class VaultRepository {
  private readonly db: Database.Database;
  private readonly stmts;

  constructor(db: Database.Database) {
    this.db = db;
    this.stmts = {
      getVault: db.prepare<[string], VaultRow>(
        `SELECT * FROM vault_store WHERE id = ?`
      ),
      getVaultStatus: db.prepare<
        [string],
        Pick<
          VaultRow,
          'id' | 'kdf' | 'iterations' | 'salt' | 'revision' | 'hint' | 'created_at' | 'updated_at' | 'last_unlocked_at'
        >
      >(
        `SELECT id, kdf, iterations, salt, revision, hint, created_at, updated_at, last_unlocked_at
         FROM vault_store WHERE id = ?`
      ),
      insertVault: db.prepare(`
        INSERT INTO vault_store
          (id, kdf, iterations, salt, iv, ct, auth_verifier, revision, hint, created_at, updated_at, last_unlocked_at)
        VALUES
          (@id, @kdf, @iterations, @salt, @iv, @ct, @auth_verifier, 1, @hint, @now, @now, @now)
      `),
      updateVaultContent: db.prepare(`
        UPDATE vault_store
        SET iv = @iv, ct = @ct, revision = revision + 1, updated_at = @now
        WHERE id = @id AND revision = @expectedRevision
      `),
      updateVaultContentForce: db.prepare(`
        UPDATE vault_store
        SET iv = @iv, ct = @ct, revision = revision + 1, updated_at = @now
        WHERE id = @id
      `),
      rotateVaultKey: db.prepare(`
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
      touchUnlocked: db.prepare(`
        UPDATE vault_store SET last_unlocked_at = ? WHERE id = ?
      `),
      deleteVault: db.prepare(`DELETE FROM vault_store WHERE id = ?`),
      insertBackup: db.prepare(`
        INSERT INTO vault_backups
          (vault_id, revision, reason, kdf, iterations, salt, iv, ct, created_at)
        VALUES
          (@vault_id, @revision, @reason, @kdf, @iterations, @salt, @iv, @ct, @now)
      `),
      listBackups: db.prepare<
        [string],
        Pick<BackupRow, 'id' | 'revision' | 'reason' | 'created_at' | 'kdf' | 'iterations'> & {
          size_bytes: number;
        }
      >(`
        SELECT id, revision, reason, created_at, kdf, iterations, length(ct) AS size_bytes
        FROM vault_backups
        WHERE vault_id = ?
        ORDER BY id DESC
        LIMIT 25
      `),
      getBackup: db.prepare<[number, string], BackupRow>(`
        SELECT * FROM vault_backups WHERE id = ? AND vault_id = ?
      `),
      pruneBackups: db.prepare(`
        DELETE FROM vault_backups
        WHERE vault_id = ?
          AND id NOT IN (
            SELECT id FROM vault_backups WHERE vault_id = ? ORDER BY id DESC LIMIT ?
          )
      `),
      insertSession: db.prepare(`
        INSERT INTO sessions (token_hash, vault_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `),
      getSession: db.prepare<[string], SessionRow>(`
        SELECT * FROM sessions WHERE token_hash = ?
      `),
      deleteSession: db.prepare(`DELETE FROM sessions WHERE token_hash = ?`),
      deleteAllSessionsForVault: db.prepare(`DELETE FROM sessions WHERE vault_id = ?`),
      pruneExpiredSessions: db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`),
      ping: db.prepare<[], { ok: number }>(`SELECT 1 AS ok`),
      countBackups: db.prepare<[string], { cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM vault_backups WHERE vault_id = ?`
      ),
    };
  }

  healthCheck(): { ok: boolean; backupCount: number } {
    const res = this.stmts.ping.get();
    const backups = this.stmts.countBackups.get(DEFAULT_VAULT_ID);
    return {
      ok: res?.ok === 1,
      backupCount: backups?.cnt ?? 0,
    };
  }

  getStatus() {
    const row = this.stmts.getVaultStatus.get(DEFAULT_VAULT_ID);
    if (!row) {
      return { initialized: false as const };
    }
    const backups = this.stmts.countBackups.get(DEFAULT_VAULT_ID);
    return {
      initialized: true as const,
      kdf: row.kdf,
      iterations: row.iterations,
      salt: row.salt,
      revision: row.revision,
      hint: row.hint || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastUnlockedAt: row.last_unlocked_at,
      backupCount: backups?.cnt ?? 0,
    };
  }

  getVault(): VaultRow | undefined {
    return this.stmts.getVault.get(DEFAULT_VAULT_ID);
  }

  setupVault(params: {
    kdf: string;
    iterations: number;
    salt: string;
    iv: string;
    ct: string;
    authKey: string;
    hint?: string;
  }): { created: boolean; vault?: VaultRow } {
    const tx = this.db.transaction(() => {
      const existing = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      if (existing) {
        return { created: false as const };
      }
      const now = new Date().toISOString();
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
        now,
      });
      const created = this.stmts.getVault.get(DEFAULT_VAULT_ID)!;
      return { created: true as const, vault: created };
    });

    return tx();
  }

  updateVault(params: {
    iv: string;
    ct: string;
    expectedRevision?: number;
  }): { conflict: boolean; vault?: VaultRow } {
    const tx = this.db.transaction(() => {
      const now = new Date().toISOString();
      if (typeof params.expectedRevision === 'number') {
        const result = this.stmts.updateVaultContent.run({
          id: DEFAULT_VAULT_ID,
          iv: params.iv,
          ct: params.ct,
          expectedRevision: params.expectedRevision,
          now,
        });
        if (result.changes === 0) {
          return { conflict: true as const };
        }
      } else {
        this.stmts.updateVaultContentForce.run({
          id: DEFAULT_VAULT_ID,
          iv: params.iv,
          ct: params.ct,
          now,
        });
      }
      return {
        conflict: false as const,
        vault: this.stmts.getVault.get(DEFAULT_VAULT_ID),
      };
    });

    return tx();
  }

  createSnapshot(reason: string): BackupRow | null {
    const tx = this.db.transaction(() => {
      const current = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      if (!current) return null;
      const now = new Date().toISOString();
      const info = this.stmts.insertBackup.run({
        vault_id: current.id,
        revision: current.revision,
        reason: reason.slice(0, 64),
        kdf: current.kdf,
        iterations: current.iterations,
        salt: current.salt,
        iv: current.iv,
        ct: current.ct,
        now,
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
      createdAt: b.created_at,
    }));
  }

  getBackup(backupId: number): BackupRow | undefined {
    return this.stmts.getBackup.get(backupId, DEFAULT_VAULT_ID);
  }

  rotateKey(params: {
    kdf: string;
    iterations: number;
    salt: string;
    iv: string;
    ct: string;
    newAuthKey: string;
    hint?: string;
  }): VaultRow | undefined {
    const tx = this.db.transaction(() => {
      const current = this.stmts.getVault.get(DEFAULT_VAULT_ID);
      if (!current) return undefined;
      const now = new Date().toISOString();

      // Snapshot previous encrypted envelope before rotating keys
      this.stmts.insertBackup.run({
        vault_id: current.id,
        revision: current.revision,
        reason: 'Before master password change',
        kdf: current.kdf,
        iterations: current.iterations,
        salt: current.salt,
        iv: current.iv,
        ct: current.ct,
        now,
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
        now,
      });
      return this.stmts.getVault.get(DEFAULT_VAULT_ID);
    });
    return tx();
  }

  touchUnlocked(): string {
    const now = new Date().toISOString();
    this.stmts.touchUnlocked.run(now, DEFAULT_VAULT_ID);
    return now;
  }

  deleteVault(): void {
    this.stmts.deleteVault.run(DEFAULT_VAULT_ID);
  }

  createSession(ttlHours: number = 12): { token: string; expiresAt: number } {
    const now = Date.now();
    this.stmts.pruneExpiredSessions.run(now);
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + ttlHours * 60 * 60 * 1000;
    this.stmts.insertSession.run(hashSessionToken(token), DEFAULT_VAULT_ID, now, expiresAt);
    return { token, expiresAt };
  }

  validateSession(token: string): boolean {
    const now = Date.now();
    const row = this.stmts.getSession.get(hashSessionToken(token));
    if (!row) return false;
    if (row.expires_at <= now) {
      this.stmts.deleteSession.run(row.token_hash);
      return false;
    }
    return true;
  }

  revokeSession(token: string): void {
    this.stmts.deleteSession.run(hashSessionToken(token));
  }

  revokeAllOtherSessions(keepToken: string): void {
    const keepHash = hashSessionToken(keepToken);
    this.db
      .prepare(`DELETE FROM sessions WHERE vault_id = ? AND token_hash != ?`)
      .run(DEFAULT_VAULT_ID, keepHash);
  }

  revokeAllSessions(): void {
    this.stmts.deleteAllSessionsForVault.run(DEFAULT_VAULT_ID);
  }
}
