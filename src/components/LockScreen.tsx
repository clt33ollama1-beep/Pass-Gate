import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Database,
  Eye,
  EyeOff,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import {
  base64ToBytes,
  createEncryptedVault,
  decryptEnvelope,
  decryptEnvelopeWithSession,
  deriveVaultSession,
  DerivedSessionKey,
  PBKDF2_ITERATIONS,
} from '../lib/crypto';
import {
  ApiError,
  setupServerVault,
  unlockServerVault,
  VaultStatusResponse,
} from '../lib/api';
import { evaluatePasswordStrength } from '../lib/passwords';
import { createSampleVaultPayload } from '../lib/sampleData';
import { formatRelativeDate, ThemeMode } from '../lib/storage';
import { DEFAULT_SETTINGS, EncryptedEnvelope, VaultPayload } from '../types/vault';
import { KeystoneMark } from './Icons';

const BACKDROP_SRC = '/src/assets/images/vault_lock_backdrop_1797693035391.jpg';

export function LockScreen({
  status,
  theme,
  onToggleTheme,
  onRefreshStatus,
  onUnlocked,
}: {
  status: VaultStatusResponse;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onRefreshStatus: () => Promise<VaultStatusResponse | null>;
  onUnlocked: (params: {
    payload: VaultPayload;
    session: DerivedSessionKey;
    revision: number;
    hint?: string;
    updatedAt: string;
    lastUnlockedAt: string;
  }) => void;
}) {
  const [mode, setMode] = useState<'unlock' | 'setup' | 'restore'>(
    status.initialized ? 'unlock' : 'setup'
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hint, setHint] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [includeSamples, setIncludeSamples] = useState(true);
  const [restoreEnvelope, setRestoreEnvelope] = useState<EncryptedEnvelope | null>(null);
  const [restoreFileName, setRestoreFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const strength = evaluatePasswordStrength(password);

  // Keep form mode strictly aligned with server vault status (e.g. after delete/lock/other tab)
  useEffect(() => {
    setMode(status.initialized ? 'unlock' : 'setup');
    setPassword('');
    setConfirmPassword('');
    setHint('');
    setShowHint(false);
    setShowPassword(false);
    setError('');
  }, [status.initialized, status.salt]);

  const triggerShake = () => {
    setShake(true);
    window.setTimeout(() => setShake(false), 360);
  };

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || !status.salt) {
      setError('Enter your master password.');
      triggerShake();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const saltBytes = base64ToBytes(status.salt);
      const session = await deriveVaultSession(
        password,
        saltBytes,
        status.iterations || PBKDF2_ITERATIONS
      );
      const res = await unlockServerVault({ authKey: session.authKey });
      const payload = await decryptEnvelopeWithSession(res.envelope, session);
      setPassword('');
      onUnlocked({
        payload,
        session,
        revision: res.revision,
        hint: res.hint,
        updatedAt: res.updatedAt,
        lastUnlockedAt: res.lastUnlockedAt,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await onRefreshStatus();
        setMode('setup');
      }
      setError(err instanceof Error ? err.message : 'Unable to unlock vault.');
      triggerShake();
    } finally {
      setBusy(false);
    }
  };

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('Use a master password of at least 8 characters.');
      triggerShake();
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      triggerShake();
      return;
    }

    setBusy(true);
    setError('');
    try {
      const initialPayload: VaultPayload = includeSamples
        ? createSampleVaultPayload()
        : {
            vaults: [
              {
                id: 'vault_personal',
                name: 'Personal',
                description: 'Private logins, cards, and notes',
                color: 'blue',
                createdAt: new Date().toISOString(),
              },
            ],
            items: [],
            settings: { ...DEFAULT_SETTINGS },
          };

      const { envelope, session } = await createEncryptedVault(initialPayload, password);
      const res = await setupServerVault({
        envelope,
        authKey: session.authKey,
        hint: hint.trim() || undefined,
      });

      setPassword('');
      setConfirmPassword('');
      onUnlocked({
        payload: initialPayload,
        session,
        revision: res.revision,
        hint: res.hint,
        updatedAt: res.updatedAt,
        lastUnlockedAt: res.lastUnlockedAt,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await onRefreshStatus();
        setMode('unlock');
      }
      setError(err instanceof Error ? err.message : 'Unable to create vault.');
      triggerShake();
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EncryptedEnvelope;
      if (parsed.v !== 1 || parsed.kdf !== 'PBKDF2-SHA256' || !parsed.ct || !parsed.iv || !parsed.salt) {
        throw new Error('Selected file is not a valid Keystone encrypted backup.');
      }
      setRestoreEnvelope(parsed);
      setRestoreFileName(file.name);
    } catch (err) {
      setRestoreEnvelope(null);
      setRestoreFileName('');
      setError(err instanceof Error ? err.message : 'Could not read backup file.');
    }
  };

  const handleRestore = async (e: FormEvent) => {
    e.preventDefault();
    if (!restoreEnvelope) {
      setError('Select a .keystone encrypted backup file first.');
      return;
    }
    if (!password) {
      setError('Enter the master password for this backup.');
      triggerShake();
      return;
    }

    setBusy(true);
    setError('');
    try {
      const { payload, session } = await decryptEnvelope(restoreEnvelope, password);
      const res = await setupServerVault({
        envelope: restoreEnvelope,
        authKey: session.authKey,
      });
      setPassword('');
      onUnlocked({
        payload,
        session,
        revision: res.revision,
        hint: res.hint,
        updatedAt: res.updatedAt,
        lastUnlockedAt: res.lastUnlockedAt,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await onRefreshStatus();
        setMode('unlock');
      }
      setError(err instanceof Error ? err.message : 'Could not restore backup.');
      triggerShake();
    } finally {
      setBusy(false);
    }
  };

  const strengthColor =
    strength.score >= 3
      ? 'bg-emerald-500'
      : strength.score === 2
        ? 'bg-amber-500'
        : 'bg-rose-500';

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-12 bg-slate-50 dark:bg-slate-950">
      {/* Left architectural showcase column */}
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-5 relative overflow-hidden bg-slate-900">
        {!imgFailed ? (
          <img
            src={BACKDROP_SRC}
            alt="Precision anodized vault dial"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 flex items-center justify-center">
            <Lock className="w-24 h-24 text-slate-600/40" />
          </div>
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/38 to-slate-950/25"
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col justify-between p-10 xl:p-12 w-full">
          <div className="flex items-center gap-3">
            <KeystoneMark className="w-8 h-8" />
            <span className="text-lg font-semibold tracking-tight text-white">Keystone</span>
          </div>

          <div className="max-w-md space-y-5">
            <h1
              className="text-3xl xl:text-[2.15rem] font-semibold leading-tight tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Every secret locked before it leaves your browser.
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Self-hosted password vault backed by SQLite. Your master password derives an
              in-memory AES-256-GCM key locally—only encrypted envelopes are ever written to disk.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300/90">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
                PBKDF2-SHA256
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-blue-400" />
                AES-256-GCM
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-blue-400" />
                SQLite WAL
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Right auth form column */}
      <div className="lg:col-span-7 xl:col-span-7 flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 lg:invisible">
            <KeystoneMark className="w-7 h-7" />
            <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Keystone
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        <div className="w-full max-w-md mx-auto py-8">
          <div className={`${shake ? 'animate-shake' : ''}`}>
            {mode === 'unlock' && (
              <>
                <div className="mb-8">
                  <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    Unlock your vault
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                    Enter your master password to decrypt your SQLite vault locally.
                  </p>
                  <div className="mt-3 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>SQLite storage</span>
                    <span aria-hidden="true">·</span>
                    <span>Last unlocked {formatRelativeDate(status.lastUnlockedAt)}</span>
                    {typeof status.revision === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Rev {status.revision}</span>
                      </>
                    )}
                  </div>
                </div>

                <form onSubmit={handleUnlock} className="space-y-5">
                  <div>
                    <label
                      htmlFor="unlock-master-password"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Master password
                    </label>
                    <div className="relative">
                      <input
                        id="unlock-master-password"
                        type={showPassword ? 'text' : 'password'}
                        autoFocus
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError('');
                        }}
                        placeholder="Enter master password"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 pr-11 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3.5 py-2.5"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                  >
                    <span>{busy ? 'Decrypting vault…' : 'Unlock vault'}</span>
                    {!busy && <ArrowRight className="w-4 h-4" />}
                  </button>

                  {status.hint && (
                    <div className="pt-1 text-center">
                      {!showHint ? (
                        <button
                          type="button"
                          onClick={() => setShowHint(true)}
                          className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
                        >
                          Show password hint
                        </button>
                      ) : (
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Hint: <span className="font-medium text-slate-800 dark:text-slate-200">{status.hint}</span>
                        </p>
                      )}
                    </div>
                  )}
                </form>
              </>
            )}

            {mode === 'setup' && (
              <>
                <div className="mb-7">
                  <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    Create your vault
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                    Choose a strong master password. It encrypts every item before saving to SQLite
                    and cannot be recovered if forgotten.
                  </p>
                </div>

                <form onSubmit={handleSetup} className="space-y-4">
                  <div>
                    <label
                      htmlFor="setup-master-password"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Master password
                    </label>
                    <div className="relative">
                      <input
                        id="setup-master-password"
                        type={showPassword ? 'text' : 'password'}
                        autoFocus
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError('');
                        }}
                        placeholder="At least 12 characters recommended"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 pr-11 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {password && (
                      <div className="mt-2 space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${strengthColor}`}
                            style={{ width: `${Math.max(12, ((strength.score + 1) / 5) * 100)}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>{strength.label}</span>
                          <span>{strength.entropyBits} bits</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="setup-confirm-password"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Confirm master password
                    </label>
                    <input
                      id="setup-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder="Re-enter master password"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setup-hint"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Password hint <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="setup-hint"
                      type="text"
                      maxLength={120}
                      value={hint}
                      onChange={(e) => setHint(e.target.value)}
                      placeholder="A clue only you recognize"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 pt-1 text-sm text-slate-600 dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={includeSamples}
                      onChange={(e) => setIncludeSamples(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Include sample starter items (logins, live 2FA, card, SSH key, Wi-Fi, and
                      Watchtower examples)
                    </span>
                  </label>

                  {error && (
                    <p
                      role="alert"
                      className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3.5 py-2.5"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                  >
                    <span>{busy ? 'Encrypting & initializing SQLite…' : 'Create encrypted vault'}</span>
                    {!busy && <ArrowRight className="w-4 h-4" />}
                  </button>

                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setPassword('');
                        setMode('restore');
                      }}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Restore from encrypted .keystone backup
                    </button>
                  </div>
                </form>
              </>
            )}

            {mode === 'restore' && (
              <>
                <div className="mb-7">
                  <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    Restore backup
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                    Upload an encrypted <span className="font-mono text-xs">.keystone</span> snapshot
                    and unlock it with its original master password.
                  </p>
                </div>

                <form onSubmit={handleRestore} className="space-y-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".keystone,.json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 px-4 py-6 text-sm text-slate-600 dark:text-slate-400 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                  >
                    <Upload className="w-5 h-5" />
                    <span className="font-medium">
                      {restoreFileName || 'Choose .keystone backup file'}
                    </span>
                  </button>

                  <div>
                    <label
                      htmlFor="restore-master-password"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Backup master password
                    </label>
                    <input
                      id="restore-master-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder="Enter master password"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3.5 py-2.5"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={busy || !restoreEnvelope}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
                  >
                    <span>{busy ? 'Restoring vault…' : 'Restore & unlock'}</span>
                  </button>

                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setPassword('');
                        setMode('setup');
                      }}
                      className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Back to create new vault
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-center lg:justify-start gap-2 text-xs text-slate-400 dark:text-slate-500">
          <span>Self-hosted encrypted storage</span>
          <span aria-hidden="true">·</span>
          <span>SQLite database</span>
          <span aria-hidden="true">·</span>
          <span>Zero-knowledge client encryption</span>
        </div>
      </div>
    </div>
  );
}
