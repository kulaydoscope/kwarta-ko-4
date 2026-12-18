export type ThemePreference = 'light' | 'dark' | 'blue-dark' | 'system';
export type ResolvedTheme = 'light' | 'dark' | 'blue-dark';
export type AvatarStyle = 'obsidian' | 'slate' | 'cobalt' | 'indigo' | 'teal' | 'emerald' | 'amber' | 'rose';

export const AVATAR_STYLES: ReadonlyArray<{ id: AvatarStyle; label: string; bg: string; fg: string }> = [
  { id: 'obsidian', label: 'Obsidian', bg: '#111318', fg: '#F8FAFC' },
  { id: 'slate', label: 'Slate', bg: '#3B4252', fg: '#F8FAFC' },
  { id: 'cobalt', label: 'Cobalt', bg: '#0066CC', fg: '#FFFFFF' },
  { id: 'indigo', label: 'Indigo', bg: '#3F51B5', fg: '#FFFFFF' },
  { id: 'teal', label: 'Teal', bg: '#0F766E', fg: '#FFFFFF' },
  { id: 'emerald', label: 'Emerald', bg: '#16794A', fg: '#FFFFFF' },
  { id: 'amber', label: 'Amber', bg: '#B45309', fg: '#FFFFFF' },
  { id: 'rose', label: 'Rose', bg: '#BE185D', fg: '#FFFFFF' },
] as const;

export type CurrencyCode = 'PHP' | 'USD' | 'EUR' | 'SGD' | 'JPY' | 'GBP';
export type DateFormatPattern = 'MMM d, yyyy' | 'yyyy-MM-dd' | 'dd/MM/yyyy' | 'MM/dd/yyyy';

export type AccountType = 'bank' | 'ewallet' | 'cash' | 'credit' | 'savings' | 'other';
export type CategoryKind = 'income' | 'expense';
export type TransactionKind = 'income' | 'expense';
export type PaymentStatus = 'paid' | 'unpaid';
export type UpcomingStatus = 'upcoming' | 'paid';
export type UpcomingDerivedStatus = 'paid' | 'overdue' | 'due_today' | 'scheduled';
export type BudgetPeriod = 'weekly' | 'monthly' | 'yearly';
export type LoanDirection = 'borrowed' | 'lent';
export type LoanStatus = 'active' | 'settled';
export type RepaymentStatus = 'completed' | 'scheduled';
export type DeliveryPlatform = 'Shopee' | 'TikTok Shop';
export type DeliveryStatus =
  | 'ordered'
  | 'to_ship'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export type DateRangePreset = 'daily' | 'weekly' | 'monthly' | 'custom';

export interface DateRange {
  preset: DateRangePreset;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  label: string;
}

