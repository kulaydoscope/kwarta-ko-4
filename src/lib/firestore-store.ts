import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import {
  ApiError,
  createIdempotencyKey,
  getCachedAttachmentMeta,
} from './api.ts';
import { db, handleFirestoreError, indexedDbCacheEnabled, OperationType } from './firebase.ts';
import type { ParsedBackup } from '../shared/backup.ts';
import { isValidWorkspaceId, normalizeAvatarStyle, validateWorkspaceName } from '../shared/workspace.ts';
import { computeAccountBalances } from '../shared/finance.ts';
import {
  ALLOWED_ATTACHMENT_MIMES,
  DEFAULT_CATEGORIES,
  type Account,
  type AccountType,
  type AttachmentMeta,
  type AvatarStyle,
  type BootstrapData,
  type Budget,
  type BudgetPeriod,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type DateFormatPattern,
  type Delivery,
  type DeliveryPlatform,
  type DeliveryStatus,
  type ImportBackupSummary,
  type Loan,
  type LoanDirection,
  type LoanRepayment,
  type LoanStatus,
  type PaymentStatus,
  type RepaymentStatus,
  type ThemePreference,
  type Transaction,
  type TransactionKind,
  type Transfer,
  type UpcomingExpense,
  type UserProfile,
} from '../shared/types.ts';
import {
  assertIntCentavos,
  LIMITS,
  PATTERNS,
  QUERY_LIMITS,
  sanitizeDate,
  sanitizeHexColor,
  sanitizeIcon,
  sanitizeId,
  sanitizeNullableDate,
  sanitizeNullableId,
  sanitizeOptionalText,
  sanitizeRequiredText,
  toDeterministicId,
} from '../shared/validation.ts';

export interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

const VALID_CURRENCIES: ReadonlySet<string> = new Set(['PHP', 'USD', 'EUR', 'SGD', 'JPY', 'GBP']);
const VALID_DATE_FORMATS: ReadonlySet<string> = new Set(['MMM d, yyyy', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy']);
const VALID_THEMES: ReadonlySet<string> = new Set(['light', 'dark', 'blue-dark', 'system']);
const VALID_AVATAR_STYLES: ReadonlySet<string> = new Set([
  'obsidian',
  'slate',
  'cobalt',
  'indigo',
  'teal',
  'emerald',
  'amber',
  'rose',
]);
const VALID_ACCOUNT_TYPES: ReadonlySet<string> = new Set(['bank', 'ewallet', 'cash', 'credit', 'savings', 'other']);
const VALID_CATEGORY_KINDS: ReadonlySet<string> = new Set(['income', 'expense']);
const VALID_BUDGET_PERIODS: ReadonlySet<string> = new Set(['weekly', 'monthly', 'yearly']);
const VALID_LOAN_DIRECTIONS: ReadonlySet<string> = new Set(['borrowed', 'lent']);
const VALID_LOAN_STATUSES: ReadonlySet<string> = new Set(['active', 'settled']);
const VALID_REPAYMENT_STATUSES: ReadonlySet<string> = new Set(['completed', 'scheduled']);
const VALID_PLATFORMS: ReadonlySet<string> = new Set(['Shopee', 'TikTok Shop']);
const VALID_DELIVERY_STATUSES: ReadonlySet<string> = new Set([
  'ordered',
  'to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
]);
const VALID_PAYMENT_STATUSES: ReadonlySet<string> = new Set(['paid', 'unpaid']);
const VALID_MIMES: ReadonlySet<string> = new Set(ALLOWED_ATTACHMENT_MIMES);

// --- Helpers ---

function tsToIso(value: unknown, fallback = new Date().toISOString()): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.length >= 10) return value;
  return fallback;
}

function nullableTsToIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return tsToIso(value);
}

function isTransientFirestoreError(err: unknown): boolean {
  if (err instanceof ApiError) return false;
  const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
  return code === 'unavailable' || code === 'aborted' || code === 'deadline-exceeded';
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isTransientFirestoreError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        throw err;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

function wrapFs<T>(fn: () => Promise<T>, op: OperationType, path: string): Promise<T> {
  return withRetry(fn, 2).catch((err) => {
    if (err instanceof ApiError) throw err;
    handleFirestoreError(err, op, path);
  });
}

function check<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw new ApiError(400, err instanceof Error ? err.message : 'Invalid input.', 'VALIDATION_ERROR');
  }
}

function assertEnum<T extends string>(value: unknown, allowed: ReadonlySet<string>, label: string): T {
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new ApiError(400, `Invalid ${label}.`, 'VALIDATION_ERROR');
  }
  return value as T;
}

function resolveDocId(key?: string): string {
  if (key && key.length >= 1 && key.length <= LIMITS.id && PATTERNS.id.test(key)) {
    return key;
  }
  return createIdempotencyKey();
}

function normalizeAttachment(
  attachmentId: string | null | undefined,
  attachment: AttachmentMeta | null | undefined,
): { attachmentId: string | null; attachment: AttachmentMeta | null } {
  if (!attachmentId || !attachmentId.trim()) {
    return { attachmentId: null, attachment: null };
  }
  const cleanId = attachmentId.trim();
  const meta = attachment ?? getCachedAttachmentMeta(cleanId);
  if (
    !meta ||
    !PATTERNS.id.test(cleanId) ||
    cleanId.length > LIMITS.id ||
    meta.id !== cleanId ||
    !VALID_MIMES.has(meta.mimeType) ||
    !Number.isSafeInteger(Math.round(meta.sizeBytes)) ||
    meta.sizeBytes < 1 ||
    meta.sizeBytes > LIMITS.maxAttachmentBytes
  ) {
    return { attachmentId: null, attachment: null };
  }
  const fileName = sanitizeOptionalText(meta.fileName, LIMITS.fileName) || 'attachment';
  const createdAt =
    typeof meta.createdAt === 'string' && meta.createdAt.length >= 10 && meta.createdAt.length <= LIMITS.isoDateTime
      ? meta.createdAt
      : new Date().toISOString();
  return {
    attachmentId: cleanId,
    attachment: {
      id: cleanId,
      fileName,
      mimeType: meta.mimeType,
      sizeBytes: Math.round(meta.sizeBytes),
      createdAt,
    },
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function workspaceDocRef(workspaceId: string) {
  return doc(db, 'workspaces', workspaceId);
}

function userDocRef(uid: string) {
  return workspaceDocRef(uid);
}

function subCol(uid: string, name: string) {
  return collection(db, 'workspaces', uid, name);
}

function subDoc(uid: string, name: string, id: string) {
  return doc(db, 'workspaces', uid, name, id);
}

function auditPayload(uid: string, action: string, entityType: string, entityId: string) {
  const safeAction = action.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, LIMITS.auditToken) || 'update';
  const safeEntity = entityType.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, LIMITS.auditToken) || 'record';
  const safeId = PATTERNS.id.test(entityId) ? entityId.slice(0, LIMITS.id) : 'record';
  return {
    userId: uid,
    action: safeAction,
    entityType: safeEntity,
    entityId: safeId,
    createdAt: serverTimestamp(),
  };
}

function getSavedLocalTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem('kwartako_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'blue-dark' || saved === 'system') return saved;
  } catch {
    // Ignore restricted storage.
  }
  return 'system';
}

// --- Document Mappers ---

