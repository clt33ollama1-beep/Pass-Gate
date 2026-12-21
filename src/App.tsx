/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  ItemCategory,
  NavView,
  Vault,
  VaultItem,
  VaultPayload,
  VaultSettings,
} from './types/vault';
import {
  ApiError,
  fetchVaultStatus,
  lockServerVault,
  saveServerVault,
  VaultStatusResponse,
} from './lib/api';
import {
  clearSessionKey,
  createId,
  DerivedSessionKey,
  encryptWithSessionKey,
} from './lib/crypto';
import { analyzeWatchtower } from './lib/passwords';
import {
  loadThemePreference,
  saveThemePreference,
  ThemeMode,
} from './lib/storage';
import { ConfirmDialog } from './components/ConfirmDialog';
import { GeneratorView } from './components/GeneratorView';
import { ItemDetail } from './components/ItemDetail';
import { ItemEditor } from './components/ItemEditor';
import { ItemList } from './components/ItemList';
import { LockScreen } from './components/LockScreen';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { WatchtowerView } from './components/WatchtowerView';

interface ToastState {
  message: string;
  tone?: 'default' | 'error';
  clearCountdown?: number;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemePreference());
  const [status, setStatus] = useState<VaultStatusResponse | null>(null);
  const [bootError, setBootError] = useState('');

  // Unlocked vault state (kept strictly in JS memory, cleared on lock)
  const [session, setSession] = useState<DerivedSessionKey | null>(null);
  const [payload, setPayload] = useState<VaultPayload | null>(null);
  const [revision, setRevision] = useState<number>(1);
  const [hint, setHint] = useState<string | undefined>(undefined);

  // Navigation & UI state
  const [selectedVaultId, setSelectedVaultId] = useState<string | 'all'>('all');
  const [navView, setNavView] = useState<NavView>({ type: 'all' });
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editorState, setEditorState] = useState<{
    open: boolean;
    item?: VaultItem | null;
    defaultCategory?: ItemCategory;
    defaultPassword?: string;
  }>({ open: false });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const clipboardTimerRef = useRef<number | null>(null);
  const revisionRef = useRef<number>(1);
  const lastCopiedRef = useRef<string | null>(null);

  revisionRef.current = revision;

  // Apply Tailwind v4 .dark class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const showToast = useCallback(
    (message: string, tone: 'default' | 'error' = 'default', durationMs = 2600) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ message, tone });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, durationMs);
    },
    []
  );

  // Load initial SQLite vault status from server
  const refreshStatus = useCallback(async (): Promise<VaultStatusResponse | null> => {
    try {
      setBootError('');
      const s = await fetchVaultStatus();
      setStatus(s);
      return s;
    } catch (err) {
      setBootError(
        err instanceof Error
          ? err.message
          : 'Unable to reach Keystone SQLite server.'
      );
      return null;
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleLock = useCallback(
    async (reason?: string) => {
      try {
        await lockServerVault();
      } finally {
        const fresh = await refreshStatus();
        setSession((prev) => {
          clearSessionKey(prev);
          return null;
        });
        setPayload(null);
        setHint(fresh?.hint);
        setSelectedVaultId('all');
        setNavView({ type: 'all' });
        setSelectedItemId(null);
        setEditorState({ open: false });
        setSettingsOpen(false);
        setSearchQuery('');
        lastCopiedRef.current = null;
        if (clipboardTimerRef.current) {
          window.clearTimeout(clipboardTimerRef.current);
          clipboardTimerRef.current = null;
        }
        if (reason) showToast(reason);
      }
    },
    [refreshStatus, showToast]
  );

  // Persist encrypted vault payload to SQLite
  const persistPayload = useCallback(
    async (next: VaultPayload, activeSession: DerivedSessionKey) => {
      setSaving(true);
      try {
        const envelope = await encryptWithSessionKey(next, activeSession);
        const res = await saveServerVault({
          iv: envelope.iv,
          ct: envelope.ct,
          expectedRevision: revisionRef.current,
        });
        setRevision(res.revision);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await handleLock('Session expired. Unlock to continue.');
          return;
        }
        showToast(
          err instanceof Error ? err.message : 'Failed to save changes to SQLite.',
          'error',
          4000
        );
      } finally {
        setSaving(false);
      }
    },
    [handleLock, showToast]
  );

  const commitPayload = useCallback(
    (updater: (prev: VaultPayload) => VaultPayload) => {
      if (!session) return;
      setPayload((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        void persistPayload(next, session);
        return next;
      });
    },
    [session, persistPayload]
  );

  // Copy helper with optional auto-clear clipboard countdown
  const handleCopy = useCallback(
    async (value: string, label: string, sensitive = false) => {
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        // Fallback for restricted clipboard contexts
        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }

      const clearSec = payload?.settings.clipboardClearSeconds ?? 30;
      if (clipboardTimerRef.current) {
        window.clearTimeout(clipboardTimerRef.current);
        clipboardTimerRef.current = null;
      }

      if (sensitive && clearSec > 0) {
        lastCopiedRef.current = value;
        showToast(`${label} copied · clears in ${clearSec}s`, 'default', 2800);
        clipboardTimerRef.current = window.setTimeout(async () => {
          try {
            const current = await navigator.clipboard.readText().catch(() => null);
            if (current === null || current === lastCopiedRef.current) {
              await navigator.clipboard.writeText('');
            }
          } catch {
            // ignore clipboard clear permission denials
          }
          lastCopiedRef.current = null;
        }, clearSec * 1000);
      } else {
        showToast(`${label} copied`);
      }
    },
    [payload?.settings.clipboardClearSeconds, showToast]
  );

  // Auto-lock after inactivity
  useEffect(() => {
    if (!session || !payload) return;
    const minutes = payload.settings.autoLockMinutes;
    if (!minutes || minutes <= 0) return;

    let timer = window.setTimeout(() => {
      void handleLock('Vault locked due to inactivity.');
    }, minutes * 60_000);

    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void handleLock('Vault locked due to inactivity.');
      }, minutes * 60_000);
    };

    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [session, payload?.settings.autoLockMinutes, handleLock]);

  // Global keyboard shortcuts
  useEffect(() => {
    if (!session || !payload) return;

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        void handleLock('Vault locked.');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setEditorState({
          open: true,
          item: null,
          defaultCategory: navView.type === 'category' ? navView.category : 'login',
        });
      } else if (e.key === '/' && !isTyping && !settingsOpen && !confirmState?.open) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, payload, navView, settingsOpen, confirmState?.open, handleLock]);

  // Derived Watchtower analysis
  const watchtower = useMemo(() => {
    const items = payload?.items || [];
    const scoped =
      selectedVaultId === 'all'
        ? items
        : items.filter((i) => i.vaultId === selectedVaultId);
    return analyzeWatchtower(scoped);
  }, [payload?.items, selectedVaultId]);

  // Filtered & sorted list items
  const filteredItems = useMemo(() => {
    if (!payload) return [];
    let list =
      selectedVaultId === 'all'
        ? payload.items
        : payload.items.filter((i) => i.vaultId === selectedVaultId);

    switch (navView.type) {
      case 'all':
      case 'watchtower':
      case 'generator':
        list = list.filter((i) => !i.trashed && !i.archived);
        break;
      case 'favorites':
        list = list.filter((i) => !i.trashed && !i.archived && i.favorite);
        break;
      case 'category':
        list = list.filter(
          (i) => !i.trashed && !i.archived && i.category === navView.category
        );
        break;
      case 'tag':
        list = list.filter(
          (i) => !i.trashed && !i.archived && i.tags.includes(navView.tag)
        );
        break;
      case 'archive':
        list = list.filter((i) => !i.trashed && i.archived);
        break;
      case 'trash':
        list = list.filter((i) => i.trashed);
        break;
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((item) => {
        const hay = [
          item.title,
          item.username,
          item.email,
          item.identityEmail,
          item.fullName,
          item.company,
          item.networkName,
          item.keyHost,
          item.apiEnvironment,
          item.apiEndpoint,
          item.notes,
          ...(item.urls || []),
          ...item.tags,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    const sortBy = payload.settings.defaultSort;
    return [...list].sort((a, b) => {
      if (sortBy === 'updated-desc') {
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      if (sortBy === 'created-desc') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      return a.title.localeCompare(b.title);
    });
  }, [payload, selectedVaultId, navView, searchQuery]);

  const selectedItem = useMemo(() => {
    if (!payload || !selectedItemId) return null;
    return payload.items.find((i) => i.id === selectedItemId) || null;
  }, [payload, selectedItemId]);

  // Loading state
  if (!status && !bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400">
        Connecting to SQLite vault…
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 dark:bg-slate-950 p-6 text-center">
        <Lock className="w-8 h-8 text-slate-400" />
        <p className="text-sm text-slate-700 dark:text-slate-300 max-w-md">{bootError}</p>
        <button
          type="button"
          onClick={refreshStatus}
          className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
        >
          Retry connection
        </button>
      </div>
    );
  }

  // Locked or first-run setup
  if (!session || !payload) {
    const lockKey = status!.initialized ? `unlock-${status!.salt || 'init'}` : 'setup';
    return (
      <LockScreen
        key={lockKey}
        status={status!}
        theme={theme}
        onToggleTheme={toggleTheme}
        onRefreshStatus={refreshStatus}
        onUnlocked={({ payload: unlockedPayload, session: nextSession, revision: rev, hint: h, updatedAt, lastUnlockedAt }) => {
          setStatus((prev) => ({
            initialized: true,
            storage: 'sqlite',
            kdf: 'PBKDF2-SHA256',
            iterations: nextSession.iterations,
            salt: nextSession.salt,
            revision: rev,
            hint: h,
            updatedAt,
            lastUnlockedAt,
            createdAt: prev?.createdAt || updatedAt,
          }));
          setPayload({
            ...unlockedPayload,
            settings: { ...DEFAULT_SETTINGS, ...unlockedPayload.settings },
          });
          setSession(nextSession);
          setRevision(rev);
          setHint(h);
          setSelectedVaultId('all');
          setNavView({ type: 'all' });
          setSearchQuery('');
          const firstActive = unlockedPayload.items.find((i) => !i.trashed && !i.archived);
          setSelectedItemId(firstActive?.id || null);
        }}
      />
    );
  }

  const defaultVaultId =
    selectedVaultId !== 'all'
      ? selectedVaultId
      : payload.vaults[0]?.id || 'vault_personal';

  const handleSaveItem = (item: VaultItem) => {
    commitPayload((prev) => {
      const exists = prev.items.some((i) => i.id === item.id);
      const nextItems = exists
        ? prev.items.map((i) => (i.id === item.id ? item : i))
        : [item, ...prev.items];
      return { ...prev, items: nextItems };
    });
    setEditorState({ open: false });
    setSelectedItemId(item.id);
    if (navView.type === 'generator' || navView.type === 'watchtower') {
      setNavView({ type: 'all' });
    }
    showToast(`Saved "${item.title}".`);
  };

  const handleToggleFavorite = (item: VaultItem) => {
    commitPayload((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        i.id === item.id
          ? { ...i, favorite: !i.favorite, updatedAt: new Date().toISOString() }
          : i
      ),
    }));
  };

  const handleDuplicate = (item: VaultItem) => {
    const now = new Date().toISOString();
    const copy: VaultItem = {
      ...item,
      id: createId('item'),
      title: `${item.title} Copy`,
      createdAt: now,
      updatedAt: now,
    };
    commitPayload((prev) => ({ ...prev, items: [copy, ...prev.items] }));
    setSelectedItemId(copy.id);
    showToast(`Duplicated "${item.title}".`);
  };

  const handleToggleArchive = (item: VaultItem) => {
    const nextArchived = !item.archived;
    commitPayload((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        i.id === item.id
          ? { ...i, archived: nextArchived, updatedAt: new Date().toISOString() }
          : i
      ),
    }));
    showToast(nextArchived ? 'Moved to Archive.' : 'Restored from Archive.');
  };

  const handleTrash = (item: VaultItem) => {
    const now = new Date().toISOString();
    commitPayload((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        i.id === item.id
          ? { ...i, trashed: true, trashedAt: now, updatedAt: now }
          : i
      ),
    }));
    setSelectedItemId(null);
    showToast('Moved to Recently Deleted.');
  };

  const handleRestore = (item: VaultItem) => {
    commitPayload((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        i.id === item.id
          ? { ...i, trashed: false, trashedAt: undefined, updatedAt: new Date().toISOString() }
          : i
      ),
    }));
    showToast(`Restored "${item.title}".`);
  };

  const handleDeleteForever = (item: VaultItem) => {
    setConfirmState({
      open: true,
      title: 'Delete permanently?',
      message: `"${item.title}" will be permanently removed from your encrypted SQLite vault. This cannot be undone.`,
      confirmLabel: 'Delete forever',
      destructive: true,
      onConfirm: () => {
        commitPayload((prev) => ({
          ...prev,
          items: prev.items.filter((i) => i.id !== item.id),
        }));
        setSelectedItemId(null);
        setConfirmState(null);
        showToast('Item permanently deleted.');
      },
    });
  };

  const handleEmptyTrash = () => {
    const count = payload.items.filter((i) => i.trashed).length;
    setConfirmState({
      open: true,
      title: 'Empty Recently Deleted?',
      message: `Permanently delete ${count} ${count === 1 ? 'item' : 'items'} in Trash? This cannot be undone.`,
      confirmLabel: 'Empty trash',
      destructive: true,
      onConfirm: () => {
        commitPayload((prev) => ({
          ...prev,
          items: prev.items.filter((i) => !i.trashed),
        }));
        setSelectedItemId(null);
        setConfirmState(null);
        showToast('Trash emptied.');
      },
    });
  };

  const handleUpdateSettings = (patch: Partial<VaultSettings>) => {
    commitPayload((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleCreateVault = (vault: Vault) => {
    commitPayload((prev) => ({
      ...prev,
      vaults: [...prev.vaults, vault],
    }));
  };

  const handleDeleteVault = (vaultId: string) => {
    const target = payload.vaults.find((v) => v.id === vaultId);
    const fallback = payload.vaults.find((v) => v.id !== vaultId);
    if (!target || !fallback) return;

    commitPayload((prev) => ({
      ...prev,
      vaults: prev.vaults.filter((v) => v.id !== vaultId),
      items: prev.items.map((i) =>
        i.vaultId === vaultId ? { ...i, vaultId: fallback.id } : i
      ),
    }));
    if (selectedVaultId === vaultId) setSelectedVaultId('all');
    showToast(`Deleted "${target.name}". Items moved to "${fallback.name}".`);
  };

  const handleImportItems = (newItems: VaultItem[]) => {
    commitPayload((prev) => ({
      ...prev,
      items: [...newItems, ...prev.items],
    }));
  };

  const isSpecialFullPane = navView.type === 'watchtower' || navView.type === 'generator';
  const showDetailOnMobile = Boolean(editorState.open || selectedItem);

  const watchtowerAlertCount =
    watchtower.counts.weak + watchtower.counts.reused + watchtower.counts.cards;

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        vaults={payload.vaults}
        selectedVaultId={selectedVaultId}
        onSelectVault={(id) => {
          setSelectedVaultId(id);
          setEditorState({ open: false });
        }}
        items={payload.items}
        navView={navView}
        onSelectNav={(nav) => {
          setNavView(nav);
          setEditorState({ open: false });
          if (nav.type === 'watchtower' || nav.type === 'generator') {
            setSelectedItemId(null);
          }
        }}
        watchtowerCount={watchtowerAlertCount}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
        onLock={() => void handleLock('Vault locked.')}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {navView.type === 'watchtower' ? (
        <WatchtowerView
          items={payload.items}
          findings={watchtower.findings}
          counts={watchtower.counts}
          onSelectItem={(itemId) => {
            setNavView({ type: 'all' });
            setSelectedItemId(itemId);
            setEditorState({ open: false });
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
      ) : navView.type === 'generator' ? (
        <GeneratorView
          colorPasswords={payload.settings.colorPasswords}
          onCopy={handleCopy}
          onUseForNewLogin={(password) => {
            setNavView({ type: 'all' });
            setEditorState({
              open: true,
              item: null,
              defaultCategory: 'login',
              defaultPassword: password,
            });
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
      ) : (
        <div className="flex-1 flex min-w-0 h-full overflow-hidden">
          <div
            className={`${
              showDetailOnMobile ? 'hidden md:flex' : 'flex'
            } h-full w-full md:w-auto shrink-0`}
          >
            <ItemList
              navView={navView}
              items={filteredItems}
              selectedId={editorState.open ? editorState.item?.id || null : selectedItemId}
              onSelectItem={(id) => {
                setSelectedItemId(id);
                setEditorState({ open: false });
              }}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchInputRef={searchInputRef}
              sortBy={payload.settings.defaultSort}
              onSortChange={(sort) => handleUpdateSettings({ defaultSort: sort })}
              onNewItem={() =>
                setEditorState({
                  open: true,
                  item: null,
                  defaultCategory: navView.type === 'category' ? navView.category : 'login',
                })
              }
              onEmptyTrash={handleEmptyTrash}
              watchtowerByItem={watchtower.byItemId}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              saving={saving}
            />
          </div>

          <div
            className={`${
              !showDetailOnMobile ? 'hidden md:flex' : 'flex'
            } flex-1 min-w-0 h-full`}
          >
            {editorState.open ? (
              <ItemEditor
                key={editorState.item?.id || `new-${editorState.defaultCategory || 'login'}`}
                initialItem={editorState.item}
                defaultVaultId={defaultVaultId}
                defaultCategory={editorState.defaultCategory}
                defaultPassword={editorState.defaultPassword}
                vaults={payload.vaults}
                onSave={handleSaveItem}
                onCancel={() => setEditorState({ open: false })}
              />
            ) : selectedItem ? (
              <ItemDetail
                item={selectedItem}
                vault={payload.vaults.find((v) => v.id === selectedItem.vaultId)}
                colorPasswords={payload.settings.colorPasswords}
                findings={watchtower.byItemId[selectedItem.id] || []}
                onCopy={handleCopy}
                onEdit={() => setEditorState({ open: true, item: selectedItem })}
                onDuplicate={() => handleDuplicate(selectedItem)}
                onToggleFavorite={() => handleToggleFavorite(selectedItem)}
                onToggleArchive={() => handleToggleArchive(selectedItem)}
                onTrash={() => handleTrash(selectedItem)}
                onRestore={() => handleRestore(selectedItem)}
                onDeleteForever={() => handleDeleteForever(selectedItem)}
                onBackMobile={() => setSelectedItemId(null)}
              />
            ) : !isSpecialFullPane ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-50/60 dark:bg-slate-950/60">
                <div className="w-12 h-12 rounded-2xl bg-slate-200/70 dark:bg-slate-900 flex items-center justify-center mb-4">
                  <Lock className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                </div>
                <h2 className="text-base font-semibold text-slate-800 dark:text-slate-200">
                  Select an item to view details
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-xs">
                  Choose any entry from the list or press{' '}
                  <kbd className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
                    ⌘N
                  </kbd>{' '}
                  to save a new secret.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setEditorState({
                      open: true,
                      item: null,
                      defaultCategory: navView.type === 'category' ? navView.category : 'login',
                    })
                  }
                  className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>New item</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        vaults={payload.vaults}
        items={payload.items}
        settings={payload.settings}
        session={session}
        hint={hint}
        revision={revision}
        theme={theme}
        onToggleTheme={toggleTheme}
        onUpdateSettings={handleUpdateSettings}
        onCreateVault={handleCreateVault}
        onDeleteVault={handleDeleteVault}
        onImportItems={handleImportItems}
        onKeyRotated={({ session: nextSession, revision: nextRev, hint: nextHint }) => {
          setSession(nextSession);
          setRevision(nextRev);
          setHint(nextHint);
        }}
        onVaultDeleted={async () => {
          setSettingsOpen(false);
          setStatus({ initialized: false, storage: 'sqlite' });
          setSession((prev) => {
            clearSessionKey(prev);
            return null;
          });
          setPayload(null);
          setRevision(1);
          setHint(undefined);
          setSelectedVaultId('all');
          setNavView({ type: 'all' });
          setSelectedItemId(null);
          setEditorState({ open: false });
          setSearchQuery('');
          lastCopiedRef.current = null;
          if (clipboardTimerRef.current) {
            window.clearTimeout(clipboardTimerRef.current);
            clipboardTimerRef.current = null;
          }
          await refreshStatus();
          showToast('Vault deleted from SQLite.');
        }}
        onNotify={(msg) => showToast(msg)}
      />

      {confirmState && (
        <ConfirmDialog
          open={confirmState.open}
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          destructive={confirmState.destructive}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      {/* Subtle floating toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg text-xs font-medium shadow-lg border animate-fade-in ${
            toast.tone === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
