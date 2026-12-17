import type {
  Account,
  BootstrapData,
  Budget,
  Category,
  CurrencyCode,
  DateFormatPattern,
  DateRange,
  DateRangePreset,
  Delivery,
  Loan,
  LoanRepayment,
  Transaction,
  Transfer,
  UpcomingDerivedStatus,
  UpcomingExpense,
} from './types.ts';
import { CURRENCY_OPTIONS } from './types.ts';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

export function getTodayDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateUTC(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function toIsoDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const dt = parseIsoDateUTC(isoDate);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return toIsoDateUTC(dt);
}

/**
 * Exact decimal string/number to integer centavos without floating-point drift.
 * Accepts commas/spaces. Rejects NaN, Infinity, or more than 2 decimal places.
 */
export function parseAmountToCentavos(
  raw: string | number,
  options: { allowNegative?: boolean; allowZero?: boolean } = {},
): number | null {
  const { allowNegative = false, allowZero = false } = options;
  const str = (typeof raw === 'number' ? String(raw) : raw).replace(/[,\s₱$€£¥]/g, '').trim();
  if (!str) return null;
  const match = /^([+-]?)(\d+)(?:\.(\d*))?$/.exec(str);
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  if (sign < 0 && !allowNegative) return null;
  const wholeStr = match[2];
  const fracStr = match[3] ?? '';
  if (fracStr.length > 2) return null;
  if (wholeStr.length > 12) return null; // prevents exceeding JS safe integer
  const paddedFrac = fracStr.padEnd(2, '0');
  const value = sign * (Number(wholeStr) * 100 + Number(paddedFrac));
  if (!Number.isSafeInteger(value)) return null;
  if (value === 0 && !allowZero) return null;
  return Object.is(value, -0) ? 0 : value;
}

export function centavosToInputString(centavos: number): string {
  const sign = centavos < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(centavos));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

export function getCurrencySymbol(currencyCode: CurrencyCode = 'PHP'): string {
  return CURRENCY_OPTIONS.find((c) => c.code === currencyCode)?.symbol ?? '₱';
}

export function formatCurrency(
  centavos: number,
  currencyCode: CurrencyCode = 'PHP',
  opts: { showSign?: boolean; compact?: boolean; hideDecimals?: boolean } = {},
): string {
  const { showSign = false, compact = false, hideDecimals = false } = opts;
  const meta = CURRENCY_OPTIONS.find((c) => c.code === currencyCode) ?? CURRENCY_OPTIONS[0];
  const amount = centavos / 100;
  const abs = Math.abs(amount);
  const sign = centavos < 0 ? '-' : showSign && centavos > 0 ? '+' : '';
  const isJpy = currencyCode === 'JPY';

  if (compact && abs >= 1000) {
    const formatted = new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: abs >= 100000 ? 1 : 2,
    }).format(abs);
    return `${sign}${meta.symbol}${formatted}`;
  }

  const digits = isJpy || hideDecimals ? 0 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs);
  return `${sign}${meta.symbol}${formatted}`;
}

