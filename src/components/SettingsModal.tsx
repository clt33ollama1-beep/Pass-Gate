import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  FolderLock,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AutoLockMinutes,
  ClipboardClearSeconds,
  EncryptedEnvelope,
  Vault,
  VaultItem,
  VaultSettings,
} from '../types/vault';
import {
  BackupSummary,
  createServerBackup,
  deleteServerVault,
  downloadServerBackup,
  listServerBackups,
  rotateServerVaultKey,
} from '../lib/api';
import {
  base64ToBytes,
  createEncryptedVault,
  createId,
  decryptEnvelope,
  deriveVaultSession,
  DerivedSessionKey,
  encryptWithSessionKey,
  PBKDF2_ITERATIONS,
} from '../lib/crypto';
import { importVaultItemsFromCsv } from '../lib/csvImport';
import { evaluatePasswordStrength } from '../lib/passwords';
import { formatBytes, formatRelativeDate, ThemeMode } from '../lib/storage';

type Tab = 'general' | 'vaults' | 'security' | 'backups';

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(val: string): string {
  const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function SettingsModal({
  open,
  onClose,
  vaults,
  items,
  settings,
  session,
  hint,
  revision,
  theme,
  onToggleTheme,
  onUpdateSettings,
  onCreateVault,
  onDeleteVault,
  onImportItems,
  onKeyRotated,
  onVaultDeleted,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  vaults: Vault[];
  items: VaultItem[];
  settings: VaultSettings;
  session: DerivedSessionKey;
  hint?: string;
  revision: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onUpdateSettings: (patch: Partial<VaultSettings>) => void;
  onCreateVault: (vault: Vault) => void;
  onDeleteVault: (vaultId: string) => void;
  onImportItems: (newItems: VaultItem[]) => void;
  onKeyRotated: (params: { session: DerivedSessionKey; revision: number; hint?: string }) => void;
  onVaultDeleted: () => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('general');
  const [newVaultName, setNewVaultName] = useState('');

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [newHint, setNewHint] = useState(hint || '');
  const [secBusy, setSecBusy] = useState(false);
  const [secError, setSecError] = useState('');
  const [secSuccess, setSecSuccess] = useState('');

  // Erase vault confirmation
  const [erasePassword, setErasePassword] = useState('');
  const [eraseError, setEraseError] = useState('');
  const [eraseConfirmOpen, setEraseConfirmOpen] = useState(false);

  // Backups
  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupError, setBackupError] = useState('');
  const importFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || tab !== 'backups') return;
    let mounted = true;
    setBackupsLoading(true);
    setBackupError('');
    listServerBackups()
      .then((list) => {
        if (mounted) setBackups(list);
      })
      .catch((err) => {
        if (mounted) setBackupError(err instanceof Error ? err.message : 'Failed to load snapshots.');
      })
      .finally(() => {
        if (mounted) setBackupsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [open, tab]);

  if (!open) return null;

  const handleAddVault = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newVaultName.trim();
    if (!trimmed) return;
    onCreateVault({
      id: createId('vault'),
      name: trimmed,
      color: 'blue',
      createdAt: new Date().toISOString(),
    });
    setNewVaultName('');
    onNotify(`Vault "${trimmed}" created.`);
  };

  const handleRotatePassword = async (e: FormEvent) => {
    e.preventDefault();
    setSecError('');
    setSecSuccess('');
    if (!currentPassword) {
      setSecError('Enter your current master password.');
      return;
    }
    if (newPassword.length < 8) {
      setSecError('New master password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setSecError('New passwords do not match.');
      return;
    }

    setSecBusy(true);
    try {
      const currentSalt = base64ToBytes(session.salt);
      const currentSession = await deriveVaultSession(
        currentPassword,
        currentSalt,
        session.iterations || PBKDF2_ITERATIONS
      );
      if (currentSession.authKey !== session.authKey) {
        throw new Error('Current master password is incorrect.');
      }

      const { envelope, session: nextSession } = await createEncryptedVault(
        { vaults, items, settings },
        newPassword
      );
      const res = await rotateServerVaultKey({
        currentAuthKey: currentSession.authKey,
        newAuthKey: nextSession.authKey,
        envelope,
        hint: newHint.trim() || undefined,
      });

      onKeyRotated({
        session: nextSession,
        revision: res.revision,
        hint: res.hint,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSecSuccess('Master password updated. A pre-rotation encrypted snapshot was saved in SQLite.');
    } catch (err) {
      setSecError(err instanceof Error ? err.message : 'Unable to change master password.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleExportEncrypted = async () => {
    const envelope = await encryptWithSessionKey({ vaults, items, settings }, session);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `keystone-backup-${stamp}.keystone`,
      JSON.stringify(envelope, null, 2),
      'application/json'
    );
    onNotify('Encrypted .keystone backup downloaded.');
  };

  const handleExportCsv = () => {
    const header = ['Title', 'Category', 'Username', 'Email', 'Password', 'URL', 'Notes', 'Tags'];
    const rows = items
      .filter((i) => !i.trashed)
      .map((i) => [
        i.title,
        i.category,
        i.username || '',
        i.email || i.identityEmail || '',
        i.password || i.networkPassword || i.apiSecret || '',
        (i.urls || [])[0] || i.apiEndpoint || i.routerUrl || '',
        i.notes || '',
        i.tags.join('; '),
      ]);
    const csv = [header, ...rows]
      .map((r) => r.map(escapeCsvCell).join(','))
      .join('\n');
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`keystone-export-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    onNotify('Unencrypted CSV exported. Store it safely and delete when done.');
  };

  const handleCreateSnapshot = async () => {
    setBackupError('');
    try {
      const created = await createServerBackup('Manual snapshot');
      setBackups((prev) => [created, ...prev]);
      onNotify('Encrypted snapshot saved to SQLite.');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to create snapshot.');
    }
  };

  const handleDownloadSnapshot = async (backup: BackupSummary) => {
    try {
      const envelope = await downloadServerBackup(backup.id);
      triggerDownload(
        `keystone-snapshot-rev${backup.revision}.keystone`,
        JSON.stringify(envelope, null, 2),
        'application/json'
      );
      onNotify(`Downloaded encrypted snapshot (rev ${backup.revision}).`);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to download snapshot.');
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError('');
    try {
      const text = await file.text();
      const trimmed = text.replace(/^\uFEFF/, '').trimStart();
      const isCsv =
        file.name.toLowerCase().endsWith('.csv') ||
        (file.type && file.type.toLowerCase().includes('csv')) ||
        (!trimmed.startsWith('{') && !trimmed.startsWith('['));

      if (isCsv) {
        const defaultVaultId = vaults[0]?.id || 'vault_personal';
        const result = importVaultItemsFromCsv(text, defaultVaultId);
        if (result.items.length === 0) {
          setBackupError('No valid entries were found in the CSV file.');
          return;
        }
        onImportItems(result.items);
        const suffix = result.skipped > 0 ? ` (${result.skipped} empty rows skipped)` : '';
        onNotify(
          `Imported ${result.items.length} ${
            result.items.length === 1 ? 'item' : 'items'
          } from ${result.formatLabel}${suffix}.`
        );
        return;
      }

      const parsed = JSON.parse(text) as EncryptedEnvelope;
      if (parsed.v === 1 && parsed.kdf === 'PBKDF2-SHA256' && parsed.ct && parsed.iv && parsed.salt) {
        let importedItems: VaultItem[];
        if (parsed.salt === session.salt) {
          const { decryptEnvelopeWithSession } = await import('../lib/crypto');
          const decrypted = await decryptEnvelopeWithSession(parsed, session);
          importedItems = decrypted.items;
        } else if (currentPassword) {
          const decrypted = await decryptEnvelope(parsed, currentPassword);
          importedItems = decrypted.payload.items;
        } else {
          setBackupError(
            'This backup uses a different master key. Enter its password in the Security tab under "Current master password" first, or restore it from the Lock Screen.'
          );
          return;
        }
        const existingIds = new Set(items.map((i) => i.id));
        const toAdd = importedItems.map((it) => ({
          ...it,
          id: existingIds.has(it.id) ? createId('item') : it.id,
          vaultId: vaults.some((v) => v.id === it.vaultId)
            ? it.vaultId
            : vaults[0]?.id || 'vault_personal',
        }));
        onImportItems(toAdd);
        onNotify(`Imported ${toAdd.length} items from backup.`);
      } else {
        setBackupError('Selected file is not a valid .keystone backup or supported .csv file.');
      }
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Unable to parse import file.');
    } finally {
      if (importFileRef.current) importFileRef.current.value = '';
    }
  };

  const handleEraseVault = async (e: FormEvent) => {
    e.preventDefault();
    setEraseError('');
    if (!erasePassword) {
      setEraseError('Enter your master password to confirm deletion.');
      return;
    }
    try {
      const saltBytes = base64ToBytes(session.salt);
      const verifySession = await deriveVaultSession(
        erasePassword,
        saltBytes,
        session.iterations || PBKDF2_ITERATIONS
      );
      await deleteServerVault(verifySession.authKey);
      setErasePassword('');
      setEraseConfirmOpen(false);
      onVaultDeleted();
    } catch (err) {
      setEraseError(err instanceof Error ? err.message : 'Could not delete vault.');
    }
  };

  const newStrength = evaluatePasswordStrength(newPassword);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Vault settings"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-14 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Settings & Backups
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1 overflow-x-auto shrink-0">
          {([
            ['general', 'General'],
            ['vaults', 'Vaults'],
            ['security', 'Security'],
            ['backups', 'SQLite & Backups'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === key
                  ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === 'general' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Appearance
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Switch between light and dark workspace themes.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {theme === 'dark' ? 'Dark mode' : 'Light mode'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Auto-lock vault
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Clear decrypted keys from memory after inactivity.
                  </div>
                </div>
                <select
                  value={settings.autoLockMinutes}
                  onChange={(e) =>
                    onUpdateSettings({ autoLockMinutes: Number(e.target.value) as AutoLockMinutes })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value={1}>After 1 minute</option>
                  <option value={5}>After 5 minutes</option>
                  <option value={15}>After 15 minutes</option>
                  <option value={30}>After 30 minutes</option>
                  <option value={0}>Never</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Clear clipboard automatically
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Overwrite copied passwords and codes after a short delay.
                  </div>
                </div>
                <select
                  value={settings.clipboardClearSeconds}
                  onChange={(e) =>
                    onUpdateSettings({
                      clipboardClearSeconds: Number(e.target.value) as ClipboardClearSeconds,
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value={15}>After 15 seconds</option>
                  <option value={30}>After 30 seconds</option>
                  <option value={60}>After 60 seconds</option>
                  <option value={0}>Off</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Color-code passwords
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Highlight digits in blue and symbols in amber when revealed.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.colorPasswords}
                  onChange={(e) => onUpdateSettings({ colorPasswords: e.target.checked })}
                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                />
              </div>
            </div>
          )}

          {tab === 'vaults' && (
            <div className="space-y-5">
              <form onSubmit={handleAddVault} className="flex items-center gap-2.5">
                <input
                  type="text"
                  value={newVaultName}
                  onChange={(e) => setNewVaultName(e.target.value)}
                  placeholder="New vault name (e.g. Finance, Travel)"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add vault</span>
                </button>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {vaults.map((v) => {
                  const count = items.filter((i) => i.vaultId === v.id && !i.trashed).length;
                  return (
                    <div
                      key={v.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FolderLock className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {v.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {count} {count === 1 ? 'item' : 'items'}
                          </div>
                        </div>
                      </div>
                      {vaults.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteVault(v.id)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title="Delete vault (moves items to first vault)"
                          aria-label={`Delete ${v.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-6">
              <form onSubmit={handleRotatePassword} className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Change master password
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Re-encrypts every item in your browser with a new random salt and saves a
                    pre-rotation snapshot in SQLite.
                  </p>
                </div>

                <div>
                  <label htmlFor="sec-cur" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Current master password
                  </label>
                  <input
                    id="sec-cur"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sec-new" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      New master password
                    </label>
                    <input
                      id="sec-new"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                    />
                    {newPassword && (
                      <div className="mt-1 text-xs text-slate-500 tabular-nums">
                        {newStrength.label} · {newStrength.entropyBits} bits
                      </div>
                    )}
                  </div>
                  <div>
                    <label htmlFor="sec-confirm" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Confirm new password
                    </label>
                    <input
                      id="sec-confirm"
                      type="password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="sec-hint" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Password hint
                  </label>
                  <input
                    id="sec-hint"
                    type="text"
                    maxLength={120}
                    value={newHint}
                    onChange={(e) => setNewHint(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                  />
                </div>

                {secError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{secError}</p>
                )}
                {secSuccess && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">{secSuccess}</p>
                )}

                <button
                  type="submit"
                  disabled={secBusy}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white"
                >
                  {secBusy ? 'Re-encrypting vault…' : 'Update master password'}
                </button>
              </form>

              <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                  Erase SQLite vault
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Permanently deletes the encrypted vault and all snapshots from the server database.
                </p>
                {!eraseConfirmOpen ? (
                  <button
                    type="button"
                    onClick={() => setEraseConfirmOpen(true)}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    Erase vault…
                  </button>
                ) : (
                  <form onSubmit={handleEraseVault} className="space-y-2.5 p-4 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20">
                    <label htmlFor="erase-pw" className="block text-xs font-medium text-rose-700 dark:text-rose-300">
                      Enter master password to confirm permanent deletion
                    </label>
                    <input
                      id="erase-pw"
                      type="password"
                      value={erasePassword}
                      onChange={(e) => setErasePassword(e.target.value)}
                      className="w-full rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                    {eraseError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{eraseError}</p>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white"
                      >
                        Permanently delete
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEraseConfirmOpen(false);
                          setErasePassword('');
                          setEraseError('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {tab === 'backups' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                  <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>
                    SQLite WAL database <span className="text-slate-400 mx-1">·</span> Revision{' '}
                    <span className="font-mono tabular-nums">{revision}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportEncrypted}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export .keystone</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <span>Export CSV</span>
                  </button>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept=".csv,.keystone,.json,text/csv"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CSV / Backup</span>
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-3">
                Supports encrypted <span className="font-mono">.keystone</span> backups as well as PasswordSafe and Keystone <span className="font-mono">.csv</span> exports (including Chinese headers <span className="font-mono">標題, 類目, 用戶名, 密碼, 網站, 註釋</span>).
              </p>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Server snapshots (encrypted in SQLite)
                  </h3>
                  <button
                    type="button"
                    onClick={handleCreateSnapshot}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save snapshot now</span>
                  </button>
                </div>

                {backupError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{backupError}</p>
                )}

                {backupsLoading ? (
                  <p className="text-xs text-slate-500">Loading snapshots…</p>
                ) : backups.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No server snapshots saved yet. Snapshots are created automatically when you
                    change your master password, or you can save one manually above.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {backups.map((b) => (
                      <div
                        key={b.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {b.reason}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Rev {b.revision} · {formatBytes(b.sizeBytes)} · {formatRelativeDate(b.createdAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadSnapshot(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
