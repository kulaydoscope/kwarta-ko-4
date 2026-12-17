import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeCsv,
  centavosToInputString,
  computeAccountBalances,
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeLoanSummary,
  computeMonthlySeries,
  evaluateCalculator,
  formatCurrency,
  getUpcomingDerivedStatus,
  parseAmountToCentavos,
  resolveDateRange,
} from './finance.ts';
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
} from './types.ts';

const ts = '2026-12-16T00:00:00.000Z';

function makeAccount(id: string, name: string, openingBalanceCentavos: number): Account {
  return {
    id,
    name,
    accountType: 'bank',
    institution: name,
    openingBalanceCentavos,
    color: '#0F6A4B',
    notes: '',
    isArchived: false,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
  };
}

function makeTx(partial: Partial<Transaction> & Pick<Transaction, 'id' | 'kind' | 'amountCentavos' | 'title' | 'transactionDate'>): Transaction {
  return {
    categoryId: null,
    accountId: null,
    paymentStatus: 'paid',
    notes: '',
    attachmentId: null,
    attachment: null,
    upcomingExpenseId: null,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
    ...partial,
  };
}

test('parseAmountToCentavos parses exact decimal strings without float drift', () => {
  assert.equal(parseAmountToCentavos('19.99'), 1999);
  assert.equal(parseAmountToCentavos('1,234.50'), 123450);
  assert.equal(parseAmountToCentavos('₱25,000'), 2500000);
  assert.equal(parseAmountToCentavos('0.1'), 10);
  assert.equal(parseAmountToCentavos('0.05'), 5);
  assert.equal(parseAmountToCentavos('0', { allowZero: true }), 0);
  assert.equal(parseAmountToCentavos('0'), null);
  assert.equal(parseAmountToCentavos('-50'), null);
  assert.equal(parseAmountToCentavos('-50.25', { allowNegative: true }), -5025);
  assert.equal(parseAmountToCentavos('12.345'), null);
  assert.equal(parseAmountToCentavos('abc'), null);
  assert.equal(centavosToInputString(123450), '1234.50');
  assert.equal(centavosToInputString(-505), '-5.05');
});

test('formatCurrency formats PHP and sign options cleanly', () => {
  assert.equal(formatCurrency(2500050, 'PHP'), '₱25,000.50');
  assert.equal(formatCurrency(-120000, 'PHP'), '-₱1,200.00');
  assert.equal(formatCurrency(50000, 'PHP', { showSign: true }), '+₱500.00');
});

test('resolveDateRange handles daily, weekly, monthly, and custom ranges', () => {
  // 2026-12-16 is a Wednesday
  const daily = resolveDateRange('daily', undefined, undefined, '2026-12-16');
  assert.equal(daily.startDate, '2026-12-16');
  assert.equal(daily.endDate, '2026-12-16');

  const weekly = resolveDateRange('weekly', undefined, undefined, '2026-12-16');
  assert.equal(weekly.startDate, '2026-12-14'); // Monday
  assert.equal(weekly.endDate, '2026-12-20'); // Sunday

  const monthly = resolveDateRange('monthly', undefined, undefined, '2026-12-16');
  assert.equal(monthly.startDate, '2026-12-01');
  assert.equal(monthly.endDate, '2026-12-31');

  // Swapped custom bounds are normalized
  const custom = resolveDateRange('custom', '2026-12-20', '2026-12-10', '2026-12-16');
  assert.equal(custom.startDate, '2026-12-10');
  assert.equal(custom.endDate, '2026-12-20');
});

