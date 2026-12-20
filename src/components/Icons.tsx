import {
  CreditCard,
  FileText,
  Globe,
  KeyRound,
  Terminal,
  UserRound,
  Wifi,
} from 'lucide-react';
import { ItemCategory } from '../types/vault';

export function KeystoneMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#0B5FFF" />
      <path
        d="M16 7.5C12.9624 7.5 10.5 9.96243 10.5 13C10.5 15.1763 11.7638 17.0574 13.5974 17.9513L12.6 24.5H19.4L18.4026 17.9513C20.2362 17.0574 21.5 15.1763 21.5 13C21.5 9.96243 19.0376 7.5 16 7.5Z"
        fill="white"
      />
      <circle cx="16" cy="13" r="2.2" fill="#0B5FFF" />
    </svg>
  );
}

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: ItemCategory;
  className?: string;
}) {
  switch (category) {
    case 'login':
      return <Globe className={className} />;
    case 'card':
      return <CreditCard className={className} />;
    case 'note':
      return <FileText className={className} />;
    case 'identity':
      return <UserRound className={className} />;
    case 'ssh_key':
      return <Terminal className={className} />;
    case 'api_credential':
      return <KeyRound className={className} />;
    case 'wifi':
      return <Wifi className={className} />;
  }
}

const TILE_PALETTES = [
  'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  'bg-slate-900/8 text-slate-700 dark:bg-slate-200/10 dark:text-slate-200',
  'bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  'bg-amber-600/10 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  'bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  'bg-rose-600/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
];

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function ItemAvatar({
  title,
  category,
  size = 'md',
}: {
  title: string;
  category: ItemCategory;
  size?: 'sm' | 'md' | 'lg';
}) {
  const palette = TILE_PALETTES[hashString(title || category) % TILE_PALETTES.length];
  const dims =
    size === 'sm'
      ? 'w-7 h-7 rounded-md text-xs'
      : size === 'lg'
        ? 'w-12 h-12 rounded-xl text-lg'
        : 'w-9 h-9 rounded-lg text-sm';

  if (category === 'login') {
    const initial = (title.trim().charAt(0) || '?').toUpperCase();
    return (
      <div
        className={`${dims} ${palette} shrink-0 flex items-center justify-center font-semibold border border-slate-900/5 dark:border-white/10 select-none`}
        aria-hidden="true"
      >
        {initial}
      </div>
    );
  }

  return (
    <div
      className={`${dims} ${palette} shrink-0 flex items-center justify-center border border-slate-900/5 dark:border-white/10`}
      aria-hidden="true"
    >
      <CategoryIcon
        category={category}
        className={size === 'lg' ? 'w-6 h-6' : size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'}
      />
    </div>
  );
}
