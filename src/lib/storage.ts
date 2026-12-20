export type ThemeMode = 'light' | 'dark';

const THEME_KEY = 'keystone.ui.theme.v1';

export function loadThemePreference(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function saveThemePreference(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function formatRelativeDate(iso?: string): string {
  if (!iso) return 'Unknown';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return 'Unknown';
  const diff = Date.now() - time;
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeExternalUrl(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomain(url?: string): string {
  const safe = sanitizeExternalUrl(url);
  if (!safe) return url || '';
  try {
    return new URL(safe).hostname.replace(/^www\./i, '');
  } catch {
    return url || '';
  }
}

export function detectCardBrand(number?: string): string {
  const digits = (number || '').replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^5[1-5]|^2(2[2-9][1-9]|[3-6]\d{2}|7([01]\d|20))/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'American Express';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Card';
}

export function maskCardNumber(number?: string): string {
  const digits = (number || '').replace(/\D/g, '');
  if (digits.length <= 4) return digits || '••••';
  return `•••• •••• •••• ${digits.slice(-4)}`;
}

export function formatCardNumber(number?: string): string {
  const digits = (number || '').replace(/\D/g, '');
  if (/^3[47]/.test(digits) && digits.length <= 15) {
    return digits.replace(/(\d{4})(\d{0,6})(\d{0,5})/, (_, a, b, c) =>
      [a, b, c].filter(Boolean).join(' ')
    );
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function getItemSubtitle(item: {
  category: string;
  username?: string;
  email?: string;
  cardNumber?: string;
  cardBrand?: string;
  networkName?: string;
  fullName?: string;
  company?: string;
  apiEnvironment?: string;
  keyHost?: string;
  fingerprint?: string;
  notes?: string;
}): string {
  switch (item.category) {
    case 'login':
      return item.username || item.email || 'No username';
    case 'card':
      return `${item.cardBrand || detectCardBrand(item.cardNumber)} · ${
        item.cardNumber ? `•••• ${item.cardNumber.replace(/\D/g, '').slice(-4)}` : 'Card'
      }`;
    case 'wifi':
      return item.networkName || 'Wireless network';
    case 'identity':
      return item.company || item.fullName || 'Personal identity';
    case 'api_credential':
      return item.apiEnvironment || 'API credential';
    case 'ssh_key':
      return item.keyHost || (item.fingerprint ? `${item.fingerprint.slice(0, 18)}…` : 'SSH key pair');
    case 'note':
      return (item.notes || '').split('\n')[0].slice(0, 42) || 'Encrypted note';
    default:
      return '';
  }
}