test('full ledger reconciliation excludes transfers, unpaid, upcoming, loans, and deliveries from actual income/expense', () => {
  const bpi = makeAccount('a1', 'BPI', 1000000); // 10,000
  const gcash = makeAccount('a2', 'GCash', 200000); // 2,000

  const transactions: Transaction[] = [
    makeTx({ id: 't1', kind: 'income', amountCentavos: 2500000, title: 'Salary', accountId: 'a1', categoryId: 'c-inc', transactionDate: '2026-12-05' }),
    makeTx({ id: 't2', kind: 'expense', amountCentavos: 350000, title: 'Groceries', accountId: 'a1', categoryId: 'c-food', transactionDate: '2026-12-10', paymentStatus: 'paid' }),
    makeTx({ id: 't3', kind: 'expense', amountCentavos: 150000, title: 'Pending dental bill', accountId: 'a1', categoryId: 'c-health', transactionDate: '2026-12-12', paymentStatus: 'unpaid' }),
    // Outside December
    makeTx({ id: 't4', kind: 'income', amountCentavos: 100000, title: 'Nov bonus', accountId: 'a2', categoryId: 'c-inc', transactionDate: '2026-11-28' }),
  ];

  const transfers: Transfer[] = [
    { id: 'tr1', fromAccountId: 'a1', toAccountId: 'a2', amountCentavos: 500000, transferDate: '2026-12-11', notes: '', version: 1, createdAt: ts, updatedAt: ts },
  ];

  const upcomingExpenses: UpcomingExpense[] = [
    { id: 'u1', description: 'Internet', amountCentavos: 120000, categoryId: 'c-bill', accountId: 'a2', dueDate: '2026-12-22', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'u2', description: 'Water overdue', amountCentavos: 30000, categoryId: 'c-bill', accountId: 'a2', dueDate: '2026-12-14', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'u3', description: 'Already paid rent', amountCentavos: 800000, categoryId: 'c-rent', accountId: 'a1', dueDate: '2026-12-01', status: 'paid', paidTransactionId: 'tx-old', paidAt: ts, notes: '', version: 1, createdAt: ts, updatedAt: ts },
  ];

  const loans: Loan[] = [
    { id: 'l1', direction: 'borrowed', counterparty: 'Alex', principalCentavos: 400000, startDate: '2026-12-01', dueDate: '2027-01-15', status: 'active', notes: '', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'l2', direction: 'lent', counterparty: 'Bea', principalCentavos: 250000, startDate: '2026-12-02', dueDate: null, status: 'active', notes: '', version: 1, createdAt: ts, updatedAt: ts },
  ];

  const loanRepayments: LoanRepayment[] = [
    { id: 'lr1', loanId: 'l1', amountCentavos: 100000, repaymentDate: '2026-12-10', status: 'completed', accountId: null, notes: '', createdAt: ts },
    { id: 'lr2', loanId: 'l1', amountCentavos: 50000, repaymentDate: '2026-12-25', status: 'scheduled', accountId: null, notes: '', createdAt: ts },
  ];

  const deliveries: Delivery[] = [
    { id: 'd1', platform: 'Shopee', productName: 'Desk Lamp', orderRef: 'SHP-1', orderDate: '2026-12-13', expectedArrivalDate: '2026-12-18', actualArrivalDate: null, amountCentavos: 89900, status: 'shipped', notes: '', attachmentId: null, attachment: null, version: 1, createdAt: ts, updatedAt: ts },
    { id: 'd2', platform: 'TikTok Shop', productName: 'Notebook', orderRef: 'TT-2', orderDate: '2026-12-01', expectedArrivalDate: '2026-12-05', actualArrivalDate: '2026-12-05', amountCentavos: 25000, status: 'delivered', notes: '', attachmentId: null, attachment: null, version: 1, createdAt: ts, updatedAt: ts },
  ];

  const range = resolveDateRange('monthly', undefined, undefined, '2026-12-16');
  const m = computeDashboardMetrics(
    { accounts: [bpi, gcash], transactions, transfers, upcomingExpenses, loans, loanRepayments, deliveries },
    range,
    '2026-12-16',
  );

  // Account balances include Nov income too, ignore unpaid t3
  assert.equal(m.accountBalances.get('a1'), 1000000 + 2500000 - 350000 - 500000); // 26,500
  assert.equal(m.accountBalances.get('a2'), 200000 + 100000 + 500000); // 8,000
  assert.equal(m.totalAvailableBalanceCentavos, 3450000); // 34,500

  // December metrics
  assert.equal(m.totalIncomeCentavos, 2500000);
  assert.equal(m.totalActualExpensesCentavos, 350000);
  assert.equal(m.netCashFlowCentavos, 2150000);
  assert.equal(m.totalTransfersCentavos, 500000);

  // Obligations
  assert.equal(m.unpaidExpensesCentavos, 150000);
  assert.equal(m.overdueUpcomingCentavos, 30000);
  assert.equal(m.scheduledUpcomingCentavos, 120000);
  assert.equal(m.upcomingExpensesCentavos, 150000);
  assert.equal(m.projectedRemainingBalanceCentavos, 3450000 - 150000 - 150000); // 31,500

  // Loans (scheduled repayment NOT yet subtracted)
  assert.equal(m.loansBorrowedOutstandingCentavos, 300000);
  assert.equal(m.loansLentOutstandingCentavos, 250000);

  // Deliveries
  assert.equal(m.deliveriesActiveCount, 1);
  assert.equal(m.deliveriesActiveTotalCentavos, 89900);

  // Marking u1 (1,200) as paid keeps projectedRemainingBalance invariant!
  const afterPayTx = [
    ...transactions,
    makeTx({ id: 't5', kind: 'expense', amountCentavos: 120000, title: 'Internet', accountId: 'a2', categoryId: 'c-bill', transactionDate: '2026-12-16', paymentStatus: 'paid', upcomingExpenseId: 'u1' }),
  ];
  const afterPayUpcoming = upcomingExpenses.map((u) => (u.id === 'u1' ? { ...u, status: 'paid' as const, paidTransactionId: 't5' } : u));
  const m2 = computeDashboardMetrics(
    { accounts: [bpi, gcash], transactions: afterPayTx, transfers, upcomingExpenses: afterPayUpcoming, loans, loanRepayments, deliveries },
    range,
    '2026-12-16',
  );
  assert.equal(m2.accountBalances.get('a2'), 800000 - 120000);
  assert.equal(m2.totalActualExpensesCentavos, 350000 + 120000);
  assert.equal(m2.upcomingExpensesCentavos, 30000);
  assert.equal(m2.projectedRemainingBalanceCentavos, m.projectedRemainingBalanceCentavos);
});

