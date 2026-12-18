// Pure, dependency-free JSON backup parser and sanitizer matching firestore.rules invariants.
import type {
  AccountType,
  AttachmentMeta,
  BudgetPeriod,
  CategoryKind,
  DeliveryPlatform,
  DeliveryStatus,
  LoanDirection,
  LoanStatus,
  PaymentStatus,
  RepaymentStatus,
  TransactionKind,
  UpcomingStatus,
} from './types.ts';
import {
  LIMITS,
  PATTERNS,
  assertIntCentavos,
  sanitizeDate,
  sanitizeHexColor,
  sanitizeIcon,
  sanitizeId,
  sanitizeNullableDate,
  sanitizeNullableId,
  sanitizeOptionalText,
  sanitizeRequiredText,
} from './validation.ts';

export const MAX_BACKUP_BYTES = 5 * 1024 * 1024; // 5 MB

const ACCOUNT_TYPES = new Set<AccountType>(['bank', 'ewallet', 'cash', 'credit', 'savings', 'other']);
const CATEGORY_KINDS = new Set<CategoryKind>(['income', 'expense']);
const TX_KINDS = new Set<TransactionKind>(['income', 'expense']);
const PAYMENT_STATUSES = new Set<PaymentStatus>(['paid', 'unpaid']);
const UPCOMING_STATUSES = new Set<UpcomingStatus>(['upcoming', 'paid']);
const BUDGET_PERIODS = new Set<BudgetPeriod>(['weekly', 'monthly', 'yearly']);
const LOAN_DIRECTIONS = new Set<LoanDirection>(['borrowed', 'lent']);
const LOAN_STATUSES = new Set<LoanStatus>(['active', 'settled']);
const REPAYMENT_STATUSES = new Set<RepaymentStatus>(['completed', 'scheduled']);
const DELIVERY_PLATFORMS = new Set<DeliveryPlatform>(['Shopee', 'TikTok Shop']);
const DELIVERY_STATUSES = new Set<DeliveryStatus>([
  'ordered',
  'to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
]);

export interface BackupAccount {
  id: string;
  name: string;
  accountType: AccountType;
  institution: string;
  openingBalanceCentavos: number;
  color: string;
  notes: string;
  isArchived: boolean;
}

export interface BackupCategory {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  isDefault: boolean;
  isArchived: boolean;
}

export interface BackupTransaction {
  id: string;
  kind: TransactionKind;
  amountCentavos: number;
  title: string;
  categoryId: string | null;
  accountId: string | null;
  transactionDate: string;
  paymentStatus: PaymentStatus;
  notes: string;
  attachmentId: string | null;
  attachment: AttachmentMeta | null;
  upcomingExpenseId: string | null;
}

export interface BackupTransfer {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amountCentavos: number;
  transferDate: string;
  notes: string;
}

export interface BackupUpcomingExpense {
  id: string;
  description: string;
  amountCentavos: number;
  categoryId: string | null;
  accountId: string | null;
  dueDate: string;
  status: UpcomingStatus;
  paidTransactionId: string | null;
  notes: string;
}

export interface BackupBudget {
  id: string;
  categoryId: string;
  amountCentavos: number;
  period: BudgetPeriod;
  notes: string;
}

export interface BackupLoan {
  id: string;
  direction: LoanDirection;
  counterparty: string;
  principalCentavos: number;
  startDate: string;
  dueDate: string | null;
  status: LoanStatus;
  notes: string;
}

export interface BackupLoanRepayment {
  id: string;
  loanId: string;
  amountCentavos: number;
  repaymentDate: string;
  status: RepaymentStatus;
  accountId: string | null;
  notes: string;
}

export interface BackupDelivery {
  id: string;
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
  attachment: AttachmentMeta | null;
}

export interface BackupPreviewCounts {
  accounts: number;
  categories: number;
  transactions: number;
  transfers: number;
  upcomingExpenses: number;
  budgets: number;
  loans: number;
  loanRepayments: number;
  deliveries: number;
  total: number;
  ignoredInvalid: number;
}

