import { useState } from 'react';
import {
  ChevronRight,
  Menu,
  ShieldCheck,
} from 'lucide-react';
import { VaultItem, WatchtowerFinding, WatchtowerKind } from '../types/vault';
import { ItemAvatar } from './Icons';

type FilterTab = 'all' | 'weak' | 'reused' | 'no-2fa' | 'cards' | 'stale';

export function WatchtowerView({
  items,
  findings,
  counts,
  onSelectItem,
  onOpenMobileMenu,
}: {
  items: VaultItem[];
  findings: WatchtowerFinding[];
  counts: {
    weak: number;
    reused: number;
    no2fa: number;
    cards: number;
    stale: number;
  };
  onSelectItem: (itemId: string) => void;
  onOpenMobileMenu: () => void;
}) {
  const [filter, setFilter] = useState<FilterTab>('all');

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const totalIssues =
    counts.weak + counts.reused + counts.cards + counts.stale + counts.no2fa;

  const filtered = findings.filter((f) => {
    if (filter === 'all') return true;
    if (filter === 'cards') {
      return f.kind === 'expired-card' || f.kind === 'expiring-card';
    }
    return f.kind === (filter as WatchtowerKind);
  });

  const severityLabel = (s: WatchtowerFinding['severity']) => {
    if (s === 'critical') return 'text-rose-600 dark:text-rose-400';
    if (s === 'warning') return 'text-amber-600 dark:text-amber-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50/60 dark:bg-slate-950/60 overflow-hidden">
      <div className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <h1 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
            Watchtower
          </h1>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Local audit · nothing leaves your browser
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-5 sm:px-8 lg:px-12 py-8">
        <div className="max-w-4xl space-y-6">
          {/* Summary stat strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {([
              ['weak', 'Weak', counts.weak, counts.weak > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'],
              ['reused', 'Reused', counts.reused, counts.reused > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'],
              ['cards', 'Cards expiring', counts.cards, counts.cards > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'],
              ['stale', 'Over 1 year old', counts.stale, counts.stale > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'],
              ['no-2fa', 'Missing 2FA', counts.no2fa, 'text-slate-700 dark:text-slate-300'],
            ] as const).map(([key, label, count, colorCls]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(filter === key ? 'all' : key)}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  filter === key
                    ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className={`text-2xl font-semibold tabular-nums ${colorCls}`}>
                  {count}
                </div>
                <div className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  {label}
                </div>
              </button>
            ))}
          </div>

          {/* Filter control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 overflow-x-auto max-w-full">
              {([
                ['all', `All (${totalIssues})`],
                ['weak', 'Weak'],
                ['reused', 'Reused'],
                ['cards', 'Cards'],
                ['stale', 'Aging'],
                ['no-2fa', 'No 2FA'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    filter === key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Findings list */}
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center">
              <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No issues in this view
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                All matching items look healthy based on local entropy, reuse, and expiry checks.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((finding) => {
                const item = itemMap.get(finding.itemId);
                if (!item) return null;
                return (
                  <button
                    key={finding.id}
                    type="button"
                    onClick={() => onSelectItem(item.id)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <ItemAvatar title={item.title} category={item.category} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {item.title}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span className={`text-xs font-medium ${severityLabel(finding.severity)}`}>
                            {finding.title}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {finding.detail}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
