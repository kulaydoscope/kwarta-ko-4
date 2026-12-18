import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { triggerBlobDownload } from '../lib/api.ts';
import {
  buildSafeCsv,
  centavosToInputString,
  computeAccountBalances,
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeLoanSummary,
  computeMonthlySeries,
  formatCurrency,
  getTodayDateString,
  isDateInRange,
  resolveDateRange,
} from '../shared/finance.ts';
import type { DateRangePreset } from '../shared/types.ts';
import {
  Button,
  DateRangeBar,
  PageHeader,
  SegmentedControl,
  StatusText,
  Surface,
} from '../components/ui/Primitives.tsx';

export function ReportsPage() {
  const { data, resolvedTheme } = useAuthData();
  const today = getTodayDateString();
  const [preset, setPreset] = useState<DateRangePreset>('monthly');
  const [customStart, setCustomStart] = useState(today.slice(0, 8) + '01');
  const [customEnd, setCustomEnd] = useState(today);
  const [monthWindow, setMonthWindow] = useState<'6' | '12'>('6');
  const [breakdownKind, setBreakdownKind] = useState<'expense' | 'income'>('expense');

  const range = useMemo(
    () => resolveDateRange(preset, customStart, customEnd, today),
    [preset, customStart, customEnd, today],
  );

  const metrics = useMemo(() => {
    if (!data) return null;
    return computeDashboardMetrics(data, range, today);
  }, [data, range, today]);

  const monthlySeries = useMemo(() => {
    if (!data) return [];
    return computeMonthlySeries(data.transactions, today, Number(monthWindow)).map((p) => ({
      ...p,
      income: p.incomeCentavos / 100,
      expense: p.expenseCentavos / 100,
    }));
  }, [data, today, monthWindow]);

  const breakdown = useMemo(() => {
    if (!data) return [];
    return computeCategoryBreakdown(data.transactions, data.categories, breakdownKind, range);
  }, [data, breakdownKind, range]);

  const budgets = useMemo(() => {
    if (!data) return [];
    return computeBudgetProgress(data.budgets, data.transactions, data.categories, today);
  }, [data, today]);

  const accountSummary = useMemo(() => {
    if (!data) return [];
    const balances = computeAccountBalances(data.accounts, data.transactions, data.transfers);
    return data.accounts.map((acc) => {
      let inflow = 0;
      let outflow = 0;
      let transferIn = 0;
      let transferOut = 0;
      for (const tx of data.transactions) {
        if (tx.accountId !== acc.id || tx.paymentStatus !== 'paid') continue;
        if (!isDateInRange(tx.transactionDate, range)) continue;
        if (tx.kind === 'income') inflow += tx.amountCentavos;
        else outflow += tx.amountCentavos;
      }
      for (const tr of data.transfers) {
        if (!isDateInRange(tr.transferDate, range)) continue;
        if (tr.toAccountId === acc.id) transferIn += tr.amountCentavos;
        if (tr.fromAccountId === acc.id) transferOut += tr.amountCentavos;
      }
      return {
        account: acc,
        inflow,
        outflow,
        transferNet: transferIn - transferOut,
        currentBalance: balances.get(acc.id) ?? acc.openingBalanceCentavos,
      };
    });
  }, [data, range]);

  if (!data || !metrics) return null;

  const currency = data.user.currencyCode;
  const catMap = new Map(data.categories.map((c) => [c.id, c.name]));
  const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));

  const borrowedTotals = data.loans
    .filter((l) => l.direction === 'borrowed')
    .reduce(
      (acc, loan) => {
        const s = computeLoanSummary(loan, data.loanRepayments);
        acc.principal += loan.principalCentavos;
        acc.repaid += s.repaidCentavos;
        acc.outstanding += s.outstandingCentavos;
        return acc;
      },
      { principal: 0, repaid: 0, outstanding: 0 },
    );

  const lentTotals = data.loans
    .filter((l) => l.direction === 'lent')
    .reduce(
      (acc, loan) => {
        const s = computeLoanSummary(loan, data.loanRepayments);
        acc.principal += loan.principalCentavos;
        acc.repaid += s.repaidCentavos;
        acc.outstanding += s.outstandingCentavos;
        return acc;
      },
      { principal: 0, repaid: 0, outstanding: 0 },
    );

  const exportTransactionsCsv = () => {
    const rows = data.transactions
      .filter((tx) => isDateInRange(tx.transactionDate, range))
      .map((tx) => [
        tx.transactionDate,
        tx.kind,
        tx.title,
        tx.categoryId ? catMap.get(tx.categoryId) ?? 'Uncategorized' : 'Uncategorized',
        tx.accountId ? accMap.get(tx.accountId) ?? 'Unassigned' : 'Unassigned',
        tx.paymentStatus,
        centavosToInputString(tx.amountCentavos),
        currency,
        tx.notes,
      ]);
    const csv = buildSafeCsv(
      ['Date', 'Type', 'Title', 'Category', 'Account', 'Status', 'Amount', 'Currency', 'Notes'],
      rows,
    );
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `kwartako-transactions-${range.startDate}-to-${range.endDate}.csv`,
    );
  };

  const exportAccountsCsv = () => {
    const rows = accountSummary.map((row) => [
      row.account.name,
      row.account.institution,
      row.account.accountType,
      centavosToInputString(row.account.openingBalanceCentavos),
      centavosToInputString(row.inflow),
      centavosToInputString(row.outflow),
      centavosToInputString(row.transferNet),
      centavosToInputString(row.currentBalance),
      currency,
      row.account.isArchived ? 'Archived' : 'Active',
    ]);
    const csv = buildSafeCsv(
      ['Account', 'Institution', 'Type', 'Opening', 'Period Income', 'Period Expenses', 'Period Net Transfers', 'Current Balance', 'Currency', 'Status'],
      rows,
    );
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `kwartako-accounts-${today}.csv`,
    );
  };

  const exportMonthlyCsv = () => {
    const rows = monthlySeries.map((p) => [
      p.monthKey,
      centavosToInputString(p.incomeCentavos),
      centavosToInputString(p.expenseCentavos),
      centavosToInputString(p.netCentavos),
      currency,
    ]);
    const csv = buildSafeCsv(['Month', 'Paid Income', 'Paid Expenses', 'Net Cash Flow', 'Currency'], rows);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `kwartako-monthly-${monthWindow}m-${today}.csv`,
    );
  };

  const breakdownTotal = breakdown.reduce((s, i) => s + i.amountCentavos, 0);
  const chartPalette =
    resolvedTheme === 'blue-dark'
      ? {
          grid: '#182947',
          axis: '#8EA2C4',
          income: '#5CA4FF',
          expense: '#3B5580',
          tooltipBg: '#0F1C33',
          tooltipBorder: '#1E3256',
          tooltipInk: '#EEF3FC',
          cursor: 'rgba(92,164,255,0.08)',
        }
      : resolvedTheme === 'dark'
        ? {
            grid: '#1F232A',
            axis: '#969CA8',
            income: '#34C77B',
            expense: '#5B6372',
            tooltipBg: '#16181C',
            tooltipBorder: '#252931',
            tooltipInk: '#F3F4F6',
            cursor: 'rgba(255,255,255,0.04)',
          }
        : {
            grid: '#ECEEF2',
            axis: '#5B606E',
            income: '#16794A',
            expense: '#9AA1B0',
            tooltipBg: '#FFFFFF',
            tooltipBorder: '#E3E5EB',
            tooltipInk: '#111318',
            cursor: 'rgba(0,102,204,0.05)',
          };

  return (
    <div className="space-y-6 animate-kk-enter">
      <PageHeader
        title="Reports"
        subtitle="Every figure is computed directly from your saved ledger and reconciles with the dashboard."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={exportTransactionsCsv}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Transactions CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={exportAccountsCsv}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Accounts CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={exportMonthlyCsv}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Monthly CSV
            </Button>
          </>
        }
      />

      <DateRangeBar
        preset={preset}
        onPresetChange={setPreset}
        customStart={customStart}
        customEnd={customEnd}
        onCustomChange={(s, e) => {
          setCustomStart(s);
          setCustomEnd(e);
        }}
        range={range}
      />

      {/* Reconciling summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Surface padding="md">
          <p className="text-xs text-kk-muted">Paid income ({range.label})</p>
          <p className="mt-1.5 font-display text-2xl font-medium tracking-[-0.025em] tabular-nums text-kk-positive">
            {formatCurrency(metrics.totalIncomeCentavos, currency)}
          </p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-kk-muted">Actual expenses ({range.label})</p>
          <p className="mt-1.5 font-display text-2xl font-medium tracking-[-0.025em] tabular-nums text-kk-ink">
            {formatCurrency(metrics.totalActualExpensesCentavos, currency)}
          </p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-kk-muted">Net cash flow</p>
          <p
            className={`mt-1.5 font-display text-2xl font-medium tracking-[-0.025em] tabular-nums ${
              metrics.netCashFlowCentavos < 0 ? 'text-kk-danger' : 'text-kk-positive'
            }`}
          >
            {formatCurrency(metrics.netCashFlowCentavos, currency, { showSign: true })}
          </p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-kk-muted">Transfers (separate)</p>
          <p className="mt-1.5 font-display text-2xl font-medium tracking-[-0.025em] tabular-nums text-kk-ink">
            {formatCurrency(metrics.totalTransfersCentavos, currency)}
          </p>
        </Surface>
      </div>

      {/* Monthly comparison chart */}
      <Surface padding="md" className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-kk-ink">Monthly comparison</h2>
            <p className="text-xs text-kk-muted">Paid income vs paid expenses across recent months</p>
          </div>
          <SegmentedControl<'6' | '12'>
            ariaLabel="Month window"
            value={monthWindow}
            onChange={setMonthWindow}
            options={[
              { value: '6', label: '6 months' },
              { value: '12', label: '12 months' },
            ]}
          />
        </div>

        <div className="h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartPalette.grid} />
              <XAxis dataKey="label" tick={{ fill: chartPalette.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis
                tick={{ fill: chartPalette.axis, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => formatCurrency(Math.round(v * 100), currency, { compact: true })}
              />
              <Tooltip
                cursor={{ fill: chartPalette.cursor }}
                contentStyle={{
                  backgroundColor: chartPalette.tooltipBg,
                  borderColor: chartPalette.tooltipBorder,
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: chartPalette.tooltipInk,
                }}
                formatter={(value: unknown, name: unknown) => [
                  formatCurrency(Math.round(Number(value || 0) * 100), currency),
                  name === 'income' ? 'Paid income' : 'Paid expenses',
                ]}
              />
              <Bar dataKey="income" fill={chartPalette.income} radius={[5, 5, 0, 0]} maxBarSize={24} />
              <Bar dataKey="expense" fill={chartPalette.expense} radius={[5, 5, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Surface>

      {/* Category breakdown */}
      <Surface padding="md" className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-kk-ink">Category breakdown</h2>
            <p className="text-xs text-kk-muted">
              {range.label} · total {formatCurrency(breakdownTotal, currency)}
            </p>
          </div>
          <SegmentedControl<'expense' | 'income'>
            ariaLabel="Breakdown type"
            value={breakdownKind}
            onChange={setBreakdownKind}
            options={[
              { value: 'expense', label: 'Expenses' },
              { value: 'income', label: 'Income' },
            ]}
          />
        </div>

        {breakdown.length === 0 ? (
          <p className="py-10 text-center text-sm text-kk-muted">
            No paid {breakdownKind === 'expense' ? 'expenses' : 'income'} recorded in {range.label}.
          </p>
        ) : (
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            <div className="h-60 w-full min-w-0 lg:col-span-5">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={breakdown}
                    dataKey="amountCentavos"
                    nameKey="name"
                    innerRadius={58}
                    outerRadius={92}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {breakdown.map((entry) => (
                      <Cell key={entry.categoryId ?? 'uncat'} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chartPalette.tooltipBg,
                      borderColor: chartPalette.tooltipBorder,
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: chartPalette.tooltipInk,
                    }}
                    formatter={(value: unknown) => formatCurrency(Number(value || 0), currency)}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-x-auto lg:col-span-7">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-kk-divider text-xs font-medium text-kk-muted">
                  <tr>
                    <th className="py-2 pr-4">Category</th>
                    <th className="px-3 py-2 text-right">Entries</th>
                    <th className="px-3 py-2 text-right">Share</th>
                    <th className="py-2 pl-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-kk-divider">
                  {breakdown.map((item) => (
                    <tr key={item.categoryId ?? 'uncat'}>
                      <td className="py-2.5 pr-4 font-medium text-kk-ink">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
                          {item.name}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums text-kk-muted">
                        {item.count}
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums text-kk-muted">
                        {item.percentage}%
                      </td>
                      <td className="py-2.5 pl-3 text-right font-semibold tabular-nums text-kk-ink">
                        {formatCurrency(item.amountCentavos, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Surface>

      {/* Account Summary */}
      <Surface padding="none" className="overflow-hidden">
        <div className="border-b border-kk-divider px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-kk-ink">Account summary</h2>
          <p className="text-xs text-kk-muted">
            Period flows for {range.label} alongside current cumulative balance
          </p>
        </div>
        {accountSummary.length === 0 ? (
          <p className="px-6 py-8 text-sm text-kk-muted">No accounts created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-kk-divider bg-kk-bg text-xs font-medium text-kk-muted">
                <tr>
                  <th className="px-5 py-3">Account</th>
                  <th className="px-4 py-3 text-right">Opening</th>
                  <th className="px-4 py-3 text-right">Inflows</th>
                  <th className="px-4 py-3 text-right">Outflows</th>
                  <th className="px-4 py-3 text-right">Transfers net</th>
                  <th className="px-5 py-3 text-right">Current balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kk-divider">
                {accountSummary.map((row) => (
                  <tr key={row.account.id}>
                    <td className="px-5 py-3 font-medium text-kk-ink">
                      {row.account.name}
                      {row.account.isArchived && (
                        <span className="ml-1.5 text-xs font-normal text-kk-muted">(archived)</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-kk-muted">
                      {formatCurrency(row.account.openingBalanceCentavos, currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-kk-positive">
                      {formatCurrency(row.inflow, currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-kk-ink">
                      {formatCurrency(row.outflow, currency)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-kk-muted">
                      {formatCurrency(row.transferNet, currency, { showSign: true })}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-kk-ink">
                      {formatCurrency(row.currentBalance, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Budget & Loan summaries */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Surface padding="md">
          <h2 className="text-base font-semibold text-kk-ink">Budget performance</h2>
          <p className="mb-4 text-xs text-kk-muted">Current period paid expenses against each limit</p>
          {budgets.length === 0 ? (
            <p className="text-sm text-kk-muted">No budgets set.</p>
          ) : (
            <ul className="divide-y divide-kk-divider text-sm">
              {budgets.map((b) => (
                <li key={b.budget.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-kk-ink">{b.categoryName}</p>
                    <p className="text-xs capitalize text-kk-muted">
                      {b.budget.period} ·{' '}
                      <StatusText tone={b.status === 'exceeded' ? 'danger' : b.status === 'warning' ? 'warning' : 'positive'}>
                        {b.percentUsed}% used
                      </StatusText>
                    </p>
                  </div>
                  <p className="shrink-0 tabular-nums text-xs text-kk-ink-2 ">
                    {formatCurrency(b.spentCentavos, currency)} / {formatCurrency(b.budget.amountCentavos, currency)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Surface>

        <Surface padding="md">
          <h2 className="text-base font-semibold text-kk-ink">Loan summary</h2>
          <p className="mb-4 text-xs text-kk-muted">Tracked separately from ordinary income and expenses</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-kk-bg p-4">
              <p className="text-xs font-medium text-kk-muted">Borrowed (you owe)</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-kk-ink">
                {formatCurrency(borrowedTotals.outstanding, currency)}
              </p>
              <p className="mt-1 text-xs tabular-nums text-kk-muted">
                Repaid {formatCurrency(borrowedTotals.repaid, currency)} of {formatCurrency(borrowedTotals.principal, currency)}
              </p>
            </div>
            <div className="rounded-xl bg-kk-bg p-4">
              <p className="text-xs font-medium text-kk-muted">Lent (owed to you)</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-kk-positive">
                {formatCurrency(lentTotals.outstanding, currency)}
              </p>
              <p className="mt-1 text-xs tabular-nums text-kk-muted">
                Repaid {formatCurrency(lentTotals.repaid, currency)} of {formatCurrency(lentTotals.principal, currency)}
              </p>
            </div>
          </div>
        </Surface>
      </div>
    </div>
  );
}