export interface ParsedBackup {
  exportedAt: string | null;
  schemaVersion: number;
  accounts: BackupAccount[];
  categories: BackupCategory[];
  transactions: BackupTransaction[];
  transfers: BackupTransfer[];
  upcomingExpenses: BackupUpcomingExpense[];
  budgets: BackupBudget[];
  loans: BackupLoan[];
  loanRepayments: BackupLoanRepayment[];
  deliveries: BackupDelivery[];
  counts: BackupPreviewCounts;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
}

function pickEnum<T extends string>(value: unknown, allowed: Set<T>, fallback?: T): T {
  if (typeof value === 'string' && allowed.has(value as T)) return value as T;
  if (fallback !== undefined) return fallback;
  throw new Error('Invalid enum value.');
}

function normalizeBackupAttachment(value: unknown): { attachmentId: string | null; attachment: AttachmentMeta | null } {
  // Binary receipt payloads are stored outside JSON backups, so omit stale attachment references cleanly.
  void value;
  return { attachmentId: null, attachment: null };
}

function safeCollect<T>(
  rawList: unknown,
  maxItems: number,
  mapper: (rec: Record<string, unknown>) => T,
  onSkip: () => void
): T[] {
  if (!Array.isArray(rawList)) return [];
  const out: T[] = [];
  const seen = new Set<string>();
  for (const item of rawList.slice(0, maxItems)) {
    const rec = asRecord(item);
    if (!rec) {
      onSkip();
      continue;
    }
    try {
      const mapped = mapper(rec);
      const id = (mapped as { id?: string }).id;
      if (id && seen.has(id)) {
        onSkip();
        continue;
      }
      if (id) seen.add(id);
      out.push(mapped);
    } catch {
      onSkip();
    }
  }
  return out;
}