export type AppRoute =
  | '/'
  | '/welcome'
  | '/auth'
  | '/dashboard'
  | '/transactions'
  | '/income'
  | '/expenses'
  | '/transfers'
  | '/upcoming'
  | '/budgets'
  | '/reports'
  | '/deliveries'
  | '/accounts'
  | '/loans'
  | '/settings';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface UserProfile {
  id: string;
  email: string;
  workspaceName?: string;
  displayName: string;
  avatarStyle?: AvatarStyle;
  photoUrl: string | null;
  authProvider: 'google' | 'password' | 'name';
  currencyCode: CurrencyCode;
  dateFormat: DateFormatPattern;
  theme: ThemePreference;
  syncVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ImportBackupSummary {
  added: number;
  skipped: number;
  counts: {
    accounts: number;
    categories: number;
    transactions: number;
    transfers: number;
    upcomingExpenses: number;
    budgets: number;
    loans: number;
    loanRepayments: number;
    deliveries: number;
  };
}

export interface AttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface Account {
  id: string;
  name: string;
  accountType: AccountType;
  institution: string;
  openingBalanceCentavos: number;
  color: string;
  notes: string;
  isArchived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  isDefault: boolean;
  isArchived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  kind: TransactionKind;
  amountCentavos: number;
  title: string;
  categoryId: string | null;
  accountId: string | null;
  transactionDate: string; // YYYY-MM-DD
  paymentStatus: PaymentStatus;
  notes: string;
  attachmentId: string | null;
  attachment: AttachmentMeta | null;
  upcomingExpenseId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Transfer {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amountCentavos: number;
  transferDate: string; // YYYY-MM-DD
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpcomingExpense {
  id: string;
  description: string;
  amountCentavos: number;
  categoryId: string | null;
  accountId: string | null;
  dueDate: string; // YYYY-MM-DD
  status: UpcomingStatus;
  paidTransactionId: string | null;
  paidAt: string | null;
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  amountCentavos: number;
  period: BudgetPeriod;
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Loan {
  id: string;
  direction: LoanDirection;
  counterparty: string;
  principalCentavos: number;
  startDate: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  status: LoanStatus;
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoanRepayment {
  id: string;
  loanId: string;
  amountCentavos: number;
  repaymentDate: string; // YYYY-MM-DD
  status: RepaymentStatus;
  accountId: string | null;
  notes: string;
  createdAt: string;
}

export interface Delivery {
  id: string;
  platform: DeliveryPlatform;
  productName: string;
  orderRef: string;
  orderDate: string; // YYYY-MM-DD
  expectedArrivalDate: string | null; // YYYY-MM-DD
  actualArrivalDate: string | null; // YYYY-MM-DD
  amountCentavos: number;
  status: DeliveryStatus;
  notes: string;
  attachmentId: string | null;
  attachment: AttachmentMeta | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BootstrapData {
  user: UserProfile;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  transfers: Transfer[];
  upcomingExpenses: UpcomingExpense[];
  budgets: Budget[];
  loans: Loan[];
  loanRepayments: LoanRepayment[];
  deliveries: Delivery[];
  syncVersion: number;
  serverTime: string;
}

export interface InstitutionPreset {
  id: string;
  name: string;
  shortCode: string;
  defaultType: AccountType;
  bgColor: string;
  textColor: string;
}

// Typographic monogram presets (not official trademark logos).
export const INSTITUTION_PRESETS: InstitutionPreset[] = [
  { id: 'BPI', name: 'BPI', shortCode: 'BPI', defaultType: 'bank', bgColor: '#9E1B22', textColor: '#FFFFFF' },
  { id: 'GCash', name: 'GCash', shortCode: 'GC', defaultType: 'ewallet', bgColor: '#006CE6', textColor: '#FFFFFF' },
  { id: 'GoTyme Bank', name: 'GoTyme Bank', shortCode: 'GT', defaultType: 'bank', bgColor: '#0C3B3E', textColor: '#7FFFD4' },
  { id: 'BDO', name: 'BDO', shortCode: 'BDO', defaultType: 'bank', bgColor: '#00358E', textColor: '#FDE047' },
  { id: 'MariBank', name: 'MariBank', shortCode: 'MB', defaultType: 'bank', bgColor: '#D9531E', textColor: '#FFFFFF' },
  { id: 'Custom', name: 'Custom account', shortCode: 'KK', defaultType: 'other', bgColor: '#111318', textColor: '#FFFFFF' },
];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  bank: 'Bank account',
  ewallet: 'E-wallet',
  cash: 'Cash on hand',
  credit: 'Credit line',
  savings: 'Savings',
  other: 'Other',
};

export const DELIVERY_STATUS_META: Record<
  DeliveryStatus,
  { label: string; order: number; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }
> = {
  ordered: { label: 'Ordered', order: 1, tone: 'neutral' },
  to_ship: { label: 'To ship', order: 2, tone: 'neutral' },
  shipped: { label: 'Shipped', order: 3, tone: 'info' },
  out_for_delivery: { label: 'Out for delivery', order: 4, tone: 'warning' },
  delivered: { label: 'Delivered', order: 5, tone: 'success' },
  cancelled: { label: 'Cancelled', order: 6, tone: 'danger' },
  returned: { label: 'Returned', order: 7, tone: 'danger' },
};

export const DELIVERY_STATUS_ORDER: DeliveryStatus[] = [
  'ordered',
  'to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
];

export const CURRENCY_OPTIONS: Array<{ code: CurrencyCode; symbol: string; label: string; locale: string }> = [
  { code: 'PHP', symbol: '₱', label: 'Philippine Peso (₱)', locale: 'en-PH' },
  { code: 'USD', symbol: '$', label: 'US Dollar ($)', locale: 'en-US' },
  { code: 'SGD', symbol: 'S$', label: 'Singapore Dollar (S$)', locale: 'en-SG' },
  { code: 'EUR', symbol: '€', label: 'Euro (€)', locale: 'en-IE' },
  { code: 'GBP', symbol: '£', label: 'British Pound (£)', locale: 'en-GB' },
  { code: 'JPY', symbol: '¥', label: 'Japanese Yen (¥)', locale: 'ja-JP' },
];

export const DATE_FORMAT_OPTIONS: Array<{ value: DateFormatPattern; label: string; example: string }> = [
  { value: 'MMM d, yyyy', label: 'Dec 16, 2026', example: 'Dec 16, 2026' },
  { value: 'yyyy-MM-dd', label: '2026-12-16', example: '2026-12-16' },
  { value: 'dd/MM/yyyy', label: '16/12/2026', example: '16/12/2026' },
  { value: 'MM/dd/yyyy', label: '12/16/2026', example: '12/16/2026' },
];

export const DEFAULT_CATEGORIES: Array<{ name: string; kind: CategoryKind; color: string; icon: string }> = [
  // Income
  { name: 'Salary', kind: 'income', color: '#16794A', icon: 'briefcase' },
  { name: 'Freelance', kind: 'income', color: '#1B7F6E', icon: 'laptop' },
  { name: 'Business', kind: 'income', color: '#2F6F4E', icon: 'store' },
  { name: 'Allowance', kind: 'income', color: '#3B7A57', icon: 'wallet' },
  { name: 'Interest & Dividends', kind: 'income', color: '#2A6F7F', icon: 'trending-up' },
  { name: 'Other Income', kind: 'income', color: '#5D736F', icon: 'plus-circle' },
  // Expenses
  { name: 'Food & Dining', kind: 'expense', color: '#B45309', icon: 'utensils' },
  { name: 'Groceries', kind: 'expense', color: '#4D7C0F', icon: 'shopping-basket' },
  { name: 'Bills & Utilities', kind: 'expense', color: '#0F766E', icon: 'zap' },
  { name: 'Rent & Housing', kind: 'expense', color: '#334155', icon: 'home' },
  { name: 'Transportation', kind: 'expense', color: '#1D4ED8', icon: 'car' },
  { name: 'Online Shopping', kind: 'expense', color: '#C2410C', icon: 'package' },
  { name: 'Health & Wellness', kind: 'expense', color: '#BE123C', icon: 'heart' },
  { name: 'Subscriptions', kind: 'expense', color: '#6D28D9', icon: 'repeat' },
  { name: 'Personal Care', kind: 'expense', color: '#9D174D', icon: 'sparkles' },
  { name: 'Education', kind: 'expense', color: '#0369A1', icon: 'book-open' },
  { name: 'Other Expense', kind: 'expense', color: '#64748B', icon: 'tag' },
];

export const CATEGORY_COLOR_SWATCHES = [
  '#16794A',
  '#1B7F6E',
  '#4D7C0F',
  '#0369A1',
  '#1D4ED8',
  '#334155',
  '#6D28D9',
  '#B45309',
  '#C2410C',
  '#BE123C',
  '#9D174D',
  '#64748B',
];

export const CATEGORY_ICON_OPTIONS = [
  'tag',
  'briefcase',
  'laptop',
  'store',
  'wallet',
  'trending-up',
  'utensils',
  'shopping-basket',
  'zap',
  'home',
  'car',
  'package',
  'heart',
  'repeat',
  'book-open',
  'coffee',
  'smartphone',
  'gift',
  'shield',
  'plane',
];

export const ALLOWED_ATTACHMENT_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MiB

export const STORAGE_NOTE_LIMITS = {
  maxFileMb: 5,
  dbStorageGb: 1,
};
