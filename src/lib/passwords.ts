import { VaultItem, WatchtowerFinding } from '../types/vault';

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const LOWER_FULL = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const UPPER_FULL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '23456789';
const DIGITS_FULL = '0123456789';
const SYMBOLS = '!@#$%^&*-_=+?';

const WORDLIST = [
  'amber', 'anchor', 'apple', 'apron', 'arch', 'aspen', 'atlas', 'autumn',
  'badge', 'bamboo', 'basin', 'beacon', 'breeze', 'bridge', 'brook', 'canyon',
  'canvas', 'cedar', 'cinder', 'circle', 'cliff', 'clover', 'cobalt', 'comet',
  'copper', 'coral', 'cotton', 'crater', 'crest', 'crown', 'crystal', 'cypress',
  'dagger', 'dawn', 'delta', 'desert', 'dune', 'echo', 'ember', 'emerald',
  'falcon', 'fable', 'fennel', 'fern', 'fjord', 'flint', 'forest', 'forge',
  'fossil', 'frost', 'garden', 'garnet', 'glacier', 'grain', 'granite', 'grove',
  'harbor', 'hazel', 'hearth', 'helium', 'heron', 'hollow', 'horizon', 'indigo',
  'island', 'ivory', 'jasper', 'juniper', 'kelp', 'kettle', 'kindle', 'lagoon',
  'lantern', 'larch', 'laurel', 'ledger', 'lichen', 'linen', 'lotus', 'lumber',
  'magnet', 'maple', 'marble', 'meadow', 'melon', 'mesa', 'mineral', 'mint',
  'mirror', 'moss', 'nectar', 'nickel', 'nimbus', 'north', 'nutmeg', 'oak',
  'oasis', 'obsidian', 'ocean', 'olive', 'onyx', 'opal', 'orbit', 'orchard',
  'osprey', 'otter', 'oyster', 'palace', 'paper', 'parlor', 'pebble', 'pepper',
  'petal', 'pewter', 'photon', 'pigeon', 'pillow', 'pine', 'planet', 'plaza',
  'pocket', 'poplar', 'portal', 'prairie', 'prism', 'pulse', 'quartz', 'quiver',
  'radish', 'radius', 'raven', 'reed', 'ridge', 'ripple', 'river', 'robin',
  'rocket', 'saffron', 'sage', 'salmon', 'sand', 'sapphire', 'satchel', 'scarf',
  'schooner', 'scroll', 'sector', 'sequoia', 'shadow', 'shelf', 'shell', 'shield',
  'shimmer', 'sierra', 'signal', 'silver', 'sketch', 'slate', 'solstice', 'sonar',
  'sorrel', 'sparrow', 'spire', 'spruce', 'stable', 'starling', 'stone', 'stream',
  'stride', 'studio', 'summit', 'sunbeam', 'swift', 'talisman', 'tamarack', 'temple',
  'thistle', 'thrush', 'timber', 'topaz', 'torrent', 'trail', 'trench', 'tundra',
  'tunnel', 'turtle', 'umbra', 'valley', 'velvet', 'veranda', 'vessel', 'violet',
  'voyage', 'walnut', 'warden', 'willow', 'window', 'winter', 'wren', 'zenith',
];

function randomInt(max: number): number {
  if (max <= 0) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const array = new Uint32Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(array);
    val = array[0];
  } while (val >= limit);
  return val % max;
}

export interface PasswordGenOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
}

export interface PassphraseGenOptions {
  words: number;
  separator: '-' | '.' | ' ' | '_' | '';
  capitalize: boolean;
  includeNumber: boolean;
}

export function generateRandomPassword(options: PasswordGenOptions): string {
  const pools: string[] = [];
  if (options.lowercase) pools.push(options.avoidAmbiguous ? LOWER : LOWER_FULL);
  if (options.uppercase) pools.push(options.avoidAmbiguous ? UPPER : UPPER_FULL);
  if (options.numbers) pools.push(options.avoidAmbiguous ? DIGITS : DIGITS_FULL);
  if (options.symbols) pools.push(SYMBOLS);

  if (pools.length === 0) {
    pools.push(LOWER_FULL);
  }

  const combined = pools.join('');
  const length = Math.max(6, Math.min(64, options.length));
  const chars: string[] = [];

  // Guarantee at least one char from each selected pool when length allows
  for (const pool of pools) {
    if (chars.length < length) {
      chars.push(pool[randomInt(pool.length)]);
    }
  }
  while (chars.length < length) {
    chars.push(combined[randomInt(combined.length)]);
  }

  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function generatePassphrase(options: PassphraseGenOptions): string {
  const count = Math.max(3, Math.min(10, options.words));
  const chosen: string[] = [];
  for (let i = 0; i < count; i++) {
    let w = WORDLIST[randomInt(WORDLIST.length)];
    if (options.capitalize) {
      w = w.charAt(0).toUpperCase() + w.slice(1);
    }
    chosen.push(w);
  }
  if (options.includeNumber) {
    const targetIdx = randomInt(chosen.length);
    chosen[targetIdx] = `${chosen[targetIdx]}${randomInt(90) + 10}`;
  }
  return chosen.join(options.separator);
}

export function generatePin(length: number = 6): string {
  const len = Math.max(4, Math.min(12, length));
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String(randomInt(10));
  }
  return out;
}