export function mapUserProfile(uid: string, data: DocumentData, fallbackWorkspaceName = ''): UserProfile {
  const displayName =
    typeof data.displayName === 'string' && data.displayName.trim()
      ? data.displayName.trim()
      : fallbackWorkspaceName || 'KwartaKo User';
  const workspaceName =
    typeof data.workspaceName === 'string' && data.workspaceName.trim()
      ? data.workspaceName.trim()
      : fallbackWorkspaceName || displayName;
  return {
    id: uid,
    email: '',
    workspaceName,
    displayName,
    avatarStyle: normalizeAvatarStyle(data.avatarStyle),
    photoUrl: null,
    authProvider: 'name',
    currencyCode: (VALID_CURRENCIES.has(data.currencyCode) ? data.currencyCode : 'PHP') as CurrencyCode,
    dateFormat: (VALID_DATE_FORMATS.has(data.dateFormat) ? data.dateFormat : 'MMM d, yyyy') as DateFormatPattern,
    theme: (VALID_THEMES.has(data.theme) ? data.theme : 'system') as ThemePreference,
    syncVersion: typeof data.syncVersion === 'number' ? data.syncVersion : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapAccount(id: string, data: DocumentData): Account {
  return {
    id,
    name: String(data.name ?? ''),
    accountType: (VALID_ACCOUNT_TYPES.has(data.accountType) ? data.accountType : 'other') as AccountType,
    institution: String(data.institution ?? 'Custom'),
    openingBalanceCentavos: typeof data.openingBalanceCentavos === 'number' ? Math.trunc(data.openingBalanceCentavos) : 0,
    color: typeof data.color === 'string' ? data.color : '#111318',
    notes: typeof data.notes === 'string' ? data.notes : '',
    isArchived: Boolean(data.isArchived),
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapCategory(id: string, data: DocumentData): Category {
  return {
    id,
    name: String(data.name ?? ''),
    kind: (data.kind === 'income' ? 'income' : 'expense') as CategoryKind,
    color: typeof data.color === 'string' ? data.color : '#111318',
    icon: typeof data.icon === 'string' ? data.icon : 'tag',
    isDefault: Boolean(data.isDefault),
    isArchived: Boolean(data.isArchived),
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapTransaction(id: string, data: DocumentData): Transaction {
  return {
    id,
    kind: (data.kind === 'income' ? 'income' : 'expense') as TransactionKind,
    amountCentavos: typeof data.amountCentavos === 'number' ? Math.trunc(data.amountCentavos) : 0,
    title: String(data.title ?? ''),
    categoryId: typeof data.categoryId === 'string' ? data.categoryId : null,
    accountId: typeof data.accountId === 'string' ? data.accountId : null,
    transactionDate: String(data.transactionDate ?? ''),
    paymentStatus: (data.paymentStatus === 'unpaid' ? 'unpaid' : 'paid') as PaymentStatus,
    notes: typeof data.notes === 'string' ? data.notes : '',
    attachmentId: typeof data.attachmentId === 'string' ? data.attachmentId : null,
    attachment: data.attachment && typeof data.attachment === 'object' ? (data.attachment as AttachmentMeta) : null,
    upcomingExpenseId: typeof data.upcomingExpenseId === 'string' ? data.upcomingExpenseId : null,
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapTransfer(id: string, data: DocumentData): Transfer {
  return {
    id,
    fromAccountId: String(data.fromAccountId ?? ''),
    toAccountId: String(data.toAccountId ?? ''),
    amountCentavos: typeof data.amountCentavos === 'number' ? Math.trunc(data.amountCentavos) : 0,
    transferDate: String(data.transferDate ?? ''),
    notes: typeof data.notes === 'string' ? data.notes : '',
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapUpcoming(id: string, data: DocumentData): UpcomingExpense {
  return {
    id,
    description: String(data.description ?? ''),
    amountCentavos: typeof data.amountCentavos === 'number' ? Math.trunc(data.amountCentavos) : 0,
    categoryId: typeof data.categoryId === 'string' ? data.categoryId : null,
    accountId: typeof data.accountId === 'string' ? data.accountId : null,
    dueDate: String(data.dueDate ?? ''),
    status: data.status === 'paid' ? 'paid' : 'upcoming',
    paidTransactionId: typeof data.paidTransactionId === 'string' ? data.paidTransactionId : null,
    paidAt: nullableTsToIso(data.paidAt),
    notes: typeof data.notes === 'string' ? data.notes : '',
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapBudget(id: string, data: DocumentData): Budget {
  return {
    id,
    categoryId: String(data.categoryId ?? ''),
    amountCentavos: typeof data.amountCentavos === 'number' ? Math.trunc(data.amountCentavos) : 0,
    period: (VALID_BUDGET_PERIODS.has(data.period) ? data.period : 'monthly') as BudgetPeriod,
    notes: typeof data.notes === 'string' ? data.notes : '',
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapLoan(id: string, data: DocumentData): Loan {
  return {
    id,
    direction: (data.direction === 'lent' ? 'lent' : 'borrowed') as LoanDirection,
    counterparty: String(data.counterparty ?? ''),
    principalCentavos: typeof data.principalCentavos === 'number' ? Math.trunc(data.principalCentavos) : 0,
    startDate: String(data.startDate ?? ''),
    dueDate: typeof data.dueDate === 'string' ? data.dueDate : null,
    status: (data.status === 'settled' ? 'settled' : 'active') as LoanStatus,
    notes: typeof data.notes === 'string' ? data.notes : '',
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapLoanRepayment(id: string, data: DocumentData): LoanRepayment {
  return {
    id,
    loanId: String(data.loanId ?? ''),
    amountCentavos: typeof data.amountCentavos === 'number' ? Math.trunc(data.amountCentavos) : 0,
    repaymentDate: String(data.repaymentDate ?? ''),
    status: (data.status === 'scheduled' ? 'scheduled' : 'completed') as RepaymentStatus,
    accountId: typeof data.accountId === 'string' ? data.accountId : null,
    notes: typeof data.notes === 'string' ? data.notes : '',
    createdAt: tsToIso(data.createdAt),
  };
}

export function mapDelivery(id: string, data: DocumentData): Delivery {
  return {
    id,
    platform: (data.platform === 'TikTok Shop' ? 'TikTok Shop' : 'Shopee') as DeliveryPlatform,
    productName: String(data.productName ?? ''),
    orderRef: typeof data.orderRef === 'string' ? data.orderRef : '',
    orderDate: String(data.orderDate ?? ''),
    expectedArrivalDate: typeof data.expectedArrivalDate === 'string' ? data.expectedArrivalDate : null,
    actualArrivalDate: typeof data.actualArrivalDate === 'string' ? data.actualArrivalDate : null,
    amountCentavos: typeof data.amountCentavos === 'number' ? Math.trunc(data.amountCentavos) : 0,
    status: (VALID_DELIVERY_STATUSES.has(data.status) ? data.status : 'ordered') as DeliveryStatus,
    notes: typeof data.notes === 'string' ? data.notes : '',
    attachmentId: typeof data.attachmentId === 'string' ? data.attachmentId : null,
    attachment: data.attachment && typeof data.attachment === 'object' ? (data.attachment as AttachmentMeta) : null,
    version: typeof data.version === 'number' ? data.version : 1,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

// --- Client-side Sorting (keeps Firestore queries free of composite index requirements) ---

export function sortAccounts(items: Account[]): Account[] {
  return [...items].sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.createdAt.localeCompare(b.createdAt));
}

export function sortCategories(items: Category[]): Category[] {
  return [...items].sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind.localeCompare(b.kind),
  );
}

export function sortTransactions(items: Transaction[]): Transaction[] {
  return [...items].sort(
    (a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt),
  );
}

export function sortTransfers(items: Transfer[]): Transfer[] {
  return [...items].sort(
    (a, b) => b.transferDate.localeCompare(a.transferDate) || b.createdAt.localeCompare(a.createdAt),
  );
}

export function sortUpcoming(items: UpcomingExpense[]): UpcomingExpense[] {
  return [...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt));
}

export function sortBudgets(items: Budget[]): Budget[] {
  return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function sortLoans(items: Loan[]): Loan[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function sortLoanRepayments(items: LoanRepayment[]): LoanRepayment[] {
  return [...items].sort(
    (a, b) => b.repaymentDate.localeCompare(a.repaymentDate) || b.createdAt.localeCompare(a.createdAt),
  );
}

export function sortDeliveries(items: Delivery[]): Delivery[] {
  return [...items].sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.createdAt.localeCompare(a.createdAt));
}

// --- Bounded Queries ---

export function scopedCollectionQuery(uid: string, name: keyof typeof QUERY_LIMITS) {
  return query(subCol(uid, name), where('userId', '==', uid), limit(QUERY_LIMITS[name]));
}

export async function fetchAllWorkspaceData(uid: string, workspaceName = ''): Promise<BootstrapData> {
  const [
    userSnap,
    accSnap,
    catSnap,
    txSnap,
    trSnap,
    upSnap,
    budSnap,
    loanSnap,
    repSnap,
    delSnap,
  ] = await Promise.all([
    wrapFs(() => getDoc(userDocRef(uid)), OperationType.GET, `workspaces/${uid}`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'accounts')), OperationType.LIST, `workspaces/${uid}/accounts`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'categories')), OperationType.LIST, `workspaces/${uid}/categories`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'transactions')), OperationType.LIST, `workspaces/${uid}/transactions`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'transfers')), OperationType.LIST, `workspaces/${uid}/transfers`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'upcomingExpenses')), OperationType.LIST, `workspaces/${uid}/upcomingExpenses`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'budgets')), OperationType.LIST, `workspaces/${uid}/budgets`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'loans')), OperationType.LIST, `workspaces/${uid}/loans`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'loanRepayments')), OperationType.LIST, `workspaces/${uid}/loanRepayments`),
    wrapFs(() => getDocs(scopedCollectionQuery(uid, 'deliveries')), OperationType.LIST, `workspaces/${uid}/deliveries`),
  ]);

  if (!userSnap.exists()) {
    throw new ApiError(404, 'Workspace profile not found.', 'NOT_FOUND');
  }
  const profile = mapUserProfile(uid, userSnap.data(), workspaceName);
  return {
    user: profile,
    accounts: sortAccounts(accSnap.docs.map((d) => mapAccount(d.id, d.data()))),
    categories: sortCategories(catSnap.docs.map((d) => mapCategory(d.id, d.data()))),
    transactions: sortTransactions(txSnap.docs.map((d) => mapTransaction(d.id, d.data()))),
    transfers: sortTransfers(trSnap.docs.map((d) => mapTransfer(d.id, d.data()))),
    upcomingExpenses: sortUpcoming(upSnap.docs.map((d) => mapUpcoming(d.id, d.data()))),
    budgets: sortBudgets(budSnap.docs.map((d) => mapBudget(d.id, d.data()))),
    loans: sortLoans(loanSnap.docs.map((d) => mapLoan(d.id, d.data()))),
    loanRepayments: sortLoanRepayments(repSnap.docs.map((d) => mapLoanRepayment(d.id, d.data()))),
    deliveries: sortDeliveries(delSnap.docs.map((d) => mapDelivery(d.id, d.data()))),
    syncVersion: profile.syncVersion,
    serverTime: new Date().toISOString(),
  };
}

// --- Workspace Initialization & Default Categories ---