test('upcoming derived status, budgets, loan summaries, breakdown, and monthly series', () => {
  assert.equal(getUpcomingDerivedStatus({ id: '1', description: '', amountCentavos: 1, categoryId: null, accountId: null, dueDate: '2026-12-10', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: ts, updatedAt: ts }, '2026-12-16'), 'overdue');
  assert.equal(getUpcomingDerivedStatus({ id: '2', description: '', amountCentavos: 1, categoryId: null, accountId: null, dueDate: '2026-12-16', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: ts, updatedAt: ts }, '2026-12-16'), 'due_today');
  assert.equal(getUpcomingDerivedStatus({ id: '3', description: '', amountCentavos: 1, categoryId: null, accountId: null, dueDate: '2026-12-20', status: 'upcoming', paidTransactionId: null, paidAt: null, notes: '', version: 1, createdAt: ts, updatedAt: ts }, '2026-12-16'), 'scheduled');
  assert.equal(getUpcomingDerivedStatus({ id: '4', description: '', amountCentavos: 1, categoryId: null, accountId: null, dueDate: '2026-12-10', status: 'paid', paidTransactionId: 'x', paidAt: ts, notes: '', version: 1, createdAt: ts, updatedAt: ts }, '2026-12-16'), 'paid');

  const categories: Category[] = [
    { id: 'c1', name: 'Food', kind: 'expense', color: '#B45309', icon: 'utensils', isDefault: true, isArchived: false, version: 1, createdAt: ts, updatedAt: ts },
    { id: 'c2', name: 'Bills', kind: 'expense', color: '#0F766E', icon: 'zap', isDefault: true, isArchived: false, version: 1, createdAt: ts, updatedAt: ts },
  ];
  const txs: Transaction[] = [
    makeTx({ id: '1', kind: 'expense', amountCentavos: 85000, title: 'Lunch', categoryId: 'c1', transactionDate: '2026-12-03', paymentStatus: 'paid' }),
    makeTx({ id: '2', kind: 'expense', amountCentavos: 50000, title: 'Unpaid tab', categoryId: 'c1', transactionDate: '2026-12-04', paymentStatus: 'unpaid' }),
    makeTx({ id: '3', kind: 'expense', amountCentavos: 120000, title: 'Electric', categoryId: 'c2', transactionDate: '2026-12-05', paymentStatus: 'paid' }),
  ];
  const budgets: Budget[] = [
    { id: 'b1', categoryId: 'c1', amountCentavos: 100000, period: 'monthly', notes: '', version: 1, createdAt: ts, updatedAt: ts },
    { id: 'b2', categoryId: 'c2', amountCentavos: 100000, period: 'monthly', notes: '', version: 1, createdAt: ts, updatedAt: ts },
  ];
  const progress = computeBudgetProgress(budgets, txs, categories, '2026-12-16');
  assert.equal(progress[0].spentCentavos, 85000);
  assert.equal(progress[0].status, 'warning');
  assert.equal(progress[1].spentCentavos, 120000);
  assert.equal(progress[1].remainingCentavos, -20000);
  assert.equal(progress[1].status, 'exceeded');

  const loan: Loan = { id: 'l1', direction: 'borrowed', counterparty: 'Bank', principalCentavos: 100000, startDate: '2026-01-01', dueDate: null, status: 'active', notes: '', version: 1, createdAt: ts, updatedAt: ts };
  const ls = computeLoanSummary(loan, [
    { id: 'r1', loanId: 'l1', amountCentavos: 120000, repaymentDate: '2026-02-01', status: 'completed', accountId: null, notes: '', createdAt: ts },
  ]);
  assert.equal(ls.outstandingCentavos, 0);
  assert.equal(ls.percentRepaid, 100);
  assert.equal(ls.isSettled, true);

  const range = resolveDateRange('monthly', undefined, undefined, '2026-12-16');
  const breakdown = computeCategoryBreakdown(txs, categories, 'expense', range);
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].name, 'Bills');

  const series = computeMonthlySeries(txs, '2026-12-16', 3);
  assert.equal(series.length, 3);
  assert.equal(series[2].monthKey, '2026-12');
  assert.equal(series[2].expenseCentavos, 205000);
});

test('account balances handle deleting and editing accurately', () => {
  const acc = makeAccount('a1', 'BPI', 50000);
  const b1 = computeAccountBalances([acc], [makeTx({ id: '1', kind: 'expense', amountCentavos: 10000, title: 'Coffee', accountId: 'a1', transactionDate: '2026-12-16' })], []);
  assert.equal(b1.get('a1'), 40000);
  const b2 = computeAccountBalances([acc], [], []);
  assert.equal(b2.get('a1'), 50000);
});

test('calculator and safe CSV export', () => {
  assert.equal(evaluateCalculator(0.1, '+', 0.2), 0.3);
  assert.equal(evaluateCalculator(1250, '+', 350.5), 1600.5);
  assert.equal(evaluateCalculator(10, '/', 0), 'Error');
  assert.equal(evaluateCalculator(12, '*', 4), 48);

  const csv = buildSafeCsv(['Title', 'Notes'], [['=SUM(A1:A2)', 'Hello, "world"'], ['+cmd', 'normal']]);
  assert.equal(csv, 'Title,Notes\r\n\'=SUM(A1:A2),"Hello, ""world"""\r\n\'+cmd,normal');
});
