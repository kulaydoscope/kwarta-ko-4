import type {
  Account,
  Budget,
  Category,
  Delivery,
  Loan,
  LoanRepayment,
  Transaction,
  Transfer,
  UpcomingExpense,
} from '../shared/types.ts';

// Strictly illustrative, static preview records rendered ONLY on the public landing page walkthrough.
// Never stored in or mixed with any authenticated user's database.
const T = '2026-12-16T08:00:00.000Z';
export const PREVIEW_TODAY = '2026-12-16';

export const PREVIEW_ACCOUNTS: Account[] = [
  { id: 'p-bpi', name: 'BPI Payroll', accountType: 'bank', institution: 'BPI', openingBalanceCentavos: 2450000, color: '#9E1B22', notes: '', isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'p-gcash', name: 'GCash Daily', accountType: 'ewallet', institution: 'GCash', openingBalanceCentavos: 380000, color: '#006CE6', notes: '', isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'p-gotyme', name: 'GoTyme Go Save', accountType: 'savings', institution: 'GoTyme Bank', openingBalanceCentavos: 4200000, color: '#0C3B3E', notes: '', isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'p-bdo', name: 'BDO Kabayan', accountType: 'bank', institution: 'BDO', openingBalanceCentavos: 1150000, color: '#00358E', notes: '', isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'p-mari', name: 'MariBank Reserve', accountType: 'savings', institution: 'MariBank', openingBalanceCentavos: 1850000, color: '#D9531E', notes: '', isArchived: false, version: 1, createdAt: T, updatedAt: T },
];

export const PREVIEW_CATEGORIES: Category[] = [
  { id: 'pc-sal', name: 'Salary', kind: 'income', color: '#16794A', icon: 'briefcase', isDefault: true, isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'pc-free', name: 'Freelance', kind: 'income', color: '#1B7F6E', icon: 'laptop', isDefault: true, isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'pc-groc', name: 'Groceries', kind: 'expense', color: '#4D7C0F', icon: 'shopping-basket', isDefault: true, isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'pc-food', name: 'Food & Dining', kind: 'expense', color: '#B45309', icon: 'utensils', isDefault: true, isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'pc-bills', name: 'Bills & Utilities', kind: 'expense', color: '#0F766E', icon: 'zap', isDefault: true, isArchived: false, version: 1, createdAt: T, updatedAt: T },
  { id: 'pc-shop', name: 'Online Shopping', kind: 'expense', color: '#C2410C', icon: 'package', isDefault: true, isArchived: false, version: 1, createdAt: T, updatedAt: T },
];

