import { ItemCategory, VaultItem } from '../types/vault';
import { createId } from './crypto';
import { sanitizeExternalUrl } from './storage';

/**
 * RFC 4180 CSV parser supporting UTF-8 BOM, quoted fields, escaped quotes (""),
 * embedded commas, and multi-line values.
 */
export function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

type FieldKey =
  | 'title'
  | 'category'
  | 'username'
  | 'email'
  | 'password'
  | 'url'
  | 'notes'
  | 'tags'
  | 'otp';

const HEADER_ALIASES: Record<FieldKey, Set<string>> = {
  title: new Set(['標題', '标题', '名稱', '名称', 'title', 'name', 'account name', 'entry']),
  category: new Set(['類目', '类目', '類別', '类别', '分類', '分类', 'category', 'group', 'folder', 'type']),
  username: new Set(['用戶名', '用户名', '帳號', '账号', '使用者名稱', '使用者', 'username', 'user', 'login', 'login_username', 'account']),
  email: new Set(['電郵', '電郵地址', '電子郵件', '邮箱', '电子邮件', 'email', 'e-mail']),
  password: new Set(['密碼', '密码', 'password', 'pass', 'login_password']),
  url: new Set(['網站', '网站', '網址', '网址', 'url', 'website', 'link', 'domain', 'login_uri', 'uri']),
  notes: new Set(['註釋', '注释', '備註', '备注', '說明', '说明', 'notes', 'note', 'comment', 'comments', 'description']),
  tags: new Set(['標籤', '标签', 'tags', 'tag']),
  otp: new Set(['otp', 'totp', '2fa', 'login_totp']),
};

function matchHeader(raw: string): FieldKey | null {
  const normalized = raw.replace(/^\uFEFF/, '').trim().toLowerCase();
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as [FieldKey, Set<string>][]) {
    if (aliases.has(normalized)) {
      return key;
    }
  }
  return null;
}

const CATEGORY_MAP: Record<string, ItemCategory> = {
  login: 'login',
  logins: 'login',
  password: 'login',
  card: 'card',
  'credit card': 'card',
  credit_card: 'card',
  '信用卡': 'card',
  note: 'note',
  notes: 'note',
  'secure note': 'note',
  secure_note: 'note',
  '筆記': 'note',
  '安全筆記': 'note',
  identity: 'identity',
  '身份': 'identity',
  ssh: 'ssh_key',
  'ssh key': 'ssh_key',
  ssh_key: 'ssh_key',
  api: 'api_credential',
  'api credential': 'api_credential',
  api_credential: 'api_credential',
  wifi: 'wifi',
  'wi-fi': 'wifi',
  '無線網路': 'wifi',
};

function normalizeTags(rawCategory: string, rawTags: string): string[] {
  const set = new Set<string>();

  const cleanCat = rawCategory.trim();
  if (cleanCat && !CATEGORY_MAP[cleanCat.toLowerCase()]) {
    set.add(cleanCat.toLowerCase());
  }

  for (const part of rawTags.split(/[;,]/)) {
    const t = part.trim().toLowerCase();
    if (t) set.add(t);
  }

  return Array.from(set);
}

export interface CsvImportResult {
  items: VaultItem[];
  skipped: number;
  formatLabel: string;
}

export function importVaultItemsFromCsv(csvText: string, defaultVaultId: string): CsvImportResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV file must contain a header row and at least one data row.');
  }

  const headerRow = rows[0];
  const columnMap: Partial<Record<FieldKey, number>> = {};
  headerRow.forEach((cell, idx) => {
    const matched = matchHeader(cell);
    if (matched && columnMap[matched] === undefined) {
      columnMap[matched] = idx;
    }
  });

  if (columnMap.title === undefined && columnMap.username === undefined && columnMap.password === undefined) {
    throw new Error(
      'Unrecognized CSV headers. Expected PasswordSafe columns ("標題","類目","用戶名","密碼","網站","註釋") or standard Title/Username/Password headers.'
    );
  }

  const isPasswordSafeChinese = headerRow.some((h) => {
    const t = h.replace(/^\uFEFF/, '').trim();
    return t === '標題' || t === '類目' || t === '用戶名' || t === '註釋';
  });

  const getCell = (row: string[], key: FieldKey): string => {
    const idx = columnMap[key];
    if (idx === undefined || idx >= row.length) return '';
    return row[idx].trim();
  };

  const now = new Date().toISOString();
  const items: VaultItem[] = [];
  let skipped = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const titleRaw = getCell(row, 'title');
    const categoryRaw = getCell(row, 'category');
    const username = getCell(row, 'username');
    const email = getCell(row, 'email');
    const password = columnMap.password !== undefined ? (row[columnMap.password] ?? '') : '';
    const urlRaw = getCell(row, 'url');
    const notes = columnMap.notes !== undefined ? (row[columnMap.notes] ?? '').trim() : '';
    const tagsRaw = getCell(row, 'tags');
    const otp = getCell(row, 'otp');

    if (!titleRaw && !username && !password && !notes && !urlRaw) {
      skipped += 1;
      continue;
    }

    const mappedCategory: ItemCategory =
      CATEGORY_MAP[categoryRaw.trim().toLowerCase()] || 'login';
    const tags = normalizeTags(categoryRaw, tagsRaw);
    const title = titleRaw || username || urlRaw || 'Imported item';

    const safeUrl = sanitizeExternalUrl(urlRaw);
    const urls = urlRaw ? [safeUrl || urlRaw] : [];

    const item: VaultItem = {
      id: createId('item'),
      vaultId: defaultVaultId,
      category: mappedCategory,
      title,
      favorite: false,
      archived: false,
      trashed: false,
      tags,
      notes,
      createdAt: now,
      updatedAt: now,
      customFields: [],
    };

    if (mappedCategory === 'login') {
      item.username = username || undefined;
      item.email = email || undefined;
      item.password = password || undefined;
      item.passwordUpdatedAt = password ? now : undefined;
      item.urls = urls;
      item.totpSecret = otp || undefined;
    } else if (mappedCategory === 'wifi') {
      item.networkName = username || title;
      item.networkPassword = password || undefined;
      item.routerUrl = safeUrl || urlRaw || undefined;
    } else if (mappedCategory === 'api_credential') {
      item.apiKey = username || undefined;
      item.apiSecret = password || undefined;
      item.apiEndpoint = safeUrl || urlRaw || undefined;
    } else if (mappedCategory === 'card') {
      item.cardholderName = username || undefined;
      item.cardNumber = password || undefined;
    }

    items.push(item);
  }

  return {
    items,
    skipped,
    formatLabel: isPasswordSafeChinese ? 'PasswordSafe CSV' : 'CSV',
  };
}