export function parseAndValidateBackup(rawJson: string): ParsedBackup {
  const byteLength = new TextEncoder().encode(rawJson).byteLength;
  if (byteLength === 0) {
    throw new Error('The selected backup file is empty.');
  }
  if (byteLength > MAX_BACKUP_BYTES) {
    throw new Error('Backup file is larger than the 5 MB limit.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  const root = asRecord(parsed);
  if (!root) {
    throw new Error('Backup file must contain a JSON object.');
  }

  const hasKnownSection = [
    'accounts',
    'categories',
    'transactions',
    'transfers',
    'upcomingExpenses',
    'budgets',
    'loans',
    'loanRepayments',
    'deliveries',
  ].some((key) => Array.isArray(root[key]));

  if (!hasKnownSection) {
    throw new Error('This file does not look like a KwartaKo JSON backup.');
  }

  let ignoredInvalid = 0;
  const skip = () => {
    ignoredInvalid += 1;
  };

  const accounts = safeCollect<BackupAccount>(
    root.accounts,
    200,
    (r) => ({
      id: sanitizeId(asString(r.id), 'account'),
      name: sanitizeRequiredText(asString(r.name), LIMITS.accountName, 'Account name'),
      accountType: pickEnum(r.accountType, ACCOUNT_TYPES, 'other'),
      institution: sanitizeOptionalText(asString(r.institution), LIMITS.institution) || 'Custom',
      openingBalanceCentavos: assertIntCentavos(asNumber(r.openingBalanceCentavos), {
        min: -LIMITS.maxCentavos,
        label: 'Opening balance',
      }),
      color: sanitizeHexColor(asString(r.color)),
      notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesShort),
      isArchived: Boolean(r.isArchived),
    }),
    skip
  );

  const categories = safeCollect<BackupCategory>(
    root.categories,
    200,
    (r) => ({
      id: sanitizeId(asString(r.id), 'category'),
      name: sanitizeRequiredText(asString(r.name), LIMITS.categoryName, 'Category name'),
      kind: pickEnum(r.kind, CATEGORY_KINDS),
      color: sanitizeHexColor(asString(r.color)),
      icon: sanitizeIcon(asString(r.icon)),
      isDefault: Boolean(r.isDefault),
      isArchived: Boolean(r.isArchived),
    }),
    skip
  );

  const transactions = safeCollect<BackupTransaction>(
    root.transactions,
    2000,
    (r) => {
      const kind = pickEnum(r.kind, TX_KINDS);
      const paymentStatus: PaymentStatus = kind === 'income' ? 'paid' : pickEnum(r.paymentStatus, PAYMENT_STATUSES, 'paid');
      const att = normalizeBackupAttachment(r.attachment);
      return {
        id: sanitizeId(asString(r.id), 'transaction'),
        kind,
        amountCentavos: assertIntCentavos(asNumber(r.amountCentavos), { min: 1, label: 'Amount' }),
        title: sanitizeRequiredText(asString(r.title), LIMITS.transactionTitle, 'Title'),
        categoryId: sanitizeNullableId(asNullableString(r.categoryId), 'category'),
        accountId: sanitizeNullableId(asNullableString(r.accountId), 'account'),
        transactionDate: sanitizeDate(asString(r.transactionDate), 'Transaction date'),
        paymentStatus,
        notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesLong),
        attachmentId: att.attachmentId,
        attachment: att.attachment,
        upcomingExpenseId: sanitizeNullableId(asNullableString(r.upcomingExpenseId), 'upcoming expense'),
      };
    },
    skip
  );

  const transfers = safeCollect<BackupTransfer>(
    root.transfers,
    1000,
    (r) => {
      const fromAccountId = sanitizeId(asString(r.fromAccountId), 'source account');
      const toAccountId = sanitizeId(asString(r.toAccountId), 'destination account');
      if (fromAccountId === toAccountId) {
        throw new Error('Self-transfer is not allowed.');
      }
      return {
        id: sanitizeId(asString(r.id), 'transfer'),
        fromAccountId,
        toAccountId,
        amountCentavos: assertIntCentavos(asNumber(r.amountCentavos), { min: 1, label: 'Transfer amount' }),
        transferDate: sanitizeDate(asString(r.transferDate), 'Transfer date'),
        notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesShort),
      };
    },
    skip
  );

  const upcomingExpenses = safeCollect<BackupUpcomingExpense>(
    root.upcomingExpenses,
    500,
    (r) => {
      const status = pickEnum(r.status, UPCOMING_STATUSES, 'upcoming');
      const paidTransactionId = sanitizeNullableId(asNullableString(r.paidTransactionId), 'paid transaction');
      return {
        id: sanitizeId(asString(r.id), 'upcoming expense'),
        description: sanitizeRequiredText(asString(r.description), LIMITS.upcomingDescription, 'Description'),
        amountCentavos: assertIntCentavos(asNumber(r.amountCentavos), { min: 1, label: 'Amount' }),
        categoryId: sanitizeNullableId(asNullableString(r.categoryId), 'category'),
        accountId: sanitizeNullableId(asNullableString(r.accountId), 'account'),
        dueDate: sanitizeDate(asString(r.dueDate), 'Due date'),
        status: status === 'paid' && paidTransactionId ? 'paid' : 'upcoming',
        paidTransactionId: status === 'paid' && paidTransactionId ? paidTransactionId : null,
        notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesShort),
      };
    },
    skip
  );

  const budgets = safeCollect<BackupBudget>(
    root.budgets,
    200,
    (r) => ({
      id: sanitizeId(asString(r.id), 'budget'),
      categoryId: sanitizeId(asString(r.categoryId), 'category'),
      amountCentavos: assertIntCentavos(asNumber(r.amountCentavos), { min: 1, label: 'Budget amount' }),
      period: pickEnum(r.period, BUDGET_PERIODS, 'monthly'),
      notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesShort),
    }),
    skip
  );

  const loans = safeCollect<BackupLoan>(
    root.loans,
    300,
    (r) => ({
      id: sanitizeId(asString(r.id), 'loan'),
      direction: pickEnum(r.direction, LOAN_DIRECTIONS),
      counterparty: sanitizeRequiredText(asString(r.counterparty), LIMITS.counterparty, 'Counterparty'),
      principalCentavos: assertIntCentavos(asNumber(r.principalCentavos), { min: 1, label: 'Principal' }),
      startDate: sanitizeDate(asString(r.startDate), 'Start date'),
      dueDate: sanitizeNullableDate(asNullableString(r.dueDate), 'Due date'),
      status: pickEnum(r.status, LOAN_STATUSES, 'active'),
      notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesShort),
    }),
    skip
  );

  const loanRepayments = safeCollect<BackupLoanRepayment>(
    root.loanRepayments,
    1000,
    (r) => ({
      id: sanitizeId(asString(r.id), 'repayment'),
      loanId: sanitizeId(asString(r.loanId), 'loan'),
      amountCentavos: assertIntCentavos(asNumber(r.amountCentavos), { min: 1, label: 'Repayment amount' }),
      repaymentDate: sanitizeDate(asString(r.repaymentDate), 'Repayment date'),
      status: pickEnum(r.status, REPAYMENT_STATUSES, 'completed'),
      accountId: sanitizeNullableId(asNullableString(r.accountId), 'account'),
      notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesShort),
    }),
    skip
  );

  const deliveries = safeCollect<BackupDelivery>(
    root.deliveries,
    500,
    (r) => {
      const att = normalizeBackupAttachment(r.attachment);
      return {
        id: sanitizeId(asString(r.id), 'delivery'),
        platform: pickEnum(r.platform, DELIVERY_PLATFORMS),
        productName: sanitizeRequiredText(asString(r.productName), LIMITS.productName, 'Product name'),
        orderRef: sanitizeOptionalText(asString(r.orderRef), LIMITS.orderRef),
        orderDate: sanitizeDate(asString(r.orderDate), 'Order date'),
        expectedArrivalDate: sanitizeNullableDate(asNullableString(r.expectedArrivalDate), 'Expected arrival date'),
        actualArrivalDate: sanitizeNullableDate(asNullableString(r.actualArrivalDate), 'Actual arrival date'),
        amountCentavos: assertIntCentavos(asNumber(r.amountCentavos), { min: 0, label: 'Order amount' }),
        status: pickEnum(r.status, DELIVERY_STATUSES, 'ordered'),
        notes: sanitizeOptionalText(asString(r.notes), LIMITS.notesLong),
        attachmentId: att.attachmentId,
        attachment: att.attachment,
      };
    },
    skip
  );

  const exportedAt =
    typeof root.exportedAt === 'string' && root.exportedAt.length <= LIMITS.isoDateTime && PATTERNS.date.test(root.exportedAt.slice(0, 10))
      ? root.exportedAt
      : null;

  const schemaVersion = typeof root.schemaVersion === 'number' && Number.isFinite(root.schemaVersion) ? Math.floor(root.schemaVersion) : 1;

  const total =
    accounts.length +
    categories.length +
    transactions.length +
    transfers.length +
    upcomingExpenses.length +
    budgets.length +
    loans.length +
    loanRepayments.length +
    deliveries.length;

  return {
    exportedAt,
    schemaVersion,
    accounts,
    categories,
    transactions,
    transfers,
    upcomingExpenses,
    budgets,
    loans,
    loanRepayments,
    deliveries,
    counts: {
      accounts: accounts.length,
      categories: categories.length,
      transactions: transactions.length,
      transfers: transfers.length,
      upcomingExpenses: upcomingExpenses.length,
      budgets: budgets.length,
      loans: loans.length,
      loanRepayments: loanRepayments.length,
      deliveries: deliveries.length,
      total,
      ignoredInvalid,
    },
  };
}