export type StrengthTier = 'very-weak' | 'weak' | 'fair' | 'strong' | 'excellent';

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  tier: StrengthTier;
  label: string;
  entropyBits: number;
  crackTime: string;
  feedback: string[];
}

const COMMON_WEAK = new Set([
  'password',
  'password123',
  '123456',
  '12345678',
  '123456789',
  'qwerty',
  'letmein',
  'welcome',
  'admin',
  'iloveyou',
  'monkey',
  'dragon',
  'passw0rd',
  'summer2024',
  'winter2025',
  'spring2026',
]);

function formatCrackTime(entropyBits: number): string {
  // Assume 1e10 guesses/sec offline GPU cracking
  const seconds = Math.pow(2, Math.max(0, entropyBits - 1)) / 1e10;
  if (seconds < 1) return 'Instant';
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
  if (seconds < 86400 * 30) return `${Math.round(seconds / 86400)} days`;
  if (seconds < 86400 * 365) return `${Math.round(seconds / (86400 * 30))} months`;
  const years = seconds / (86400 * 365);
  if (years < 1000) return `${Math.round(years)} years`;
  if (years < 1e6) return `${Math.round(years / 1000)}k years`;
  if (years < 1e9) return `${Math.round(years / 1e6)}M years`;
  return 'Centuries+';
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return {
      score: 0,
      tier: 'very-weak',
      label: 'Empty',
      entropyBits: 0,
      crackTime: 'Instant',
      feedback: ['Enter a password to evaluate strength.'],
    };
  }

  const lower = password.toLowerCase();
  const feedback: string[] = [];

  let pool = 0;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  if (hasLower) pool += 26;
  if (hasUpper) pool += 26;
  if (hasDigit) pool += 10;
  if (hasSymbol) pool += 32;

  let entropy = password.length * Math.log2(Math.max(pool, 1));

  // Penalize repetition, sequences, and common passwords
  if (COMMON_WEAK.has(lower)) {
    entropy = Math.min(entropy, 18);
    feedback.push('Matches a commonly exposed password.');
  }
  if (/(.)\1{2,}/.test(password)) {
    entropy -= 12;
    feedback.push('Avoid repeating the same character.');
  }
  if (/0123|1234|2345|3456|4567|5678|abcd|bcde|qwert|asdf/i.test(password)) {
    entropy -= 10;
    feedback.push('Avoid keyboard or alphabetical sequences.');
  }
  const uniqueRatio = new Set(password).size / password.length;
  if (password.length >= 6 && uniqueRatio < 0.45) {
    entropy -= 10;
    feedback.push('Use more varied characters.');
  }

  if (password.length < 12) {
    feedback.push('Aim for at least 12 characters.');
  }
  if (!hasUpper && !hasSymbol && password.length < 16) {
    feedback.push('Mix uppercase letters, numbers, or symbols.');
  }

  entropy = Math.max(4, Math.round(entropy));

  let score: 0 | 1 | 2 | 3 | 4;
  let tier: StrengthTier;
  let label: string;
  if (entropy < 28) {
    score = 0;
    tier = 'very-weak';
    label = 'Very weak';
  } else if (entropy < 44) {
    score = 1;
    tier = 'weak';
    label = 'Weak';
  } else if (entropy < 64) {
    score = 2;
    tier = 'fair';
    label = 'Fair';
  } else if (entropy < 84) {
    score = 3;
    tier = 'strong';
    label = 'Strong';
  } else {
    score = 4;
    tier = 'excellent';
    label = 'Excellent';
  }

  return {
    score,
    tier,
    label,
    entropyBits: entropy,
    crackTime: formatCrackTime(entropy),
    feedback: feedback.slice(0, 2),
  };
}