export function formatDisplayDate(
  isoDate: string | null | undefined,
  pattern: DateFormatPattern = 'MMM d, yyyy',
): string {
  if (!isoDate || !isValidIsoDate(isoDate)) return '—';
  const [yStr, mStr, dStr] = isoDate.split('-');
  const m = Number(mStr);
  const d = Number(dStr);
  switch (pattern) {
    case 'yyyy-MM-dd':
      return isoDate;
    case 'dd/MM/yyyy':
      return `${dStr}/${mStr}/${yStr}`;
    case 'MM/dd/yyyy':
      return `${mStr}/${dStr}/${yStr}`;
    case 'MMM d, yyyy':
    default:
      return `${SHORT_MONTHS[m - 1]} ${d}, ${yStr}`;
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function resolveDateRange(
  preset: DateRangePreset,
  customStart?: string,
  customEnd?: string,
  anchorDate: string = getTodayDateString(),
): DateRange {
  const safeAnchor = isValidIsoDate(anchorDate) ? anchorDate : getTodayDateString();
  const dt = parseIsoDateUTC(safeAnchor);

  if (preset === 'daily') {
    return {
      preset,
      startDate: safeAnchor,
      endDate: safeAnchor,
      label: formatDisplayDate(safeAnchor),
    };
  }

  if (preset === 'weekly') {
    // Monday to Sunday containing anchorDate
    const dayOfWeek = dt.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const startDate = addDaysIso(safeAnchor, diffToMon);
    const endDate = addDaysIso(startDate, 6);
    return {
      preset,
      startDate,
      endDate,
      label: `${formatDisplayDate(startDate)} – ${formatDisplayDate(endDate)}`,
    };
  }

  if (preset === 'custom') {
    let start = customStart && isValidIsoDate(customStart) ? customStart : safeAnchor;
    let end = customEnd && isValidIsoDate(customEnd) ? customEnd : start;
    if (start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    return {
      preset,
      startDate: start,
      endDate: end,
      label: start === end ? formatDisplayDate(start) : `${formatDisplayDate(start)} – ${formatDisplayDate(end)}`,
    };
  }

  // monthly
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  const startDate = toIsoDateUTC(new Date(Date.UTC(y, m, 1)));
  const endDate = toIsoDateUTC(new Date(Date.UTC(y, m + 1, 0)));
  return {
    preset: 'monthly',
    startDate,
    endDate,
    label: `${SHORT_MONTHS[m]} ${y}`,
  };
}

export function isDateInRange(isoDate: string, range: Pick<DateRange, 'startDate' | 'endDate'>): boolean {
  return isoDate >= range.startDate && isoDate <= range.endDate;
}

/**
 * Derive authoritative account balances from opening balances, paid transactions, and transfers.
 * Unpaid expenses and upcoming obligations never modify an account balance until marked paid.
 */
export function computeAccountBalances(
  accounts: Account[],
  transactions: Transaction[],
  transfers: Transfer[],
): Map<string, number> {
  const balances = new Map<string, number>();
  for (const acc of accounts) {
    balances.set(acc.id, acc.openingBalanceCentavos);
  }

  for (const tx of transactions) {
    if (!tx.accountId || tx.paymentStatus !== 'paid') continue;
    const current = balances.get(tx.accountId);
    if (current === undefined) continue;
    if (tx.kind === 'income') {
      balances.set(tx.accountId, current + tx.amountCentavos);
    } else {
      balances.set(tx.accountId, current - tx.amountCentavos);
    }
  }

  for (const tr of transfers) {
    const fromBal = balances.get(tr.fromAccountId);
    if (fromBal !== undefined) {
      balances.set(tr.fromAccountId, fromBal - tr.amountCentavos);
    }
    const toBal = balances.get(tr.toAccountId);
    if (toBal !== undefined) {
      balances.set(tr.toAccountId, toBal + tr.amountCentavos);
    }
  }

  return balances;
}

export function getUpcomingDerivedStatus(item: UpcomingExpense, today: string): UpcomingDerivedStatus {
  if (item.status === 'paid') return 'paid';
  if (item.dueDate < today) return 'overdue';
  if (item.dueDate === today) return 'due_today';
  return 'scheduled';
}

export interface LoanComputedSummary {
  repaidCentavos: number;
  scheduledCentavos: number;
  outstandingCentavos: number;
  percentRepaid: number;
  isSettled: boolean;
}

export function computeLoanSummary(loan: Loan, repayments: LoanRepayment[]): LoanComputedSummary {
  let repaidCentavos = 0;
  let scheduledCentavos = 0;
  for (const r of repayments) {
    if (r.loanId !== loan.id) continue;
    if (r.status === 'completed') repaidCentavos += r.amountCentavos;
    else scheduledCentavos += r.amountCentavos;
  }
  const outstandingCentavos = Math.max(0, loan.principalCentavos - repaidCentavos);
  const percentRepaid =
    loan.principalCentavos > 0 ? Math.min(100, Math.round((repaidCentavos / loan.principalCentavos) * 100)) : 100;
  return {
    repaidCentavos,
    scheduledCentavos,
    outstandingCentavos,
    percentRepaid,
    isSettled: loan.status === 'settled' || outstandingCentavos === 0,
  };
}

export interface DashboardMetrics {
  totalIncomeCentavos: number;
  totalActualExpensesCentavos: number;
  netCashFlowCentavos: number;
  totalTransfersCentavos: number;
  totalAvailableBalanceCentavos: number;
  unpaidExpensesCentavos: number;
  unpaidExpensesCount: number;
  upcomingExpensesCentavos: number;
  upcomingExpensesCount: number;
  overdueUpcomingCentavos: number;
  overdueUpcomingCount: number;
  scheduledUpcomingCentavos: number;
  scheduledUpcomingCount: number;
  projectedRemainingBalanceCentavos: number;
  loansBorrowedOutstandingCentavos: number;
  loansLentOutstandingCentavos: number;
  deliveriesActiveCount: number;
  deliveriesActiveTotalCentavos: number;
  accountBalances: Map<string, number>;
}

export function computeDashboardMetrics(
  data: Pick<
    BootstrapData,
    'accounts' | 'transactions' | 'transfers' | 'upcomingExpenses' | 'loans' | 'loanRepayments' | 'deliveries'
  >,
  range: Pick<DateRange, 'startDate' | 'endDate'>,
  today: string = getTodayDateString(),
): DashboardMetrics {
  const accountBalances = computeAccountBalances(data.accounts, data.transactions, data.transfers);

  let totalAvailableBalanceCentavos = 0;
  for (const acc of data.accounts) {
    const bal = accountBalances.get(acc.id) ?? 0;
    if (!acc.isArchived || bal !== 0) {
      totalAvailableBalanceCentavos += bal;
    }
  }

  let totalIncomeCentavos = 0;
  let totalActualExpensesCentavos = 0;
  let unpaidExpensesCentavos = 0;
  let unpaidExpensesCount = 0;

  for (const tx of data.transactions) {
    if (tx.kind === 'income' && tx.paymentStatus === 'paid') {
      if (isDateInRange(tx.transactionDate, range)) {
        totalIncomeCentavos += tx.amountCentavos;
      }
    } else if (tx.kind === 'expense') {
      if (tx.paymentStatus === 'paid') {
        if (isDateInRange(tx.transactionDate, range)) {
          totalActualExpensesCentavos += tx.amountCentavos;
        }
      } else {
        // Open unpaid obligations remain visible regardless of narrow daily/weekly filter.
        unpaidExpensesCentavos += tx.amountCentavos;
        unpaidExpensesCount += 1;
      }
    }
  }

  let totalTransfersCentavos = 0;
  for (const tr of data.transfers) {
    if (isDateInRange(tr.transferDate, range)) {
      totalTransfersCentavos += tr.amountCentavos;
    }
  }

  let overdueUpcomingCentavos = 0;
  let overdueUpcomingCount = 0;
  let scheduledUpcomingCentavos = 0;
  let scheduledUpcomingCount = 0;

  for (const item of data.upcomingExpenses) {
    if (item.status === 'paid') continue;
    if (item.dueDate < today) {
      overdueUpcomingCentavos += item.amountCentavos;
      overdueUpcomingCount += 1;
    } else {
      scheduledUpcomingCentavos += item.amountCentavos;
      scheduledUpcomingCount += 1;
    }
  }

  const upcomingExpensesCentavos = overdueUpcomingCentavos + scheduledUpcomingCentavos;
  const upcomingExpensesCount = overdueUpcomingCount + scheduledUpcomingCount;

  // Projected remaining = current liquid balance minus all open unpaid & upcoming obligations.
  const projectedRemainingBalanceCentavos =
    totalAvailableBalanceCentavos - unpaidExpensesCentavos - upcomingExpensesCentavos;

  let loansBorrowedOutstandingCentavos = 0;
  let loansLentOutstandingCentavos = 0;
  for (const loan of data.loans) {
    const summary = computeLoanSummary(loan, data.loanRepayments);
    if (summary.isSettled) continue;
    if (loan.direction === 'borrowed') {
      loansBorrowedOutstandingCentavos += summary.outstandingCentavos;
    } else {
      loansLentOutstandingCentavos += summary.outstandingCentavos;
    }
  }

  let deliveriesActiveCount = 0;
  let deliveriesActiveTotalCentavos = 0;
  for (const del of data.deliveries) {
    if (del.status !== 'delivered' && del.status !== 'cancelled' && del.status !== 'returned') {
      deliveriesActiveCount += 1;
      deliveriesActiveTotalCentavos += del.amountCentavos;
    }
  }

  return {
    totalIncomeCentavos,
    totalActualExpensesCentavos,
    netCashFlowCentavos: totalIncomeCentavos - totalActualExpensesCentavos,
    totalTransfersCentavos,
    totalAvailableBalanceCentavos,
    unpaidExpensesCentavos,
    unpaidExpensesCount,
    upcomingExpensesCentavos,
    upcomingExpensesCount,
    overdueUpcomingCentavos,
    overdueUpcomingCount,
    scheduledUpcomingCentavos,
    scheduledUpcomingCount,
    projectedRemainingBalanceCentavos,
    loansBorrowedOutstandingCentavos,
    loansLentOutstandingCentavos,
    deliveriesActiveCount,
    deliveriesActiveTotalCentavos,
    accountBalances,
  };
}

export interface BudgetProgressItem {
  budget: Budget;
  categoryName: string;
  categoryColor: string;
  spentCentavos: number;
  remainingCentavos: number;
  percentUsed: number;
  status: 'ok' | 'warning' | 'exceeded';
  periodLabel: string;
}

export function resolveBudgetWindow(period: Budget['period'], anchorDate: string): Pick<DateRange, 'startDate' | 'endDate' | 'label'> {
  if (period === 'weekly') {
    const r = resolveDateRange('weekly', undefined, undefined, anchorDate);
    return { startDate: r.startDate, endDate: r.endDate, label: 'This week' };
  }
  if (period === 'yearly') {
    const y = anchorDate.slice(0, 4);
    return { startDate: `${y}-01-01`, endDate: `${y}-12-31`, label: y };
  }
  const r = resolveDateRange('monthly', undefined, undefined, anchorDate);
  return { startDate: r.startDate, endDate: r.endDate, label: r.label };
}

export function computeBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  categories: Category[],
  anchorDate: string = getTodayDateString(),
): BudgetProgressItem[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));

  return budgets.map((budget) => {
    const window = resolveBudgetWindow(budget.period, anchorDate);
    let spentCentavos = 0;
    for (const tx of transactions) {
      if (
        tx.kind === 'expense' &&
        tx.paymentStatus === 'paid' &&
        tx.categoryId === budget.categoryId &&
        isDateInRange(tx.transactionDate, window)
      ) {
        spentCentavos += tx.amountCentavos;
      }
    }
    const remainingCentavos = budget.amountCentavos - spentCentavos;
    const percentUsed =
      budget.amountCentavos > 0 ? Math.round((spentCentavos / budget.amountCentavos) * 100) : 0;
    const status: BudgetProgressItem['status'] =
      spentCentavos > budget.amountCentavos ? 'exceeded' : percentUsed >= 80 ? 'warning' : 'ok';
    const cat = catMap.get(budget.categoryId);

    return {
      budget,
      categoryName: cat?.name ?? 'Uncategorized',
      categoryColor: cat?.color ?? '#64748B',
      spentCentavos,
      remainingCentavos,
      percentUsed,
      status,
      periodLabel: window.label,
    };
  });
}