async function seedDefaultCategoriesIfNeeded(uid: string, markSeededFlag = true): Promise<void> {
  const existingSnap = await wrapFs(
    () => getDocs(scopedCollectionQuery(uid, 'categories')),
    OperationType.LIST,
    `workspaces/${uid}/categories`,
  );
  const existingIds = new Set(existingSnap.docs.map((d) => d.id));
  const missing = DEFAULT_CATEGORIES.map((c) => ({
    ...c,
    id: toDeterministicId(`cat-${c.kind}`, c.name),
  })).filter((c) => !existingIds.has(c.id));

  try {
    // Chunk into batches <= 8 docs to stay well inside Firestore per-batch rule lookup limits.
    for (const part of chunk(missing, 8)) {
      const batch = writeBatch(db);
      for (const c of part) {
        batch.set(subDoc(uid, 'categories', c.id), {
          userId: uid,
          name: sanitizeRequiredText(c.name, LIMITS.categoryName, 'Category name'),
          kind: c.kind,
          color: sanitizeHexColor(c.color),
          icon: sanitizeIcon(c.icon),
          isDefault: true,
          isArchived: false,
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    if (markSeededFlag) {
      await updateDoc(userDocRef(uid), {
        categoriesSeeded: true,
        syncVersion: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (markSeededFlag) {
      const latest = await getDoc(userDocRef(uid)).catch(() => null);
      if (latest?.exists() && Boolean(latest.data().categoriesSeeded)) {
        return;
      }
    }
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${uid}/categories`);
  }
}

export async function createIsolatedWorkspace(
  workspaceId: string,
  rawName: string,
  avatarStyle: AvatarStyle = 'obsidian',
): Promise<UserProfile> {
  if (!isValidWorkspaceId(workspaceId)) {
    throw new ApiError(400, 'Invalid workspace identifier.', 'VALIDATION_ERROR');
  }
  const checked = validateWorkspaceName(rawName);
  if (!checked.ok) {
    throw new ApiError(400, checked.error, 'VALIDATION_ERROR');
  }
  const safeName = sanitizeRequiredText(checked.workspaceName, LIMITS.workspaceName, 'Name');
  const safeAvatar = assertEnum<AvatarStyle>(normalizeAvatarStyle(avatarStyle), VALID_AVATAR_STYLES, 'avatar style');
  const initialTheme = getSavedLocalTheme();
  const wsRef = workspaceDocRef(workspaceId);
  const nowIso = new Date().toISOString();

  const payload = {
    userId: workspaceId,
    workspaceName: safeName,
    displayName: safeName,
    avatarStyle: safeAvatar,
    authProvider: 'name' as const,
    currencyCode: 'PHP' as const,
    dateFormat: 'MMM d, yyyy' as const,
    theme: initialTheme,
    categoriesSeeded: false,
    syncVersion: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // When offline with IndexedDB persistence, queue the workspace write locally without hanging on server ack.
  if (typeof navigator !== 'undefined' && !navigator.onLine && indexedDbCacheEnabled) {
    void setDoc(wsRef, payload).catch((err) => console.error('Offline workspace create queued error:', err));
    for (const part of chunk(
      DEFAULT_CATEGORIES.map((c) => ({ ...c, id: toDeterministicId(`cat-${c.kind}`, c.name) })),
      8,
    )) {
      const batch = writeBatch(db);
      for (const c of part) {
        batch.set(subDoc(workspaceId, 'categories', c.id), {
          userId: workspaceId,
          name: sanitizeRequiredText(c.name, LIMITS.categoryName, 'Category name'),
          kind: c.kind,
          color: sanitizeHexColor(c.color),
          icon: sanitizeIcon(c.icon),
          isDefault: true,
          isArchived: false,
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      void batch.commit().catch(() => {});
    }
    void updateDoc(wsRef, {
      categoriesSeeded: true,
      syncVersion: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    return {
      id: workspaceId,
      email: '',
      workspaceName: safeName,
      displayName: safeName,
      avatarStyle: safeAvatar,
      photoUrl: null,
      authProvider: 'name',
      currencyCode: 'PHP',
      dateFormat: 'MMM d, yyyy',
      theme: initialTheme,
      syncVersion: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  await wrapFs(() => setDoc(wsRef, payload), OperationType.CREATE, `workspaces/${workspaceId}`);
  await seedDefaultCategoriesIfNeeded(workspaceId, true);
  const snap = await wrapFs(() => getDoc(wsRef), OperationType.GET, `workspaces/${workspaceId}`);
  return mapUserProfile(workspaceId, snap.data() ?? payload, safeName);
}

export async function loadExistingWorkspace(workspaceId: string, fallbackName = ''): Promise<UserProfile> {
  if (!isValidWorkspaceId(workspaceId)) {
    throw new ApiError(400, 'Invalid workspace identifier.', 'VALIDATION_ERROR');
  }
  const wsRef = workspaceDocRef(workspaceId);
  let snap = await wrapFs(() => getDoc(wsRef), OperationType.GET, `workspaces/${workspaceId}`);
  if (!snap.exists()) {
    throw new ApiError(404, 'No workspace found for that recovery key.', 'NOT_FOUND');
  }
  const isSeeded = Boolean(snap.data().categoriesSeeded);
  if (!isSeeded) {
    await seedDefaultCategoriesIfNeeded(workspaceId, true);
    snap = await wrapFs(() => getDoc(wsRef), OperationType.GET, `workspaces/${workspaceId}`);
  }
  return mapUserProfile(workspaceId, snap.data() ?? {}, fallbackName);
}

/** Legacy helper kept solely for automatic migration of prior-turn single-name workspaces. */
export async function ensureNamedWorkspace(rawName: string): Promise<UserProfile> {
  const checked = validateWorkspaceName(rawName);
  if (!checked.ok) {
    throw new ApiError(400, checked.error, 'VALIDATION_ERROR');
  }
  const { workspaceId, workspaceName } = checked;
  const wsRef = workspaceDocRef(workspaceId);

  let snap = await wrapFs(() => getDoc(wsRef), OperationType.GET, `workspaces/${workspaceId}`);
  let categoriesSeeded = false;
  let mutated = false;

  if (!snap.exists()) {
    const safeName = sanitizeRequiredText(workspaceName, LIMITS.workspaceName, 'Name');
    const initialTheme = getSavedLocalTheme();
    try {
      await setDoc(wsRef, {
        userId: workspaceId,
        workspaceName: safeName,
        displayName: safeName,
        avatarStyle: 'obsidian',
        authProvider: 'name',
        currencyCode: 'PHP',
        dateFormat: 'MMM d, yyyy',
        theme: initialTheme,
        categoriesSeeded: false,
        syncVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      mutated = true;
    } catch (err) {
      const retrySnap = await getDoc(wsRef).catch(() => null);
      if (retrySnap?.exists()) {
        snap = retrySnap;
        categoriesSeeded = Boolean(retrySnap.data().categoriesSeeded);
      } else {
        handleFirestoreError(err, OperationType.CREATE, `workspaces/${workspaceId}`);
      }
    }
  } else {
    categoriesSeeded = Boolean(snap.data().categoriesSeeded);
  }

  if (!categoriesSeeded) {
    await seedDefaultCategoriesIfNeeded(workspaceId, true);
    mutated = true;
  }

  if (mutated || !snap.exists()) {
    snap = await wrapFs(() => getDoc(wsRef), OperationType.GET, `workspaces/${workspaceId}`);
  }
  return mapUserProfile(workspaceId, snap.data() ?? {}, workspaceName);
}

// --- Profile ---

export async function updateUserProfile(
  uid: string,
  current: UserProfile,
  input: {
    displayName?: string;
    avatarStyle?: AvatarStyle;
    currencyCode?: CurrencyCode;
    dateFormat?: DateFormatPattern;
    theme?: ThemePreference;
  },
): Promise<{ user: UserProfile; syncVersion: number }> {
  const patch: Record<string, unknown> = {};
  let nextDisplayName = current.displayName;
  let nextAvatarStyle = normalizeAvatarStyle(current.avatarStyle);
  let nextCurrency = current.currencyCode;
  let nextDateFormat = current.dateFormat;
  let nextTheme = current.theme;

  if (input.displayName !== undefined) {
    const clean = check(() => sanitizeRequiredText(input.displayName!, LIMITS.displayName, 'Display name'));
    if (clean !== current.displayName) {
      patch.displayName = clean;
      nextDisplayName = clean;
    }
  }
  if (input.avatarStyle !== undefined) {
    const clean = assertEnum<AvatarStyle>(input.avatarStyle, VALID_AVATAR_STYLES, 'avatar style');
    if (clean !== nextAvatarStyle) {
      patch.avatarStyle = clean;
      nextAvatarStyle = clean;
    }
  }
  if (input.currencyCode !== undefined) {
    const clean = assertEnum<CurrencyCode>(input.currencyCode, VALID_CURRENCIES, 'currency code');
    if (clean !== current.currencyCode) {
      patch.currencyCode = clean;
      nextCurrency = clean;
    }
  }
  if (input.dateFormat !== undefined) {
    const clean = assertEnum<DateFormatPattern>(input.dateFormat, VALID_DATE_FORMATS, 'date format');
    if (clean !== current.dateFormat) {
      patch.dateFormat = clean;
      nextDateFormat = clean;
    }
  }
  if (input.theme !== undefined) {
    const clean = assertEnum<ThemePreference>(input.theme, VALID_THEMES, 'theme');
    if (clean !== current.theme) {
      patch.theme = clean;
      nextTheme = clean;
    }
  }

  if (Object.keys(patch).length === 0) {
    return { user: current, syncVersion: current.syncVersion };
  }

  patch.syncVersion = increment(1);
  patch.updatedAt = serverTimestamp();

  const batch = writeBatch(db);
  batch.update(userDocRef(uid), patch);
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update_profile', 'workspace', uid));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, `workspaces/${uid}`);

  const nextSync = current.syncVersion + 1;
  return {
    user: {
      ...current,
      displayName: nextDisplayName,
      avatarStyle: nextAvatarStyle,
      currencyCode: nextCurrency,
      dateFormat: nextDateFormat,
      theme: nextTheme,
      syncVersion: nextSync,
      updatedAt: new Date().toISOString(),
    },
    syncVersion: nextSync,
  };
}

// --- Accounts ---

export async function createAccountDoc(
  uid: string,
  input: Omit<Account, 'id' | 'isArchived' | 'version' | 'createdAt' | 'updatedAt'>,
  key?: string,
): Promise<{ account: Account }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'accounts', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { account: mapAccount(existing.id, existing.data()) };
  }

  const name = check(() => sanitizeRequiredText(input.name, LIMITS.accountName, 'Account name'));
  const accountType = assertEnum<AccountType>(input.accountType, VALID_ACCOUNT_TYPES, 'account type');
  const institution = sanitizeOptionalText(input.institution, LIMITS.institution) || 'Custom';
  const openingBalanceCentavos = check(() =>
    assertIntCentavos(input.openingBalanceCentavos, {
      min: -LIMITS.maxCentavos,
      max: LIMITS.maxCentavos,
      label: 'Opening balance',
    }),
  );
  const color = sanitizeHexColor(input.color);
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesShort);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    name,
    accountType,
    institution,
    openingBalanceCentavos,
    color,
    notes,
    isArchived: false,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'account', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    account: {
      id,
      name,
      accountType,
      institution,
      openingBalanceCentavos,
      color,
      notes,
      isArchived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateAccountDoc(
  uid: string,
  id: string,
  input: Partial<Account> & { expectedVersion?: number },
): Promise<{ account: Account }> {
  const cleanId = check(() => sanitizeId(id, 'account'));
  const ref = subDoc(uid, 'accounts', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Account not found.', 'NOT_FOUND');
  const existing = mapAccount(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This account was updated on another device. Refreshing.', 'CONFLICT');
  }

  const nextVersion = existing.version + 1;
  const isArchiveToggleOnly =
    input.isArchived !== undefined &&
    input.name === undefined &&
    input.accountType === undefined &&
    input.institution === undefined &&
    input.openingBalanceCentavos === undefined &&
    input.color === undefined &&
    input.notes === undefined;

  let updated: Account;
  const patch: Record<string, unknown> = { version: nextVersion, updatedAt: serverTimestamp() };

  if (isArchiveToggleOnly) {
    const nextArchived = Boolean(input.isArchived);
    if (nextArchived === existing.isArchived) return { account: existing };
    patch.isArchived = nextArchived;
    updated = { ...existing, isArchived: nextArchived, version: nextVersion, updatedAt: new Date().toISOString() };
  } else {
    const name =
      input.name !== undefined
        ? check(() => sanitizeRequiredText(input.name!, LIMITS.accountName, 'Account name'))
        : existing.name;
    const accountType =
      input.accountType !== undefined
        ? assertEnum<AccountType>(input.accountType, VALID_ACCOUNT_TYPES, 'account type')
        : existing.accountType;
    const institution =
      input.institution !== undefined
        ? sanitizeOptionalText(input.institution, LIMITS.institution) || 'Custom'
        : existing.institution;
    const openingBalanceCentavos =
      input.openingBalanceCentavos !== undefined
        ? check(() =>
            assertIntCentavos(input.openingBalanceCentavos!, {
              min: -LIMITS.maxCentavos,
              max: LIMITS.maxCentavos,
              label: 'Opening balance',
            }),
          )
        : existing.openingBalanceCentavos;
    const color = input.color !== undefined ? sanitizeHexColor(input.color, existing.color) : existing.color;
    const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;
    Object.assign(patch, { name, accountType, institution, openingBalanceCentavos, color, notes });
    updated = {
      ...existing,
      name,
      accountType,
      institution,
      openingBalanceCentavos,
      color,
      notes,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    };
  }

  const batch = writeBatch(db);
  batch.update(ref, patch);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(
    subDoc(uid, 'auditLogs', createIdempotencyKey()),
    auditPayload(uid, isArchiveToggleOnly ? 'archive_toggle' : 'update', 'account', cleanId),
  );
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);
  return { account: updated };
}

export async function deleteAccountDoc(
  uid: string,
  id: string,
  archive: boolean | undefined,
  currentData: BootstrapData | null,
): Promise<{ deleted?: boolean; archived?: boolean; account?: Account }> {
  if (archive) {
    const res = await updateAccountDoc(uid, id, { isArchived: true });
    return { archived: true, account: res.account };
  }
  const cleanId = check(() => sanitizeId(id, 'account'));
  const inUse =
    currentData &&
    (currentData.transactions.some((t) => t.accountId === cleanId) ||
      currentData.transfers.some((t) => t.fromAccountId === cleanId || t.toAccountId === cleanId) ||
      currentData.upcomingExpenses.some((u) => u.accountId === cleanId) ||
      currentData.loanRepayments.some((r) => r.accountId === cleanId));
  if (inUse) {
    throw new ApiError(
      409,
      'This account is referenced by saved records. Archive it instead to keep your financial history intact.',
      'ACCOUNT_IN_USE',
    );
  }
  const ref = subDoc(uid, 'accounts', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'account', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
  return { deleted: true };
}

// --- Categories ---

export async function createCategoryDoc(
  uid: string,
  input: { name: string; kind: CategoryKind; color: string; icon: string },
  key?: string,
): Promise<{ category: Category }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'categories', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { category: mapCategory(existing.id, existing.data()) };
  }

  const name = check(() => sanitizeRequiredText(input.name, LIMITS.categoryName, 'Category name'));
  const kind = assertEnum<CategoryKind>(input.kind, VALID_CATEGORY_KINDS, 'category kind');
  const color = sanitizeHexColor(input.color);
  const icon = sanitizeIcon(input.icon);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    name,
    kind,
    color,
    icon,
    isDefault: false,
    isArchived: false,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'category', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    category: {
      id,
      name,
      kind,
      color,
      icon,
      isDefault: false,
      isArchived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateCategoryDoc(
  uid: string,
  id: string,
  input: Partial<Category> & { expectedVersion?: number },
): Promise<{ category: Category }> {
  const cleanId = check(() => sanitizeId(id, 'category'));
  const ref = subDoc(uid, 'categories', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Category not found.', 'NOT_FOUND');
  const existing = mapCategory(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This category was updated on another device. Refreshing.', 'CONFLICT');
  }

  const nextVersion = existing.version + 1;
  const isArchiveToggleOnly =
    input.isArchived !== undefined && input.name === undefined && input.color === undefined && input.icon === undefined;

  const patch: Record<string, unknown> = { version: nextVersion, updatedAt: serverTimestamp() };
  let updated: Category;

  if (isArchiveToggleOnly) {
    const nextArchived = Boolean(input.isArchived);
    if (nextArchived === existing.isArchived) return { category: existing };
    patch.isArchived = nextArchived;
    updated = { ...existing, isArchived: nextArchived, version: nextVersion, updatedAt: new Date().toISOString() };
  } else {
    const name =
      input.name !== undefined
        ? check(() => sanitizeRequiredText(input.name!, LIMITS.categoryName, 'Category name'))
        : existing.name;
    const color = input.color !== undefined ? sanitizeHexColor(input.color, existing.color) : existing.color;
    const icon = input.icon !== undefined ? sanitizeIcon(input.icon, existing.icon) : existing.icon;
    Object.assign(patch, { name, color, icon });
    updated = { ...existing, name, color, icon, version: nextVersion, updatedAt: new Date().toISOString() };
  }

  const batch = writeBatch(db);
  batch.update(ref, patch);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'category', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);
  return { category: updated };
}

export async function deleteCategoryDoc(
  uid: string,
  id: string,
  opts: { archive?: boolean; reassignTo?: string } | undefined,
  currentData: BootstrapData | null,
): Promise<void> {
  if (opts?.archive) {
    await updateCategoryDoc(uid, id, { isArchived: true });
    return;
  }
  const cleanId = check(() => sanitizeId(id, 'category'));
  const linkedTx = (currentData?.transactions ?? []).filter((t) => t.categoryId === cleanId);
  const linkedUp = (currentData?.upcomingExpenses ?? []).filter((u) => u.categoryId === cleanId);
  const linkedBudgets = (currentData?.budgets ?? []).filter((b) => b.categoryId === cleanId);
  const hasLinks = linkedTx.length + linkedUp.length + linkedBudgets.length > 0;

  if (hasLinks && !opts?.reassignTo) {
    throw new ApiError(
      409,
      'This category is referenced by saved records. Choose a replacement category to reassign them, or archive it instead.',
      'CATEGORY_IN_USE',
    );
  }

  if (hasLinks && opts?.reassignTo) {
    const targetId = check(() => sanitizeId(opts.reassignTo!, 'replacement category'));
    if (targetId === cleanId) {
      throw new ApiError(400, 'Choose a different replacement category.', 'VALIDATION_ERROR');
    }
    const sourceCat = currentData?.categories.find((c) => c.id === cleanId);
    const targetCat = currentData?.categories.find((c) => c.id === targetId);
    if (!targetCat) throw new ApiError(404, 'Replacement category not found.', 'NOT_FOUND');
    if (sourceCat && sourceCat.kind !== targetCat.kind) {
      throw new ApiError(400, 'Replacement category must be the same type (income or expense).', 'VALIDATION_ERROR');
    }

    // Chunk reassignment batches <= 8 docs to respect Firestore per-batch lookup limits.
    type Op = { apply: (b: ReturnType<typeof writeBatch>) => void };
    const ops: Op[] = [];
    for (const tx of linkedTx) {
      ops.push({
        apply: (b) =>
          b.update(subDoc(uid, 'transactions', tx.id), {
            categoryId: targetId,
            version: tx.version + 1,
            updatedAt: serverTimestamp(),
          }),
      });
    }
    for (const up of linkedUp) {
      ops.push({
        apply: (b) =>
          b.update(subDoc(uid, 'upcomingExpenses', up.id), {
            categoryId: targetId,
            version: up.version + 1,
            updatedAt: serverTimestamp(),
          }),
      });
    }
    for (const bud of linkedBudgets) {
      const targetHasSamePeriod = (currentData?.budgets ?? []).some(
        (other) => other.categoryId === targetId && other.period === bud.period && other.id !== bud.id,
      );
      if (targetHasSamePeriod) {
        ops.push({ apply: (b) => b.delete(subDoc(uid, 'budgets', bud.id)) });
      } else {
        ops.push({
          apply: (b) =>
            b.update(subDoc(uid, 'budgets', bud.id), {
              categoryId: targetId,
              version: bud.version + 1,
              updatedAt: serverTimestamp(),
            }),
        });
      }
    }

    for (const part of chunk(ops, 8)) {
      const batch = writeBatch(db);
      for (const op of part) op.apply(batch);
      await wrapFs(() => batch.commit(), OperationType.UPDATE, `workspaces/${uid}/categories/${cleanId}`);
    }
  }

  const ref = subDoc(uid, 'categories', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'category', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
}

// --- Transactions ---

export async function createTransactionDoc(
  uid: string,
  input: {
    kind: TransactionKind;
    amountCentavos: number;
    title: string;
    categoryId: string | null;
    accountId: string | null;
    transactionDate: string;
    paymentStatus: PaymentStatus;
    notes: string;
    attachmentId: string | null;
    attachment?: AttachmentMeta | null;
  },
  key?: string,
): Promise<{ transaction: Transaction }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'transactions', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { transaction: mapTransaction(existing.id, existing.data()) };
  }

  const kind = assertEnum<TransactionKind>(input.kind, VALID_CATEGORY_KINDS, 'transaction type');
  const amountCentavos = check(() =>
    assertIntCentavos(input.amountCentavos, { min: 1, max: LIMITS.maxCentavos, label: 'Amount' }),
  );
  const title = check(() => sanitizeRequiredText(input.title, LIMITS.transactionTitle, 'Title'));
  const categoryId = check(() => sanitizeNullableId(input.categoryId, 'category'));
  const accountId = check(() => sanitizeNullableId(input.accountId, 'account'));
  const transactionDate = check(() => sanitizeDate(input.transactionDate, 'Transaction date'));
  const paymentStatus: PaymentStatus =
    kind === 'income' ? 'paid' : assertEnum<PaymentStatus>(input.paymentStatus, VALID_PAYMENT_STATUSES, 'payment status');
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesLong);
  const att = normalizeAttachment(input.attachmentId, input.attachment);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    kind,
    amountCentavos,
    title,
    categoryId,
    accountId,
    transactionDate,
    paymentStatus,
    notes,
    attachmentId: att.attachmentId,
    attachment: att.attachment,
    upcomingExpenseId: null,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'transaction', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    transaction: {
      id,
      kind,
      amountCentavos,
      title,
      categoryId,
      accountId,
      transactionDate,
      paymentStatus,
      notes,
      attachmentId: att.attachmentId,
      attachment: att.attachment,
      upcomingExpenseId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateTransactionDoc(
  uid: string,
  id: string,
  input: Partial<Omit<Transaction, 'id' | 'attachment' | 'createdAt' | 'updatedAt'>> & {
    attachment?: AttachmentMeta | null;
    expectedVersion?: number;
  },
): Promise<{ transaction: Transaction }> {
  const cleanId = check(() => sanitizeId(id, 'transaction'));
  const ref = subDoc(uid, 'transactions', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Transaction not found.', 'NOT_FOUND');
  const existing = mapTransaction(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This transaction was updated on another device. Refreshing.', 'CONFLICT');
  }

  const kind =
    input.kind !== undefined ? assertEnum<TransactionKind>(input.kind, VALID_CATEGORY_KINDS, 'transaction type') : existing.kind;
  const amountCentavos =
    input.amountCentavos !== undefined
      ? check(() => assertIntCentavos(input.amountCentavos!, { min: 1, max: LIMITS.maxCentavos, label: 'Amount' }))
      : existing.amountCentavos;
  const title =
    input.title !== undefined
      ? check(() => sanitizeRequiredText(input.title!, LIMITS.transactionTitle, 'Title'))
      : existing.title;
  const categoryId =
    input.categoryId !== undefined ? check(() => sanitizeNullableId(input.categoryId, 'category')) : existing.categoryId;
  const accountId =
    input.accountId !== undefined ? check(() => sanitizeNullableId(input.accountId, 'account')) : existing.accountId;
  const transactionDate =
    input.transactionDate !== undefined
      ? check(() => sanitizeDate(input.transactionDate!, 'Transaction date'))
      : existing.transactionDate;
  const rawStatus =
    input.paymentStatus !== undefined
      ? assertEnum<PaymentStatus>(input.paymentStatus, VALID_PAYMENT_STATUSES, 'payment status')
      : existing.paymentStatus;
  const paymentStatus: PaymentStatus = kind === 'income' ? 'paid' : rawStatus;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesLong) : existing.notes;

  let att: { attachmentId: string | null; attachment: AttachmentMeta | null };
  if (input.attachmentId === undefined) {
    att = { attachmentId: existing.attachmentId, attachment: existing.attachment };
  } else if (input.attachmentId === existing.attachmentId) {
    att = normalizeAttachment(existing.attachmentId, input.attachment ?? existing.attachment);
  } else {
    att = normalizeAttachment(input.attachmentId, input.attachment);
  }

  const nextVersion = existing.version + 1;
  const batch = writeBatch(db);
  batch.update(ref, {
    kind,
    amountCentavos,
    title,
    categoryId,
    accountId,
    transactionDate,
    paymentStatus,
    notes,
    attachmentId: att.attachmentId,
    attachment: att.attachment,
    version: nextVersion,
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'transaction', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);

  return {
    transaction: {
      ...existing,
      kind,
      amountCentavos,
      title,
      categoryId,
      accountId,
      transactionDate,
      paymentStatus,
      notes,
      attachmentId: att.attachmentId,
      attachment: att.attachment,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function deleteTransactionDoc(uid: string, id: string): Promise<{ reopenedUpcomingId: string | null }> {
  const cleanId = check(() => sanitizeId(id, 'transaction'));
  const txRef = subDoc(uid, 'transactions', cleanId);

  return wrapFs(
    () =>
      runTransaction(db, async (trx) => {
        const txSnap = await trx.get(txRef);
        if (!txSnap.exists()) return { reopenedUpcomingId: null };
        const txData = txSnap.data();
        const upcomingId = typeof txData.upcomingExpenseId === 'string' ? txData.upcomingExpenseId : null;

        let reopenedUpcomingId: string | null = null;
        if (upcomingId) {
          const upRef = subDoc(uid, 'upcomingExpenses', upcomingId);
          const upSnap = await trx.get(upRef);
          if (upSnap.exists() && upSnap.data().status === 'paid' && upSnap.data().paidTransactionId === cleanId) {
            trx.update(upRef, {
              status: 'upcoming',
              paidTransactionId: null,
              paidAt: null,
              version: Number(upSnap.data().version ?? 1) + 1,
              updatedAt: serverTimestamp(),
            });
            reopenedUpcomingId = upcomingId;
          }
        }

        trx.delete(txRef);
        trx.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
        trx.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'transaction', cleanId));
        return { reopenedUpcomingId };
      }),
    OperationType.DELETE,
    txRef.path,
  );
}

// --- Transfers ---

function checkTransferOverdraft(
  fromAccountId: string,
  amountCentavos: number,
  currentData: BootstrapData | null,
  excludeTransferId?: string,
) {
  if (!currentData) return;
  const fromAcc = currentData.accounts.find((a) => a.id === fromAccountId);
  if (!fromAcc) throw new ApiError(404, 'Source account not found.', 'NOT_FOUND');
  if (fromAcc.accountType === 'credit') return;
  const transfers = excludeTransferId
    ? currentData.transfers.filter((t) => t.id !== excludeTransferId)
    : currentData.transfers;
  const balances = computeAccountBalances(currentData.accounts, currentData.transactions, transfers);
  const available = balances.get(fromAccountId) ?? 0;
  if (available < amountCentavos) {
    throw new ApiError(400, `Insufficient balance in ${fromAcc.name} for this transfer.`, 'INSUFFICIENT_BALANCE');
  }
}

export async function createTransferDoc(
  uid: string,
  input: { fromAccountId: string; toAccountId: string; amountCentavos: number; transferDate: string; notes: string },
  currentData: BootstrapData | null,
  key?: string,
): Promise<{ transfer: Transfer }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'transfers', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { transfer: mapTransfer(existing.id, existing.data()) };
  }

  const fromAccountId = check(() => sanitizeId(input.fromAccountId, 'source account'));
  const toAccountId = check(() => sanitizeId(input.toAccountId, 'destination account'));
  if (fromAccountId === toAccountId) {
    throw new ApiError(400, 'Source and destination accounts must be different.', 'VALIDATION_ERROR');
  }
  const amountCentavos = check(() =>
    assertIntCentavos(input.amountCentavos, { min: 1, max: LIMITS.maxCentavos, label: 'Transfer amount' }),
  );
  const transferDate = check(() => sanitizeDate(input.transferDate, 'Transfer date'));
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesShort);

  if (currentData && !currentData.accounts.some((a) => a.id === toAccountId)) {
    throw new ApiError(404, 'Destination account not found.', 'NOT_FOUND');
  }
  checkTransferOverdraft(fromAccountId, amountCentavos, currentData);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    fromAccountId,
    toAccountId,
    amountCentavos,
    transferDate,
    notes,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'transfer', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    transfer: {
      id,
      fromAccountId,
      toAccountId,
      amountCentavos,
      transferDate,
      notes,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateTransferDoc(
  uid: string,
  id: string,
  input: Partial<Omit<Transfer, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
  currentData: BootstrapData | null,
): Promise<{ transfer: Transfer }> {
  const cleanId = check(() => sanitizeId(id, 'transfer'));
  const ref = subDoc(uid, 'transfers', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Transfer not found.', 'NOT_FOUND');
  const existing = mapTransfer(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This transfer was updated on another device. Refreshing.', 'CONFLICT');
  }

  const fromAccountId =
    input.fromAccountId !== undefined ? check(() => sanitizeId(input.fromAccountId!, 'source account')) : existing.fromAccountId;
  const toAccountId =
    input.toAccountId !== undefined ? check(() => sanitizeId(input.toAccountId!, 'destination account')) : existing.toAccountId;
  if (fromAccountId === toAccountId) {
    throw new ApiError(400, 'Source and destination accounts must be different.', 'VALIDATION_ERROR');
  }
  const amountCentavos =
    input.amountCentavos !== undefined
      ? check(() => assertIntCentavos(input.amountCentavos!, { min: 1, max: LIMITS.maxCentavos, label: 'Transfer amount' }))
      : existing.amountCentavos;
  const transferDate =
    input.transferDate !== undefined ? check(() => sanitizeDate(input.transferDate!, 'Transfer date')) : existing.transferDate;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;

  checkTransferOverdraft(fromAccountId, amountCentavos, currentData, cleanId);

  const nextVersion = existing.version + 1;
  const batch = writeBatch(db);
  batch.update(ref, {
    fromAccountId,
    toAccountId,
    amountCentavos,
    transferDate,
    notes,
    version: nextVersion,
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'transfer', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);

  return {
    transfer: {
      ...existing,
      fromAccountId,
      toAccountId,
      amountCentavos,
      transferDate,
      notes,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function deleteTransferDoc(uid: string, id: string): Promise<void> {
  const cleanId = check(() => sanitizeId(id, 'transfer'));
  const ref = subDoc(uid, 'transfers', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'transfer', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
}

// --- Upcoming Expenses ---

export async function createUpcomingDoc(
  uid: string,
  input: { description: string; amountCentavos: number; categoryId: string | null; accountId: string | null; dueDate: string; notes: string },
  key?: string,
): Promise<{ upcomingExpense: UpcomingExpense }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'upcomingExpenses', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { upcomingExpense: mapUpcoming(existing.id, existing.data()) };
  }

  const description = check(() => sanitizeRequiredText(input.description, LIMITS.upcomingDescription, 'Description'));
  const amountCentavos = check(() =>
    assertIntCentavos(input.amountCentavos, { min: 1, max: LIMITS.maxCentavos, label: 'Amount' }),
  );
  const categoryId = check(() => sanitizeNullableId(input.categoryId, 'category'));
  const accountId = check(() => sanitizeNullableId(input.accountId, 'account'));
  const dueDate = check(() => sanitizeDate(input.dueDate, 'Due date'));
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesShort);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    description,
    amountCentavos,
    categoryId,
    accountId,
    dueDate,
    status: 'upcoming',
    paidTransactionId: null,
    paidAt: null,
    notes,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'upcoming_expense', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    upcomingExpense: {
      id,
      description,
      amountCentavos,
      categoryId,
      accountId,
      dueDate,
      status: 'upcoming',
      paidTransactionId: null,
      paidAt: null,
      notes,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateUpcomingDoc(
  uid: string,
  id: string,
  input: Partial<Omit<UpcomingExpense, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
): Promise<{ upcomingExpense: UpcomingExpense }> {
  const cleanId = check(() => sanitizeId(id, 'upcoming expense'));
  const ref = subDoc(uid, 'upcomingExpenses', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Upcoming expense not found.', 'NOT_FOUND');
  const existing = mapUpcoming(snap.id, snap.data());

  if (existing.status === 'paid') {
    throw new ApiError(409, 'Paid bills cannot be edited. Delete the linked expense to reopen this bill.', 'ALREADY_PAID');
  }
  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This bill was updated on another device. Refreshing.', 'CONFLICT');
  }

  const description =
    input.description !== undefined
      ? check(() => sanitizeRequiredText(input.description!, LIMITS.upcomingDescription, 'Description'))
      : existing.description;
  const amountCentavos =
    input.amountCentavos !== undefined
      ? check(() => assertIntCentavos(input.amountCentavos!, { min: 1, max: LIMITS.maxCentavos, label: 'Amount' }))
      : existing.amountCentavos;
  const categoryId =
    input.categoryId !== undefined ? check(() => sanitizeNullableId(input.categoryId, 'category')) : existing.categoryId;
  const accountId =
    input.accountId !== undefined ? check(() => sanitizeNullableId(input.accountId, 'account')) : existing.accountId;
  const dueDate = input.dueDate !== undefined ? check(() => sanitizeDate(input.dueDate!, 'Due date')) : existing.dueDate;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;
  const nextVersion = existing.version + 1;

  const batch = writeBatch(db);
  batch.update(ref, {
    description,
    amountCentavos,
    categoryId,
    accountId,
    dueDate,
    notes,
    version: nextVersion,
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'upcoming_expense', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);

  return {
    upcomingExpense: {
      ...existing,
      description,
      amountCentavos,
      categoryId,
      accountId,
      dueDate,
      notes,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function markUpcomingPaidDoc(
  uid: string,
  id: string,
  input: { accountId: string; paidDate: string; amountCentavos?: number; notes?: string; expectedVersion?: number },
): Promise<{ upcomingExpense: UpcomingExpense; transaction: Transaction }> {
  const cleanId = check(() => sanitizeId(id, 'upcoming expense'));
  const accountId = check(() => sanitizeId(input.accountId, 'paying account'));
  const paidDate = check(() => sanitizeDate(input.paidDate, 'Payment date'));
  const upRef = subDoc(uid, 'upcomingExpenses', cleanId);
  const accRef = subDoc(uid, 'accounts', accountId);

  return wrapFs(
    () =>
      runTransaction(db, async (trx) => {
        const [upSnap, accSnap] = await Promise.all([trx.get(upRef), trx.get(accRef)]);
        if (!upSnap.exists()) throw new ApiError(404, 'Upcoming expense not found.', 'NOT_FOUND');
        if (!accSnap.exists()) throw new ApiError(404, 'Paying account not found.', 'NOT_FOUND');

        const existing = mapUpcoming(upSnap.id, upSnap.data());
        if (existing.status === 'paid') {
          throw new ApiError(409, 'This bill has already been marked paid.', 'ALREADY_PAID');
        }
        if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
          throw new ApiError(409, 'This bill was updated on another device. Refreshing.', 'CONFLICT');
        }

        const amountCentavos =
          input.amountCentavos !== undefined
            ? check(() => assertIntCentavos(input.amountCentavos!, { min: 1, max: LIMITS.maxCentavos, label: 'Amount' }))
            : existing.amountCentavos;
        const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;
        const txId = `tx-pay-${cleanId}-v${existing.version}`.slice(0, LIMITS.id);
        const txRef = subDoc(uid, 'transactions', txId);
        const nextVersion = existing.version + 1;

        trx.set(txRef, {
          userId: uid,
          kind: 'expense',
          amountCentavos,
          title: existing.description,
          categoryId: existing.categoryId,
          accountId,
          transactionDate: paidDate,
          paymentStatus: 'paid',
          notes,
          attachmentId: null,
          attachment: null,
          upcomingExpenseId: cleanId,
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        trx.update(upRef, {
          status: 'paid',
          paidTransactionId: txId,
          paidAt: serverTimestamp(),
          accountId,
          amountCentavos,
          notes,
          version: nextVersion,
          updatedAt: serverTimestamp(),
        });
        trx.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
        trx.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'mark_paid', 'upcoming_expense', cleanId));

        const now = new Date().toISOString();
        return {
          upcomingExpense: {
            ...existing,
            status: 'paid' as const,
            paidTransactionId: txId,
            paidAt: now,
            accountId,
            amountCentavos,
            notes,
            version: nextVersion,
            updatedAt: now,
          },
          transaction: {
            id: txId,
            kind: 'expense' as const,
            amountCentavos,
            title: existing.description,
            categoryId: existing.categoryId,
            accountId,
            transactionDate: paidDate,
            paymentStatus: 'paid' as const,
            notes,
            attachmentId: null,
            attachment: null,
            upcomingExpenseId: cleanId,
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
        };
      }),
    OperationType.WRITE,
    upRef.path,
  );
}

export async function deleteUpcomingDoc(uid: string, id: string): Promise<void> {
  const cleanId = check(() => sanitizeId(id, 'upcoming expense'));
  const ref = subDoc(uid, 'upcomingExpenses', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'upcoming_expense', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
}

// --- Budgets ---

export async function createBudgetDoc(
  uid: string,
  input: { categoryId: string; amountCentavos: number; period: BudgetPeriod; notes: string },
  currentData: BootstrapData | null,
  key?: string,
): Promise<{ budget: Budget }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'budgets', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { budget: mapBudget(existing.id, existing.data()) };
  }

  const categoryId = check(() => sanitizeId(input.categoryId, 'category'));
  const period = assertEnum<BudgetPeriod>(input.period, VALID_BUDGET_PERIODS, 'budget period');
  const amountCentavos = check(() =>
    assertIntCentavos(input.amountCentavos, { min: 1, max: LIMITS.maxCentavos, label: 'Budget limit' }),
  );
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesShort);

  if (currentData?.budgets.some((b) => b.categoryId === categoryId && b.period === period)) {
    throw new ApiError(409, 'A budget already exists for this category and period.', 'DUPLICATE_BUDGET');
  }

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    categoryId,
    amountCentavos,
    period,
    notes,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'budget', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    budget: { id, categoryId, amountCentavos, period, notes, version: 1, createdAt: now, updatedAt: now },
  };
}

export async function updateBudgetDoc(
  uid: string,
  id: string,
  input: Partial<Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
  currentData: BootstrapData | null,
): Promise<{ budget: Budget }> {
  const cleanId = check(() => sanitizeId(id, 'budget'));
  const ref = subDoc(uid, 'budgets', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Budget not found.', 'NOT_FOUND');
  const existing = mapBudget(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This budget was updated on another device. Refreshing.', 'CONFLICT');
  }

  const categoryId = input.categoryId !== undefined ? check(() => sanitizeId(input.categoryId!, 'category')) : existing.categoryId;
  const period = input.period !== undefined ? assertEnum<BudgetPeriod>(input.period, VALID_BUDGET_PERIODS, 'budget period') : existing.period;
  const amountCentavos =
    input.amountCentavos !== undefined
      ? check(() => assertIntCentavos(input.amountCentavos!, { min: 1, max: LIMITS.maxCentavos, label: 'Budget limit' }))
      : existing.amountCentavos;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;

  if (currentData?.budgets.some((b) => b.id !== cleanId && b.categoryId === categoryId && b.period === period)) {
    throw new ApiError(409, 'A budget already exists for this category and period.', 'DUPLICATE_BUDGET');
  }

  const nextVersion = existing.version + 1;
  const batch = writeBatch(db);
  batch.update(ref, { categoryId, amountCentavos, period, notes, version: nextVersion, updatedAt: serverTimestamp() });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'budget', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);

  return {
    budget: { ...existing, categoryId, amountCentavos, period, notes, version: nextVersion, updatedAt: new Date().toISOString() },
  };
}

export async function deleteBudgetDoc(uid: string, id: string): Promise<void> {
  const cleanId = check(() => sanitizeId(id, 'budget'));
  const ref = subDoc(uid, 'budgets', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'budget', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
}

// --- Loans & Repayments ---

export async function createLoanDoc(
  uid: string,
  input: { direction: LoanDirection; counterparty: string; principalCentavos: number; startDate: string; dueDate: string | null; notes: string },
  key?: string,
): Promise<{ loan: Loan }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'loans', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { loan: mapLoan(existing.id, existing.data()) };
  }

  const direction = assertEnum<LoanDirection>(input.direction, VALID_LOAN_DIRECTIONS, 'loan direction');
  const counterparty = check(() => sanitizeRequiredText(input.counterparty, LIMITS.counterparty, 'Counterparty'));
  const principalCentavos = check(() =>
    assertIntCentavos(input.principalCentavos, { min: 1, max: LIMITS.maxCentavos, label: 'Principal amount' }),
  );
  const startDate = check(() => sanitizeDate(input.startDate, 'Start date'));
  const dueDate = check(() => sanitizeNullableDate(input.dueDate, 'Due date'));
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesShort);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    direction,
    counterparty,
    principalCentavos,
    startDate,
    dueDate,
    status: 'active',
    notes,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'loan', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    loan: {
      id,
      direction,
      counterparty,
      principalCentavos,
      startDate,
      dueDate,
      status: 'active',
      notes,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateLoanDoc(
  uid: string,
  id: string,
  input: Partial<Omit<Loan, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
): Promise<{ loan: Loan }> {
  const cleanId = check(() => sanitizeId(id, 'loan'));
  const ref = subDoc(uid, 'loans', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Loan not found.', 'NOT_FOUND');
  const existing = mapLoan(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This loan was updated on another device. Refreshing.', 'CONFLICT');
  }

  const direction = input.direction !== undefined ? assertEnum<LoanDirection>(input.direction, VALID_LOAN_DIRECTIONS, 'loan direction') : existing.direction;
  const counterparty = input.counterparty !== undefined ? check(() => sanitizeRequiredText(input.counterparty!, LIMITS.counterparty, 'Counterparty')) : existing.counterparty;
  const principalCentavos = input.principalCentavos !== undefined ? check(() => assertIntCentavos(input.principalCentavos!, { min: 1, max: LIMITS.maxCentavos, label: 'Principal amount' })) : existing.principalCentavos;
  const startDate = input.startDate !== undefined ? check(() => sanitizeDate(input.startDate!, 'Start date')) : existing.startDate;
  const dueDate = input.dueDate !== undefined ? check(() => sanitizeNullableDate(input.dueDate, 'Due date')) : existing.dueDate;
  const status = input.status !== undefined ? assertEnum<LoanStatus>(input.status, VALID_LOAN_STATUSES, 'loan status') : existing.status;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;
  const nextVersion = existing.version + 1;

  const batch = writeBatch(db);
  batch.update(ref, {
    direction,
    counterparty,
    principalCentavos,
    startDate,
    dueDate,
    status,
    notes,
    version: nextVersion,
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'loan', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);

  return {
    loan: {
      ...existing,
      direction,
      counterparty,
      principalCentavos,
      startDate,
      dueDate,
      status,
      notes,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function deleteLoanDoc(uid: string, id: string, currentData: BootstrapData | null): Promise<void> {
  const cleanId = check(() => sanitizeId(id, 'loan'));
  const linkedReps = (currentData?.loanRepayments ?? []).filter((r) => r.loanId === cleanId);
  for (const part of chunk(linkedReps, 8)) {
    const batch = writeBatch(db);
    for (const r of part) batch.delete(subDoc(uid, 'loanRepayments', r.id));
    await wrapFs(() => batch.commit(), OperationType.DELETE, `workspaces/${uid}/loanRepayments`);
  }
  const ref = subDoc(uid, 'loans', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'loan', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
}

export async function createRepaymentDoc(
  uid: string,
  loanId: string,
  input: { amountCentavos: number; repaymentDate: string; status: RepaymentStatus; accountId: string | null; notes: string },
  currentData: BootstrapData | null,
): Promise<{ repayment: LoanRepayment; loan: Loan | null }> {
  const cleanLoanId = check(() => sanitizeId(loanId, 'loan'));
  const loanRef = subDoc(uid, 'loans', cleanLoanId);
  const loanSnap = await wrapFs(() => getDoc(loanRef), OperationType.GET, loanRef.path);
  if (!loanSnap.exists()) throw new ApiError(404, 'Loan not found.', 'NOT_FOUND');
  const loan = mapLoan(loanSnap.id, loanSnap.data());

  const amountCentavos = check(() =>
    assertIntCentavos(input.amountCentavos, { min: 1, max: LIMITS.maxCentavos, label: 'Repayment amount' }),
  );
  const repaymentDate = check(() => sanitizeDate(input.repaymentDate, 'Repayment date'));
  const status = assertEnum<RepaymentStatus>(input.status, VALID_REPAYMENT_STATUSES, 'repayment status');
  const accountId = check(() => sanitizeNullableId(input.accountId, 'account'));
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesShort);

  const id = createIdempotencyKey();
  const repRef = subDoc(uid, 'loanRepayments', id);

  const completedTotal =
    (currentData?.loanRepayments ?? [])
      .filter((r) => r.loanId === cleanLoanId && r.status === 'completed')
      .reduce((sum, r) => sum + r.amountCentavos, 0) + (status === 'completed' ? amountCentavos : 0);
  const nextLoanStatus: LoanStatus = completedTotal >= loan.principalCentavos ? 'settled' : 'active';

  const batch = writeBatch(db);
  batch.set(repRef, {
    userId: uid,
    loanId: cleanLoanId,
    amountCentavos,
    repaymentDate,
    status,
    accountId,
    notes,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  let updatedLoan: Loan = loan;
  if (nextLoanStatus !== loan.status) {
    batch.update(loanRef, { status: nextLoanStatus, version: loan.version + 1, updatedAt: serverTimestamp() });
    updatedLoan = { ...loan, status: nextLoanStatus, version: loan.version + 1, updatedAt: new Date().toISOString() };
  }
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'loan_repayment', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, repRef.path);

  return {
    repayment: {
      id,
      loanId: cleanLoanId,
      amountCentavos,
      repaymentDate,
      status,
      accountId,
      notes,
      createdAt: new Date().toISOString(),
    },
    loan: updatedLoan,
  };
}

export async function updateRepaymentDoc(
  uid: string,
  id: string,
  input: { status: RepaymentStatus; repaymentDate?: string; notes?: string },
  currentData: BootstrapData | null,
): Promise<{ repayment: LoanRepayment; loan: Loan | null }> {
  const cleanId = check(() => sanitizeId(id, 'repayment'));
  const repRef = subDoc(uid, 'loanRepayments', cleanId);
  const repSnap = await wrapFs(() => getDoc(repRef), OperationType.GET, repRef.path);
  if (!repSnap.exists()) throw new ApiError(404, 'Repayment not found.', 'NOT_FOUND');
  const existing = mapLoanRepayment(repSnap.id, repSnap.data());

  const status = assertEnum<RepaymentStatus>(input.status, VALID_REPAYMENT_STATUSES, 'repayment status');
  const repaymentDate =
    input.repaymentDate !== undefined ? check(() => sanitizeDate(input.repaymentDate!, 'Repayment date')) : existing.repaymentDate;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesShort) : existing.notes;

  const loanRef = subDoc(uid, 'loans', existing.loanId);
  const loanSnap = await wrapFs(() => getDoc(loanRef), OperationType.GET, loanRef.path);
  const loan = loanSnap.exists() ? mapLoan(loanSnap.id, loanSnap.data()) : null;

  const batch = writeBatch(db);
  batch.update(repRef, { status, repaymentDate, notes, updatedAt: serverTimestamp() });

  let updatedLoan = loan;
  if (loan) {
    const completedTotal = (currentData?.loanRepayments ?? [])
      .filter((r) => r.loanId === loan.id)
      .reduce((sum, r) => {
        const effStatus = r.id === cleanId ? status : r.status;
        return sum + (effStatus === 'completed' ? r.amountCentavos : 0);
      }, 0);
    const nextLoanStatus: LoanStatus = completedTotal >= loan.principalCentavos ? 'settled' : 'active';
    if (nextLoanStatus !== loan.status) {
      batch.update(loanRef, { status: nextLoanStatus, version: loan.version + 1, updatedAt: serverTimestamp() });
      updatedLoan = { ...loan, status: nextLoanStatus, version: loan.version + 1, updatedAt: new Date().toISOString() };
    }
  }
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'loan_repayment', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, repRef.path);

  return {
    repayment: { ...existing, status, repaymentDate, notes },
    loan: updatedLoan,
  };
}

export async function deleteRepaymentDoc(
  uid: string,
  id: string,
  currentData: BootstrapData | null,
): Promise<{ loan: Loan | null }> {
  const cleanId = check(() => sanitizeId(id, 'repayment'));
  const repRef = subDoc(uid, 'loanRepayments', cleanId);
  const repSnap = await wrapFs(() => getDoc(repRef), OperationType.GET, repRef.path);
  if (!repSnap.exists()) return { loan: null };
  const existing = mapLoanRepayment(repSnap.id, repSnap.data());

  const loanRef = subDoc(uid, 'loans', existing.loanId);
  const loanSnap = await wrapFs(() => getDoc(loanRef), OperationType.GET, loanRef.path);
  const loan = loanSnap.exists() ? mapLoan(loanSnap.id, loanSnap.data()) : null;

  const batch = writeBatch(db);
  batch.delete(repRef);

  let updatedLoan = loan;
  if (loan) {
    const completedTotal = (currentData?.loanRepayments ?? [])
      .filter((r) => r.loanId === loan.id && r.id !== cleanId && r.status === 'completed')
      .reduce((sum, r) => sum + r.amountCentavos, 0);
    const nextLoanStatus: LoanStatus = completedTotal >= loan.principalCentavos ? 'settled' : 'active';
    if (nextLoanStatus !== loan.status) {
      batch.update(loanRef, { status: nextLoanStatus, version: loan.version + 1, updatedAt: serverTimestamp() });
      updatedLoan = { ...loan, status: nextLoanStatus, version: loan.version + 1, updatedAt: new Date().toISOString() };
    }
  }
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'loan_repayment', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, repRef.path);

  return { loan: updatedLoan };
}

// --- Deliveries ---

export async function createDeliveryDoc(
  uid: string,
  input: {
    platform: DeliveryPlatform;
    productName: string;
    orderRef: string;
    orderDate: string;
    expectedArrivalDate: string | null;
    actualArrivalDate: string | null;
    amountCentavos: number;
    status: DeliveryStatus;
    notes: string;
    attachmentId: string | null;
    attachment?: AttachmentMeta | null;
  },
  key?: string,
): Promise<{ delivery: Delivery }> {
  const id = resolveDocId(key);
  const ref = subDoc(uid, 'deliveries', id);
  if (key) {
    const existing = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
    if (existing.exists()) return { delivery: mapDelivery(existing.id, existing.data()) };
  }

  const platform = assertEnum<DeliveryPlatform>(input.platform, VALID_PLATFORMS, 'platform');
  const productName = check(() => sanitizeRequiredText(input.productName, LIMITS.productName, 'Product name'));
  const orderRef = sanitizeOptionalText(input.orderRef, LIMITS.orderRef);
  const orderDate = check(() => sanitizeDate(input.orderDate, 'Order date'));
  const expectedArrivalDate = check(() => sanitizeNullableDate(input.expectedArrivalDate, 'Expected arrival date'));
  const actualArrivalDate = check(() => sanitizeNullableDate(input.actualArrivalDate, 'Actual arrival date'));
  const amountCentavos = check(() =>
    assertIntCentavos(input.amountCentavos, { min: 0, max: LIMITS.maxCentavos, label: 'Order amount' }),
  );
  const status = assertEnum<DeliveryStatus>(input.status, VALID_DELIVERY_STATUSES, 'delivery status');
  const notes = sanitizeOptionalText(input.notes, LIMITS.notesLong);
  const att = normalizeAttachment(input.attachmentId, input.attachment);

  const batch = writeBatch(db);
  batch.set(ref, {
    userId: uid,
    platform,
    productName,
    orderRef,
    orderDate,
    expectedArrivalDate,
    actualArrivalDate,
    amountCentavos,
    status,
    notes,
    attachmentId: att.attachmentId,
    attachment: att.attachment,
    version: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'create', 'delivery', id));
  await wrapFs(() => batch.commit(), OperationType.CREATE, ref.path);

  const now = new Date().toISOString();
  return {
    delivery: {
      id,
      platform,
      productName,
      orderRef,
      orderDate,
      expectedArrivalDate,
      actualArrivalDate,
      amountCentavos,
      status,
      notes,
      attachmentId: att.attachmentId,
      attachment: att.attachment,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateDeliveryDoc(
  uid: string,
  id: string,
  input: Partial<Omit<Delivery, 'id' | 'attachment' | 'createdAt' | 'updatedAt'>> & {
    attachment?: AttachmentMeta | null;
    expectedVersion?: number;
  },
): Promise<{ delivery: Delivery }> {
  const cleanId = check(() => sanitizeId(id, 'delivery'));
  const ref = subDoc(uid, 'deliveries', cleanId);
  const snap = await wrapFs(() => getDoc(ref), OperationType.GET, ref.path);
  if (!snap.exists()) throw new ApiError(404, 'Delivery not found.', 'NOT_FOUND');
  const existing = mapDelivery(snap.id, snap.data());

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new ApiError(409, 'This delivery was updated on another device. Refreshing.', 'CONFLICT');
  }

  const platform = input.platform !== undefined ? assertEnum<DeliveryPlatform>(input.platform, VALID_PLATFORMS, 'platform') : existing.platform;
  const productName = input.productName !== undefined ? check(() => sanitizeRequiredText(input.productName!, LIMITS.productName, 'Product name')) : existing.productName;
  const orderRef = input.orderRef !== undefined ? sanitizeOptionalText(input.orderRef, LIMITS.orderRef) : existing.orderRef;
  const orderDate = input.orderDate !== undefined ? check(() => sanitizeDate(input.orderDate!, 'Order date')) : existing.orderDate;
  const expectedArrivalDate = input.expectedArrivalDate !== undefined ? check(() => sanitizeNullableDate(input.expectedArrivalDate, 'Expected arrival date')) : existing.expectedArrivalDate;
  const actualArrivalDate = input.actualArrivalDate !== undefined ? check(() => sanitizeNullableDate(input.actualArrivalDate, 'Actual arrival date')) : existing.actualArrivalDate;
  const amountCentavos = input.amountCentavos !== undefined ? check(() => assertIntCentavos(input.amountCentavos!, { min: 0, max: LIMITS.maxCentavos, label: 'Order amount' })) : existing.amountCentavos;
  const status = input.status !== undefined ? assertEnum<DeliveryStatus>(input.status, VALID_DELIVERY_STATUSES, 'delivery status') : existing.status;
  const notes = input.notes !== undefined ? sanitizeOptionalText(input.notes, LIMITS.notesLong) : existing.notes;

  let att: { attachmentId: string | null; attachment: AttachmentMeta | null };
  if (input.attachmentId === undefined) {
    att = { attachmentId: existing.attachmentId, attachment: existing.attachment };
  } else if (input.attachmentId === existing.attachmentId) {
    att = normalizeAttachment(existing.attachmentId, input.attachment ?? existing.attachment);
  } else {
    att = normalizeAttachment(input.attachmentId, input.attachment);
  }

  const nextVersion = existing.version + 1;
  const batch = writeBatch(db);
  batch.update(ref, {
    platform,
    productName,
    orderRef,
    orderDate,
    expectedArrivalDate,
    actualArrivalDate,
    amountCentavos,
    status,
    notes,
    attachmentId: att.attachmentId,
    attachment: att.attachment,
    version: nextVersion,
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'update', 'delivery', cleanId));
  await wrapFs(() => batch.commit(), OperationType.UPDATE, ref.path);

  return {
    delivery: {
      ...existing,
      platform,
      productName,
      orderRef,
      orderDate,
      expectedArrivalDate,
      actualArrivalDate,
      amountCentavos,
      status,
      notes,
      attachmentId: att.attachmentId,
      attachment: att.attachment,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function deleteDeliveryDoc(uid: string, id: string): Promise<void> {
  const cleanId = check(() => sanitizeId(id, 'delivery'));
  const ref = subDoc(uid, 'deliveries', cleanId);
  const batch = writeBatch(db);
  batch.delete(ref);
  batch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  batch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'delete', 'delivery', cleanId));
  await wrapFs(() => batch.commit(), OperationType.DELETE, ref.path);
}

// --- Audit Logs ---

export async function listAuditLogs(uid: string): Promise<AuditLogRow[]> {
  const snap = await wrapFs(
    () => getDocs(scopedCollectionQuery(uid, 'auditLogs')),
    OperationType.LIST,
    `workspaces/${uid}/auditLogs`,
  );
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        action: String(data.action ?? 'update'),
        entityType: String(data.entityType ?? 'record'),
        entityId: String(data.entityId ?? ''),
        createdAt: tsToIso(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50);
}

// --- JSON Backup Import & Workspace Reset ---

export async function importWorkspaceBackupDoc(
  uid: string,
  backup: ParsedBackup,
  currentData: BootstrapData,
): Promise<ImportBackupSummary> {
  const counts: ImportBackupSummary['counts'] = {
    accounts: 0,
    categories: 0,
    transactions: 0,
    transfers: 0,
    upcomingExpenses: 0,
    budgets: 0,
    loans: 0,
    loanRepayments: 0,
    deliveries: 0,
  };
  let skipped = 0;

  const existingAccounts = new Set(currentData.accounts.map((a) => a.id));
  const existingCategories = new Set(currentData.categories.map((c) => c.id));
  const existingTransactions = new Set(currentData.transactions.map((t) => t.id));
  const existingTransfers = new Set(currentData.transfers.map((t) => t.id));
  const existingUpcoming = new Set(currentData.upcomingExpenses.map((u) => u.id));
  const existingBudgets = new Set(currentData.budgets.map((b) => b.id));
  const existingLoans = new Set(currentData.loans.map((l) => l.id));
  const existingRepayments = new Set(currentData.loanRepayments.map((r) => r.id));
  const existingDeliveries = new Set(currentData.deliveries.map((d) => d.id));

  // 1. Accounts
  const newAccounts = backup.accounts.filter((a) => {
    if (existingAccounts.has(a.id)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newAccounts, 8)) {
    const batch = writeBatch(db);
    for (const a of part) {
      batch.set(subDoc(uid, 'accounts', a.id), {
        userId: uid,
        name: a.name,
        accountType: a.accountType,
        institution: a.institution,
        openingBalanceCentavos: a.openingBalanceCentavos,
        color: a.color,
        notes: a.notes,
        isArchived: a.isArchived,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/accounts`);
    for (const a of part) existingAccounts.add(a.id);
    counts.accounts += part.length;
  }

  // 2. Categories
  const newCategories = backup.categories.filter((c) => {
    if (existingCategories.has(c.id)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newCategories, 8)) {
    const batch = writeBatch(db);
    for (const c of part) {
      batch.set(subDoc(uid, 'categories', c.id), {
        userId: uid,
        name: c.name,
        kind: c.kind,
        color: c.color,
        icon: c.icon,
        isDefault: c.isDefault,
        isArchived: c.isArchived,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/categories`);
    for (const c of part) existingCategories.add(c.id);
    counts.categories += part.length;
  }

  // 3. Loans
  const newLoans = backup.loans.filter((l) => {
    if (existingLoans.has(l.id)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newLoans, 8)) {
    const batch = writeBatch(db);
    for (const l of part) {
      batch.set(subDoc(uid, 'loans', l.id), {
        userId: uid,
        direction: l.direction,
        counterparty: l.counterparty,
        principalCentavos: l.principalCentavos,
        startDate: l.startDate,
        dueDate: l.dueDate,
        status: l.status,
        notes: l.notes,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/loans`);
    for (const l of part) existingLoans.add(l.id);
    counts.loans += part.length;
  }

  // 4. Upcoming expenses (write paid bills atomically alongside their linked transaction)
  const backupTxById = new Map(backup.transactions.map((t) => [t.id, t]));
  const consumedTxIds = new Set<string>();
  const newUpcoming = backup.upcomingExpenses.filter((u) => {
    if (existingUpcoming.has(u.id)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  const unpaidUpcoming = [] as typeof newUpcoming;

  for (const u of newUpcoming) {
    const accId = u.accountId && existingAccounts.has(u.accountId) ? u.accountId : null;
    const catId = u.categoryId && existingCategories.has(u.categoryId) ? u.categoryId : null;
    if (u.status === 'paid' && u.paidTransactionId && !existingTransactions.has(u.paidTransactionId)) {
      const linkedTx = backupTxById.get(u.paidTransactionId);
      if (linkedTx && linkedTx.kind === 'expense' && linkedTx.paymentStatus === 'paid') {
        const txAcc = linkedTx.accountId && existingAccounts.has(linkedTx.accountId) ? linkedTx.accountId : null;
        const txCat = linkedTx.categoryId && existingCategories.has(linkedTx.categoryId) ? linkedTx.categoryId : null;
        const batch = writeBatch(db);
        batch.set(subDoc(uid, 'transactions', linkedTx.id), {
          userId: uid,
          kind: 'expense',
          amountCentavos: linkedTx.amountCentavos,
          title: linkedTx.title,
          categoryId: txCat,
          accountId: txAcc,
          transactionDate: linkedTx.transactionDate,
          paymentStatus: 'paid',
          notes: linkedTx.notes,
          attachmentId: null,
          attachment: null,
          upcomingExpenseId: u.id,
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(subDoc(uid, 'upcomingExpenses', u.id), {
          userId: uid,
          description: u.description,
          amountCentavos: u.amountCentavos,
          categoryId: catId,
          accountId: accId,
          dueDate: u.dueDate,
          status: 'paid',
          paidTransactionId: linkedTx.id,
          paidAt: serverTimestamp(),
          notes: u.notes,
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/upcomingExpenses`);
        existingUpcoming.add(u.id);
        existingTransactions.add(linkedTx.id);
        consumedTxIds.add(linkedTx.id);
        counts.upcomingExpenses += 1;
        counts.transactions += 1;
        continue;
      }
    }
    unpaidUpcoming.push({ ...u, accountId: accId, categoryId: catId, status: 'upcoming', paidTransactionId: null });
  }

  for (const part of chunk(unpaidUpcoming, 4)) {
    const batch = writeBatch(db);
    for (const u of part) {
      batch.set(subDoc(uid, 'upcomingExpenses', u.id), {
        userId: uid,
        description: u.description,
        amountCentavos: u.amountCentavos,
        categoryId: u.categoryId,
        accountId: u.accountId,
        dueDate: u.dueDate,
        status: 'upcoming',
        paidTransactionId: null,
        paidAt: null,
        notes: u.notes,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/upcomingExpenses`);
    for (const u of part) existingUpcoming.add(u.id);
    counts.upcomingExpenses += part.length;
  }

  // 5. Remaining transactions (chunk <= 4 to stay under Firestore 20 existsAfter/batch limit)
  const newTransactions = backup.transactions.filter((t) => {
    if (consumedTxIds.has(t.id)) return false;
    if (existingTransactions.has(t.id)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newTransactions, 4)) {
    const batch = writeBatch(db);
    for (const t of part) {
      batch.set(subDoc(uid, 'transactions', t.id), {
        userId: uid,
        kind: t.kind,
        amountCentavos: t.amountCentavos,
        title: t.title,
        categoryId: t.categoryId && existingCategories.has(t.categoryId) ? t.categoryId : null,
        accountId: t.accountId && existingAccounts.has(t.accountId) ? t.accountId : null,
        transactionDate: t.transactionDate,
        paymentStatus: t.kind === 'income' ? 'paid' : t.paymentStatus,
        notes: t.notes,
        attachmentId: null,
        attachment: null,
        upcomingExpenseId: t.upcomingExpenseId && existingUpcoming.has(t.upcomingExpenseId) ? t.upcomingExpenseId : null,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/transactions`);
    for (const t of part) existingTransactions.add(t.id);
    counts.transactions += part.length;
  }

  // 6. Transfers (both referenced accounts must exist)
  const newTransfers = backup.transfers.filter((tr) => {
    if (existingTransfers.has(tr.id) || !existingAccounts.has(tr.fromAccountId) || !existingAccounts.has(tr.toAccountId)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newTransfers, 4)) {
    const batch = writeBatch(db);
    for (const tr of part) {
      batch.set(subDoc(uid, 'transfers', tr.id), {
        userId: uid,
        fromAccountId: tr.fromAccountId,
        toAccountId: tr.toAccountId,
        amountCentavos: tr.amountCentavos,
        transferDate: tr.transferDate,
        notes: tr.notes,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/transfers`);
    counts.transfers += part.length;
  }

  // 7. Budgets (referenced category must exist)
  const newBudgets = backup.budgets.filter((b) => {
    if (existingBudgets.has(b.id) || !existingCategories.has(b.categoryId)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newBudgets, 6)) {
    const batch = writeBatch(db);
    for (const b of part) {
      batch.set(subDoc(uid, 'budgets', b.id), {
        userId: uid,
        categoryId: b.categoryId,
        amountCentavos: b.amountCentavos,
        period: b.period,
        notes: b.notes,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/budgets`);
    counts.budgets += part.length;
  }

  // 8. Loan repayments (referenced loan must exist; requires updatedAt on create)
  const newRepayments = backup.loanRepayments.filter((r) => {
    if (existingRepayments.has(r.id) || !existingLoans.has(r.loanId)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newRepayments, 4)) {
    const batch = writeBatch(db);
    for (const r of part) {
      batch.set(subDoc(uid, 'loanRepayments', r.id), {
        userId: uid,
        loanId: r.loanId,
        amountCentavos: r.amountCentavos,
        repaymentDate: r.repaymentDate,
        status: r.status,
        accountId: r.accountId && existingAccounts.has(r.accountId) ? r.accountId : null,
        notes: r.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/loanRepayments`);
    counts.loanRepayments += part.length;
  }

  // 9. Deliveries
  const newDeliveries = backup.deliveries.filter((d) => {
    if (existingDeliveries.has(d.id)) {
      skipped += 1;
      return false;
    }
    return true;
  });
  for (const part of chunk(newDeliveries, 8)) {
    const batch = writeBatch(db);
    for (const d of part) {
      batch.set(subDoc(uid, 'deliveries', d.id), {
        userId: uid,
        platform: d.platform,
        productName: d.productName,
        orderRef: d.orderRef,
        orderDate: d.orderDate,
        expectedArrivalDate: d.expectedArrivalDate,
        actualArrivalDate: d.actualArrivalDate,
        amountCentavos: d.amountCentavos,
        status: d.status,
        notes: d.notes,
        attachmentId: null,
        attachment: null,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wrapFs(() => batch.commit(), OperationType.CREATE, `workspaces/${uid}/deliveries`);
    counts.deliveries += part.length;
  }

  const added =
    counts.accounts +
    counts.categories +
    counts.transactions +
    counts.transfers +
    counts.upcomingExpenses +
    counts.budgets +
    counts.loans +
    counts.loanRepayments +
    counts.deliveries;

  if (added > 0) {
    const metaBatch = writeBatch(db);
    metaBatch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
    metaBatch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'import_backup', 'workspace', uid));
    await wrapFs(() => metaBatch.commit(), OperationType.UPDATE, `workspaces/${uid}`);
  }

  return { added, skipped, counts };
}

export async function resetWorkspaceDoc(uid: string, currentData: BootstrapData): Promise<void> {
  const defaultCategoryIds = new Set(DEFAULT_CATEGORIES.map((c) => toDeterministicId(`cat-${c.kind}`, c.name)));

  const deleteTargets: Array<{ col: string; id: string }> = [
    ...currentData.loanRepayments.map((r) => ({ col: 'loanRepayments', id: r.id })),
    ...currentData.loans.map((l) => ({ col: 'loans', id: l.id })),
    ...currentData.transfers.map((t) => ({ col: 'transfers', id: t.id })),
    ...currentData.transactions.map((t) => ({ col: 'transactions', id: t.id })),
    ...currentData.upcomingExpenses.map((u) => ({ col: 'upcomingExpenses', id: u.id })),
    ...currentData.budgets.map((b) => ({ col: 'budgets', id: b.id })),
    ...currentData.deliveries.map((d) => ({ col: 'deliveries', id: d.id })),
    ...currentData.accounts.map((a) => ({ col: 'accounts', id: a.id })),
    ...currentData.categories.filter((c) => !defaultCategoryIds.has(c.id)).map((c) => ({ col: 'categories', id: c.id })),
  ];

  // Keep chunks modest (each delete only checks the single shared workspaceExists(uid) path).
  for (const part of chunk(deleteTargets, 150)) {
    const batch = writeBatch(db);
    for (const target of part) {
      batch.delete(subDoc(uid, target.col, target.id));
    }
    await wrapFs(() => batch.commit(), OperationType.DELETE, `workspaces/${uid}`);
  }

  // Re-create any missing default categories without flipping the one-way categoriesSeeded flag.
  await seedDefaultCategoriesIfNeeded(uid, false);

  const metaBatch = writeBatch(db);
  metaBatch.update(userDocRef(uid), { syncVersion: increment(1), updatedAt: serverTimestamp() });
  metaBatch.set(subDoc(uid, 'auditLogs', createIdempotencyKey()), auditPayload(uid, 'reset_workspace', 'workspace', uid));
  await wrapFs(() => metaBatch.commit(), OperationType.UPDATE, `workspaces/${uid}`);
}

