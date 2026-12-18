// Verbatim validation bounds synchronized with firebase-blueprint.json and firestore.rules.

export const LIMITS = {
  id: 128,
  workspaceId: 67,
  workspaceName: 100,
  displayName: 100,
  avatarStyle: 24,
  photoUrl: 512,
  email: 254,
  accountName: 80,
  institution: 80,
  categoryName: 60,
  color: 7,
  icon: 40,
  fileName: 255,
  isoDateTime: 40,
  transactionTitle: 160,
  upcomingDescription: 160,
  counterparty: 120,
  productName: 160,
  orderRef: 100,
  notesShort: 500,
  notesLong: 1000,
  auditToken: 64,
  date: 10,
  maxCentavos: 999_999_999_999,
  maxAttachmentBytes: 5_242_880,
} as const;

export const PATTERNS = {
  id: /^[a-zA-Z0-9_\-]+$/,
  workspaceId: /^ws_[a-f0-9]{64}$/,
  httpsUrl: /^https:\/\/.*$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  hexColor: /^#[0-9A-Fa-f]{6}$/,
  icon: /^[a-z0-9\-]+$/,
  avatarStyle: /^[a-z0-9\-]+$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  auditToken: /^[a-z0-9_]+$/,
} as const;

export const QUERY_LIMITS = {
  accounts: 200,
  categories: 200,
  transactions: 2000,
  transfers: 1000,
  upcomingExpenses: 500,
  budgets: 200,
  loans: 300,
  loanRepayments: 1000,
  deliveries: 500,
  auditLogs: 100,
} as const;

export function sanitizeRequiredText(value: string, maxLen: number, label: string): string {
  const trimmed = value.trim().slice(0, maxLen);
  if (trimmed.length === 0) {
    throw new Error(`${label} is required.`);
  }
  return trimmed;
}

export function sanitizeOptionalText(value: string | undefined | null, maxLen: number): string {
  if (!value) return '';
  return value.trim().slice(0, maxLen);
}

export function sanitizeHexColor(value: string | undefined | null, fallback = '#111318'): string {
  const trimmed = (value ?? '').trim();
  return PATTERNS.hexColor.test(trimmed) ? trimmed : fallback;
}

export function sanitizeIcon(value: string | undefined | null, fallback = 'tag'): string {
  const trimmed = (value ?? '').trim().toLowerCase().replace(/[^a-z0-9\-]/g, '').slice(0, LIMITS.icon);
  return trimmed.length > 0 && PATTERNS.icon.test(trimmed) ? trimmed : fallback;
}

export function sanitizePhotoUrl(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length > 0 && trimmed.length <= LIMITS.photoUrl && PATTERNS.httpsUrl.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function sanitizeDate(value: string, label: string): string {
  const trimmed = value.trim();
  if (!PATTERNS.date.test(trimmed)) {
    throw new Error(`${label} must use YYYY-MM-DD format.`);
  }
  return trimmed;
}

export function sanitizeNullableDate(value: string | null | undefined, label: string): string | null {
  if (!value || !value.trim()) return null;
  return sanitizeDate(value, label);
}

export function sanitizeId(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.id || !PATTERNS.id.test(trimmed)) {
    throw new Error(`Invalid ${label} identifier.`);
  }
  return trimmed;
}

export function sanitizeNullableId(value: string | null | undefined, label: string): string | null {
  if (!value || !value.trim()) return null;
  return sanitizeId(value, label);
}

export function assertIntCentavos(value: number, opts: { min: number; max?: number; label: string }): number {
  const rounded = Math.round(value);
  const max = opts.max ?? LIMITS.maxCentavos;
  if (!Number.isSafeInteger(rounded) || rounded < opts.min || rounded > max) {
    throw new Error(`${opts.label} must be a valid amount.`);
  }
  return rounded;
}

export function toDeterministicId(prefix: string, raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const combined = `${prefix}-${slug || 'item'}`.slice(0, LIMITS.id);
  return PATTERNS.id.test(combined) ? combined : `${prefix}-item`;
}