export interface CategoryBreakdownItem {
  categoryId: string | null;
  name: string;
  color: string;
  amountCentavos: number;
  percentage: number;
  count: number;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  kind: 'income' | 'expense',
  range: Pick<DateRange, 'startDate' | 'endDate'>,
): CategoryBreakdownItem[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const buckets = new Map<string, { categoryId: string | null; name: string; color: string; amountCentavos: number; count: number }>();
  let total = 0;

  for (const tx of transactions) {
    if (tx.kind !== kind || tx.paymentStatus !== 'paid') continue;
    if (!isDateInRange(tx.transactionDate, range)) continue;
    const key = tx.categoryId ?? '__uncategorized__';
    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
    const existing = buckets.get(key) ?? {
      categoryId: tx.categoryId,
      name: cat?.name ?? 'Uncategorized',
      color: cat?.color ?? '#64748B',
      amountCentavos: 0,
      count: 0,
    };
    existing.amountCentavos += tx.amountCentavos;
    existing.count += 1;
    buckets.set(key, existing);
    total += tx.amountCentavos;
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.amountCentavos - a.amountCentavos)
    .map((item) => ({
      ...item,
      percentage: total > 0 ? Math.round((item.amountCentavos / total) * 1000) / 10 : 0,
    }));
}

export interface MonthlySeriesPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. Dec
  incomeCentavos: number;
  expenseCentavos: number;
  netCentavos: number;
}