export function getCardExpirationStatus(
  month?: string,
  year?: string
): 'ok' | 'expiring' | 'expired' {
  if (!month || !year) return 'ok';
  const m = parseInt(month, 10);
  let y = parseInt(year, 10);
  if (Number.isNaN(m) || Number.isNaN(y) || m < 1 || m > 12) return 'ok';
  if (y < 100) y += 2000;

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const monthsDiff = (y - currentYear) * 12 + (m - currentMonth);

  if (monthsDiff < 0) return 'expired';
  if (monthsDiff <= 2) return 'expiring';
  return 'ok';
}

export function analyzeWatchtower(items: VaultItem[]): {
  findings: WatchtowerFinding[];
  byItemId: Record<string, WatchtowerFinding[]>;
  counts: {
    weak: number;
    reused: number;
    no2fa: number;
    cards: number;
    stale: number;
  };
} {
  const active = items.filter((item) => !item.trashed && !item.archived);
  const findings: WatchtowerFinding[] = [];
  const passwordMap = new Map<string, VaultItem[]>();
  const now = Date.now();
  const staleThresholdMs = 365 * 24 * 60 * 60 * 1000;

  for (const item of active) {
    if (item.category === 'login' && item.password) {
      const key = item.password;
      const list = passwordMap.get(key) || [];
      list.push(item);
      passwordMap.set(key, list);

      const strength = evaluatePasswordStrength(item.password);
      if (strength.score <= 1) {
        findings.push({
          id: `${item.id}-weak`,
          itemId: item.id,
          kind: 'weak',
          severity: 'critical',
          title: 'Weak password',
          detail: `${strength.label} (${strength.entropyBits} bits entropy) · crack time: ${strength.crackTime}`,
        });
      }

      if (!item.totpSecret && item.urls && item.urls.length > 0) {
        findings.push({
          id: `${item.id}-no2fa`,
          itemId: item.id,
          kind: 'no-2fa',
          severity: 'info',
          title: 'Two-factor authentication not set',
          detail: 'Add a 2FA secret key to generate live one-time codes in Keystone.',
        });
      }

      const lastChange = new Date(item.passwordUpdatedAt || item.updatedAt).getTime();
      if (!Number.isNaN(lastChange) && now - lastChange > staleThresholdMs) {
        findings.push({
          id: `${item.id}-stale`,
          itemId: item.id,
          kind: 'stale',
          severity: 'warning',
          title: 'Password older than 1 year',
          detail: 'Consider rotating this password for better account hygiene.',
        });
      }
    }

    if (item.category === 'card') {
      const exp = getCardExpirationStatus(item.expiryMonth, item.expiryYear);
      if (exp === 'expired') {
        findings.push({
          id: `${item.id}-expired`,
          itemId: item.id,
          kind: 'expired-card',
          severity: 'critical',
          title: 'Card expired',
          detail: `Expired ${item.expiryMonth}/${item.expiryYear}. Update card details when replaced.`,
        });
      } else if (exp === 'expiring') {
        findings.push({
          id: `${item.id}-expiring`,
          itemId: item.id,
          kind: 'expiring-card',
          severity: 'warning',
          title: 'Card expiring soon',
          detail: `Expires ${item.expiryMonth}/${item.expiryYear}. Watch for a replacement card.`,
        });
      }
    }
  }

  for (const [, dupes] of passwordMap.entries()) {
    if (dupes.length > 1) {
      for (const item of dupes) {
        const others = dupes
          .filter((d) => d.id !== item.id)
          .map((d) => d.title)
          .slice(0, 2)
          .join(', ');
        findings.push({
          id: `${item.id}-reused`,
          itemId: item.id,
          kind: 'reused',
          severity: 'critical',
          title: `Reused across ${dupes.length} logins`,
          detail: `Also used for ${others}${dupes.length > 3 ? ` +${dupes.length - 3} more` : ''}.`,
        });
      }
    }
  }

  const byItemId: Record<string, WatchtowerFinding[]> = {};
  for (const f of findings) {
    if (!byItemId[f.itemId]) byItemId[f.itemId] = [];
    byItemId[f.itemId].push(f);
  }

  return {
    findings,
    byItemId,
    counts: {
      weak: findings.filter((f) => f.kind === 'weak').length,
      reused: findings.filter((f) => f.kind === 'reused').length,
      no2fa: findings.filter((f) => f.kind === 'no-2fa').length,
      cards: findings.filter(
        (f) => f.kind === 'expired-card' || f.kind === 'expiring-card'
      ).length,
      stale: findings.filter((f) => f.kind === 'stale').length,
    },
  };
}