export const PREVIEW_TRANSACTIONS: Transaction[] = [
  { id: 'pt-1', kind: 'income', amountCentavos: 3250000, title: 'Mid-month payroll', categoryId: 'pc-sal', accountId: 'p-bpi', transactionDate: '2026-12-15', paymentStatus: 'paid', notes: '', attachmentId: null, attachment: null, upcomingExpenseId: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pt-2', kind: 'expense', amountCentavos: 428500, title: 'Weekly grocery run', categoryId: 'pc-groc', accountId: 'p-bpi', transactionDate: '2026-12-14', paymentStatus: 'paid', notes: 'Receipt attached', attachmentId: 'pa-1', attachment: { id: 'pa-1', fileName: 'grocery-dec14.png', mimeType: 'image/png', sizeBytes: 184320, createdAt: T }, upcomingExpenseId: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pt-3', kind: 'expense', amountCentavos: 189900, title: 'Fiber internet bill', categoryId: 'pc-bills', accountId: 'p-gcash', transactionDate: '2026-12-12', paymentStatus: 'paid', notes: '', attachmentId: null, attachment: null, upcomingExpenseId: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pt-4', kind: 'income', amountCentavos: 850000, title: 'UI design retainer', categoryId: 'pc-free', accountId: 'p-gotyme', transactionDate: '2026-12-10', paymentStatus: 'paid', notes: '', attachmentId: null, attachment: null, upcomingExpenseId: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pt-5', kind: 'expense', amountCentavos: 264000, title: 'Coffee & weekday meals', categoryId: 'pc-food', accountId: 'p-gcash', transactionDate: '2026-12-09', paymentStatus: 'paid', notes: '', attachmentId: null, attachment: null, upcomingExpenseId: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pt-6', kind: 'expense', amountCentavos: 195000, title: 'Home desk accessories', categoryId: 'pc-shop', accountId: 'p-gcash', transactionDate: '2026-12-08', paymentStatus: 'unpaid', notes: 'Split with roommate', attachmentId: null, attachment: null, upcomingExpenseId: null, version: 1, createdAt: T, updatedAt: T },
];

export const PREVIEW_TRANSFERS: Transfer[] = [
  { id: 'ptr-1', fromAccountId: 'p-bpi', toAccountId: 'p-gotyme', amountCentavos: 800000, transferDate: '2026-12-15', notes: 'Monthly savings', version: 1, createdAt: T, updatedAt: T },
  { id: 'ptr-2', fromAccountId: 'p-bpi', toAccountId: 'p-gcash', amountCentavos: 400000, transferDate: '2026-12-13', notes: 'Daily wallet refill', version: 1, createdAt: T, updatedAt: T },
];

export const PREVIEW_UPCOMING: UpcomingExpense[] = [
  { id: 'pu-1', description: 'Electricity bill', amountCentavos: 342000, categoryId: 'pc-bills', accountId: 'p-bpi', dueDate: '2026-12-20', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: T, updatedAt: T },
  { id: 'pu-2', description: 'Condo association dues', amountCentavos: 280000, categoryId: 'pc-bills', accountId: 'p-bdo', dueDate: '2026-12-28', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: T, updatedAt: T },
];

export const PREVIEW_BUDGETS: Budget[] = [
  { id: 'pb-1', categoryId: 'pc-groc', amountCentavos: 500000, period: 'monthly', notes: '', version: 1, createdAt: T, updatedAt: T },
  { id: 'pb-2', categoryId: 'pc-food', amountCentavos: 400000, period: 'monthly', notes: '', version: 1, createdAt: T, updatedAt: T },
  { id: 'pb-3', categoryId: 'pc-bills', amountCentavos: 600000, period: 'monthly', notes: '', version: 1, createdAt: T, updatedAt: T },
  { id: 'pb-4', categoryId: 'pc-shop', amountCentavos: 250000, period: 'monthly', notes: '', version: 1, createdAt: T, updatedAt: T },
];

export const PREVIEW_LOANS: Loan[] = [];
export const PREVIEW_REPAYMENTS: LoanRepayment[] = [];

export const PREVIEW_DELIVERIES: Delivery[] = [
  { id: 'pd-1', platform: 'Shopee', productName: 'Ceramic pour-over coffee set', orderRef: 'SHP-261214', orderDate: '2026-12-14', expectedArrivalDate: '2026-12-17', actualArrivalDate: null, amountCentavos: 114000, status: 'out_for_delivery', notes: '', attachmentId: null, attachment: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pd-2', platform: 'TikTok Shop', productName: 'Linen desk mat (warm sand)', orderRef: 'TTS-88412', orderDate: '2026-12-13', expectedArrivalDate: '2026-12-19', actualArrivalDate: null, amountCentavos: 49900, status: 'shipped', notes: '', attachmentId: null, attachment: null, version: 1, createdAt: T, updatedAt: T },
  { id: 'pd-3', platform: 'Shopee', productName: 'USB-C braided charging cable', orderRef: 'SHP-261209', orderDate: '2026-12-09', expectedArrivalDate: '2026-12-12', actualArrivalDate: '2026-12-12', amountCentavos: 28500, status: 'delivered', notes: '', attachmentId: null, attachment: null, version: 1, createdAt: T, updatedAt: T },
];