export function computeMonthlySeries(
  transactions: Transaction[],
  anchorDate: string = getTodayDateString(),
  months = 6,
): MonthlySeriesPoint[] {
  const safeAnchor = isValidIsoDate(anchorDate) ? anchorDate : getTodayDateString();
  const base = parseIsoDateUTC(safeAnchor);
  const points: MonthlySeriesPoint[] = [];
  const index = new Map<string, MonthlySeriesPoint>();

  for (let i = months - 1; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const point: MonthlySeriesPoint = {
      monthKey,
      label: months > 6 ? `${SHORT_MONTHS[m]} '${String(y).slice(2)}` : SHORT_MONTHS[m],
      incomeCentavos: 0,
      expenseCentavos: 0,
      netCentavos: 0,
    };
    points.push(point);
    index.set(monthKey, point);
  }

  for (const tx of transactions) {
    if (tx.paymentStatus !== 'paid') continue;
    const key = tx.transactionDate.slice(0, 7);
    const point = index.get(key);
    if (!point) continue;
    if (tx.kind === 'income') point.incomeCentavos += tx.amountCentavos;
    else point.expenseCentavos += tx.amountCentavos;
  }

  for (const p of points) {
    p.netCentavos = p.incomeCentavos - p.expenseCentavos;
  }

  return points;
}

export type CalcOperator = '+' | '-' | '*' | '/';

export function evaluateCalculator(prev: number, op: CalcOperator, current: number): number | 'Error' {
  if (!Number.isFinite(prev) || !Number.isFinite(current)) return 'Error';
  let result: number;
  switch (op) {
    case '+':
      result = prev + current;
      break;
    case '-':
      result = prev - current;
      break;
    case '*':
      result = prev * current;
      break;
    case '/':
      if (current === 0) return 'Error';
      result = prev / current;
      break;
  }
  if (!Number.isFinite(result)) return 'Error';
  // Eliminate trailing IEEE-754 noise like 0.1 + 0.2 = 0.30000000000000004
  return Number(result.toPrecision(12));
}

function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Neutralize spreadsheet formula injection when opened in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSafeCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(sanitizeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

export function getDeliveryActiveSummary(deliveries: Delivery[]) {
  const counts: Record<Delivery['status'], number> = {
    ordered: 0,
    to_ship: 0,
    shipped: 0,
    out_for_delivery: 0,
    delivered: 0,
    cancelled: 0,
    returned: 0,
  };
  for (const d of deliveries) {
    counts[d.status] += 1;
  }
  return counts;
}
