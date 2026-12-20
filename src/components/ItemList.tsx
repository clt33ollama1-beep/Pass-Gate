import { RefObject } from 'react';
import {
  AlertTriangle,
  Menu,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  NavView,
  VaultItem,
  VaultSettings,
  WatchtowerFinding,
} from '../types/vault';
import { getItemSubtitle } from '../lib/storage';
import { ItemAvatar } from './Icons';

function getViewHeading(navView: NavView): string {
  switch (navView.type) {
    case 'all':
      return 'All Items';
    case 'favorites':
      return 'Favorites';
    case 'watchtower':
      return 'Watchtower';
    case 'generator':
      return 'Generator';
    case 'category':
      return CATEGORY_META[navView.category].plural;
    case 'tag':
      return `# ${navView.tag}`;
    case 'archive':
      return 'Archive';
    case 'trash':
      return 'Recently Deleted';
  }
}

export function ItemList({
  navView,
  items,
  selectedId,
  onSelectItem,
  searchQuery,
  onSearchChange,
  searchInputRef,
  sortBy,
  onSortChange,
  onNewItem,
  onEmptyTrash,
  watchtowerByItem,
  onOpenMobileMenu,
  saving,
}: {
  navView: NavView;
  items: VaultItem[];
  selectedId: string | null;
  onSelectItem: (id: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  sortBy: VaultSettings['defaultSort'];
  onSortChange: (sort: VaultSettings['defaultSort']) => void;
  onNewItem: () => void;
  onEmptyTrash: () => void;
  watchtowerByItem: Record<string, WatchtowerFinding[]>;
  onOpenMobileMenu: () => void;
  saving: boolean;
}) {
  return (
    <div className="flex flex-col h-full w-full md:w-[320px] xl:w-[340px] shrink-0 bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800">
      {/* Top header */}
      <div className="h-14 px-3.5 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            {getViewHeading(navView)}
          </h2>
          <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
            {items.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {navView.type === 'trash' && items.length > 0 ? (
            <button
              type="button"
              onClick={onEmptyTrash}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Empty</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onNewItem}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              title="New item (Ctrl/Cmd+N)"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & sort bar */}
      <div className="px-3 py-2.5 space-y-2 border-b border-slate-100 dark:border-slate-800/80 shrink-0">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search vault (/)"
            aria-label="Search vault items"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-8 pr-8 py-1.5 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-slate-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
          <span>{saving ? 'Encrypting & saving…' : 'Saved to SQLite'}</span>
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as VaultSettings['defaultSort'])}
            aria-label="Sort items"
            className="bg-transparent font-medium text-slate-600 dark:text-slate-300 focus:outline-none"
          >
            <option value="title-asc">Title (A–Z)</option>
            <option value="updated-desc">Recently modified</option>
            <option value="created-desc">Newest created</option>
          </select>
        </div>
      </div>

      {/* Item rows */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {items.length === 0 ? (
          <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-6 py-10">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {searchQuery ? 'No matching items' : 'No items here yet'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[220px]">
              {searchQuery
                ? 'Try a different keyword, username, URL, or tag.'
                : navView.type === 'trash'
                  ? 'Deleted items remain here until you restore or remove them.'
                  : 'Create a login, card, note, SSH key, or Wi-Fi entry to get started.'}
            </p>
            {!searchQuery && navView.type !== 'trash' && navView.type !== 'archive' && (
              <button
                type="button"
                onClick={onNewItem}
                className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add first item</span>
              </button>
            )}
          </div>
        ) : (
          items.map((item) => {
            const isSelected = item.id === selectedId;
            const issues = watchtowerByItem[item.id] || [];
            const hasCritical = issues.some((f) => f.severity === 'critical');

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item.id)}
                className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isSelected
                    ? 'bg-blue-600/10 dark:bg-blue-500/15'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                <ItemAvatar title={item.title} category={item.category} size="md" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[13.5px] font-medium truncate ${
                        isSelected
                          ? 'text-blue-900 dark:text-blue-100'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {hasCritical && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400"
                          aria-label="Watchtower alert"
                        />
                      )}
                      {item.favorite && (
                        <Star
                          className="w-3.5 h-3.5 fill-amber-400 text-amber-400"
                          aria-label="Favorite"
                        />
                      )}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {getItemSubtitle(item)}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
