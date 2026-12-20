import {
  Archive,
  Dices,
  FolderLock,
  Layers,
  Lock,
  Moon,
  Settings,
  ShieldAlert,
  Star,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  ItemCategory,
  NavView,
  Vault,
  VaultItem,
} from '../types/vault';
import { ThemeMode } from '../lib/storage';
import { CategoryIcon, KeystoneMark } from './Icons';

const ORDERED_CATEGORIES: ItemCategory[] = [
  'login',
  'card',
  'note',
  'identity',
  'ssh_key',
  'api_credential',
  'wifi',
];

function isNavActive(current: NavView, target: NavView): boolean {
  if (current.type !== target.type) return false;
  if (current.type === 'category' && target.type === 'category') {
    return current.category === target.category;
  }
  if (current.type === 'tag' && target.type === 'tag') {
    return current.tag === target.tag;
  }
  return true;
}

export function Sidebar({
  vaults,
  selectedVaultId,
  onSelectVault,
  items,
  navView,
  onSelectNav,
  watchtowerCount,
  theme,
  onToggleTheme,
  onOpenSettings,
  onLock,
  mobileOpen,
  onCloseMobile,
}: {
  vaults: Vault[];
  selectedVaultId: string | 'all';
  onSelectVault: (id: string | 'all') => void;
  items: VaultItem[];
  navView: NavView;
  onSelectNav: (nav: NavView) => void;
  watchtowerCount: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onLock: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const scoped =
    selectedVaultId === 'all'
      ? items
      : items.filter((item) => item.vaultId === selectedVaultId);

  const active = scoped.filter((i) => !i.trashed && !i.archived);
  const favoritesCount = active.filter((i) => i.favorite).length;
  const archiveCount = scoped.filter((i) => !i.trashed && i.archived).length;
  const trashCount = scoped.filter((i) => i.trashed).length;

  const categoryCounts: Record<ItemCategory, number> = {
    login: 0,
    card: 0,
    note: 0,
    identity: 0,
    ssh_key: 0,
    api_credential: 0,
    wifi: 0,
  };
  const tagCounts = new Map<string, number>();

  for (const item of active) {
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
    for (const tag of item.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }

  const sortedTags = Array.from(tagCounts.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  const handleNav = (nav: NavView) => {
    onSelectNav(nav);
    onCloseMobile();
  };

  const navItemClass = (isActive: boolean) =>
    `w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
      isActive
        ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
    }`;

  const content = (
    <aside className="flex flex-col h-full w-60 bg-slate-100/90 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 select-none">
      {/* Brand header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <KeystoneMark className="w-6 h-6 shrink-0" />
          <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            Keystone
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Vault switcher */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <label htmlFor="vault-switcher" className="sr-only">
          Active vault
        </label>
        <div className="relative">
          <FolderLock
            className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <select
            id="vault-switcher"
            value={selectedVaultId}
            onChange={(e) => onSelectVault(e.target.value)}
            className="w-full appearance-none rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 pl-8 pr-7 py-2 text-[13px] font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Vaults</option>
            {vaults.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <span
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400"
            aria-hidden="true"
          >
            ▾
          </span>
        </div>
      </div>

      {/* Scrollable navigation sections */}
      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-5" aria-label="Vault navigation">
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => handleNav({ type: 'all' })}
            className={navItemClass(isNavActive(navView, { type: 'all' }))}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Layers className="w-4 h-4 shrink-0 opacity-80" />
              <span className="truncate">All Items</span>
            </span>
            <span className="text-xs tabular-nums opacity-65">{active.length}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNav({ type: 'favorites' })}
            className={navItemClass(isNavActive(navView, { type: 'favorites' }))}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Star className="w-4 h-4 shrink-0 opacity-80" />
              <span className="truncate">Favorites</span>
            </span>
            <span className="text-xs tabular-nums opacity-65">{favoritesCount}</span>
          </button>

          <button
            type="button"
            onClick={() => handleNav({ type: 'watchtower' })}
            className={navItemClass(isNavActive(navView, { type: 'watchtower' }))}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <ShieldAlert className="w-4 h-4 shrink-0 opacity-80" />
              <span className="truncate">Watchtower</span>
            </span>
            {watchtowerCount > 0 && (
              <span className="text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {watchtowerCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNav({ type: 'generator' })}
            className={navItemClass(isNavActive(navView, { type: 'generator' }))}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Dices className="w-4 h-4 shrink-0 opacity-80" />
              <span className="truncate">Generator</span>
            </span>
          </button>
        </div>

        {/* Categories */}
        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Categories
          </div>
          <div className="space-y-0.5">
            {ORDERED_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => handleNav({ type: 'category', category })}
                className={navItemClass(isNavActive(navView, { type: 'category', category }))}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <CategoryIcon category={category} className="w-4 h-4 shrink-0 opacity-75" />
                  <span className="truncate">{CATEGORY_META[category].plural}</span>
                </span>
                {categoryCounts[category] > 0 && (
                  <span className="text-xs tabular-nums opacity-60">
                    {categoryCounts[category]}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Tags */}
        {sortedTags.length > 0 && (
          <div>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Tags
            </div>
            <div className="space-y-0.5">
              {sortedTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleNav({ type: 'tag', tag })}
                  className={navItemClass(isNavActive(navView, { type: 'tag', tag }))}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Tag className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{tag}</span>
                  </span>
                  <span className="text-xs tabular-nums opacity-60">{count}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Archive & Trash */}
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-0.5">
          <button
            type="button"
            onClick={() => handleNav({ type: 'archive' })}
            className={navItemClass(isNavActive(navView, { type: 'archive' }))}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Archive className="w-4 h-4 shrink-0 opacity-75" />
              <span className="truncate">Archive</span>
            </span>
            {archiveCount > 0 && (
              <span className="text-xs tabular-nums opacity-60">{archiveCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNav({ type: 'trash' })}
            className={navItemClass(isNavActive(navView, { type: 'trash' }))}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Trash2 className="w-4 h-4 shrink-0 opacity-75" />
              <span className="truncate">Recently Deleted</span>
            </span>
            {trashCount > 0 && (
              <span className="text-xs tabular-nums opacity-60">{trashCount}</span>
            )}
          </button>
        </div>
      </nav>

      {/* Bottom utilities */}
      <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-1 shrink-0">
        <button
          type="button"
          onClick={onLock}
          className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          title="Lock vault (Ctrl/Cmd+L)"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Lock</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onCloseMobile();
            }}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            aria-label="Vault settings"
            title="Settings & backups"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop rail */}
      <div className="hidden lg:block h-full shrink-0">{content}</div>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-slate-950/50 backdrop-blur-[1px]"
          onClick={onCloseMobile}
        >
          <div className="h-full animate-fade-in" onClick={(e) => e.stopPropagation()}>
            {content}
          </div>
        </div>
      )}
    </>
  );
}
