import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Package,
  Plus,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuthData } from '../context/AuthDataContext.tsx';
import {
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDashboardMetrics,
  computeMonthlySeries,
  formatCurrency,
  formatDisplayDate,
  getTodayDateString,
  getUpcomingDerivedStatus,
  resolveDateRange,
} from '../shared/finance.ts';
import type {
  AppRoute,
  AttachmentMeta,
  DateRangePreset,
  Transaction,
  TransactionKind,
} from '../shared/types.ts';
import { AttachmentTriggerButton } from '../components/ui/AttachmentField.tsx';
import { CategoryIcon, InstitutionMonogram } from '../components/ui/Icons.tsx';
import {
  Button,
  DateRangeBar,
  EmptyState,
  PageHeader,
  StatusText,
  Surface,
} from '../components/ui/Primitives.tsx';

interface DashboardPageProps {
  onNavigate: (route: AppRoute) => void;
  onAddTransaction: (kind: TransactionKind) => void;
  onEditTransaction: (tx: Transaction) => void;
  onPreviewAttachment: (meta: AttachmentMeta) => void;
}

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardPage({
  onNavigate,
  onAddTransaction,
  onEditTransaction,
  onPreviewAttachment,
}: DashboardPageProps) {
  const { data, resolvedTheme } = useAuthData();
  const today = getTodayDateString();
  const [preset, setPreset] = useState<DateRangePreset>('monthly');
  const [customStart, setCustomStart] = useState(today.slice(0, 8) + '01');
  const [customEnd, setCustomEnd] = useState(today);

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
    return computeMonthlySeries(data.transactions, today, 6).map((p) => ({
      ...p,
      income: p.incomeCentavos / 100,
      expense: p.expenseCentavos / 100,
    }));
  }, [data, today]);

  const expenseBreakdown = useMemo(() => {
    if (!data) return [];
    return computeCategoryBreakdown(data.transactions, data.categories, 'expense', range).slice(0, 6);
  }, [data, range]);

  const budgets = useMemo(() => {
    if (!data) return [];
    return computeBudgetProgress(data.budgets, data.transactions, data.categories, today).slice(0, 4);
  }, [data, today]);

  const recentTransactions = useMemo(() => {
    if (!data) return [];
    return data.transactions.slice(0, 7);
  }, [data]);

  const upcomingDue = useMemo(() => {
    if (!data) return [];
    return data.upcomingExpenses
      .filter((u) => u.status !== 'paid')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 5);
  }, [data]);

  if (!data || !metrics) return null;

  const currency = data.user.currencyCode;
  const dateFmt = data.user.dateFormat;
  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const activeAccounts = data.accounts.filter((a) => !a.isArchived);

  const firstName = data.user.displayName.trim().split(/\s+/)[0] || 'there';
  const hasAnyChartData = monthlySeries.some((p) => p.incomeCentavos > 0 || p.expenseCentavos > 0);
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
        title={`${getTimeOfDayGreeting()}, ${firstName}.`}
        subtitle={`${formatDisplayDate(today, dateFmt)} · Your financial overview · ${range.label}`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => onAddTransaction('income')}>
              <ArrowDownLeft className="h-4 w-4 text-kk-positive" aria-hidden="true" />
              Add income
            </Button>
            <Button size="sm" onClick={() => onAddTransaction('expense')}>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              Add expense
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

      {/* Primary KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Surface padding="md" className="kk-card-glow">
          <p className="text-xs font-medium text-kk-muted">Available balance</p>
          <p className="mt-2 font-display text-[28px] font-medium tracking-[-0.03em] tabular-nums text-kk-ink sm:text-[30px]">
            {formatCurrency(metrics.totalAvailableBalanceCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-kk-muted tabular-nums">
            Across {activeAccounts.length} active {activeAccounts.length === 1 ? 'account' : 'accounts'}
          </p>
        </Surface>

        <Surface padding="md">
          <p className="text-xs font-medium text-kk-muted">Projected remaining</p>
          <p
            className={`mt-2 font-display text-2xl font-medium tracking-[-0.03em] tabular-nums sm:text-[26px] ${
              metrics.projectedRemainingBalanceCentavos < 0 ? 'text-kk-danger' : 'text-kk-ink'
            }`}
          >
            {formatCurrency(metrics.projectedRemainingBalanceCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-kk-muted">
            After unpaid &amp; upcoming bills
          </p>
        </Surface>

        <Surface padding="md">
          <p className="text-xs font-medium text-kk-muted">Total income</p>
          <p className="mt-2 font-display text-2xl font-medium tracking-[-0.03em] tabular-nums text-kk-positive sm:text-[26px]">
            {formatCurrency(metrics.totalIncomeCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-kk-muted tabular-nums">
            {range.label} · excludes transfers
          </p>
        </Surface>

        <Surface padding="md">
          <p className="text-xs font-medium text-kk-muted">Actual expenses</p>
          <p className="mt-2 font-display text-2xl font-medium tracking-[-0.03em] tabular-nums text-kk-ink sm:text-[26px]">
            {formatCurrency(metrics.totalActualExpensesCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-kk-muted tabular-nums">
            Paid only · {range.label}
          </p>
        </Surface>
      </div>

      {/* Secondary reconciliation strip */}
      <Surface padding="none" className="overflow-hidden">
        <div className="grid grid-cols-2 divide-y divide-kk-divider lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <button
            type="button"
            onClick={() => onNavigate('/transfers')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-kk-surface-hover"
          >
            <span className="text-xs text-kk-muted">Transfers moved</span>
            <span className="mt-1 text-base font-semibold tabular-nums text-kk-ink">
              {formatCurrency(metrics.totalTransfersCentavos, currency)}
            </span>
            <span className="mt-0.5 text-[11px] text-kk-muted">Tracked separately</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/expenses')}
            className="flex flex-col items-start border-l border-kk-divider px-5 py-4 text-left transition-colors hover:bg-kk-surface-hover lg:border-l-0"
          >
            <span className="text-xs text-kk-muted">Unpaid expenses</span>
            <span className="mt-1 text-base font-medium tabular-nums text-kk-ink">
              {formatCurrency(metrics.unpaidExpensesCentavos, currency)}
            </span>
            <StatusText tone={metrics.unpaidExpensesCount > 0 ? 'warning' : 'neutral'} className="mt-0.5">
              {metrics.unpaidExpensesCount} open {metrics.unpaidExpensesCount === 1 ? 'item' : 'items'}
            </StatusText>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/upcoming')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-kk-surface-hover"
          >
            <span className="text-xs text-kk-muted">Upcoming bills</span>
            <span className="mt-1 text-base font-medium tabular-nums text-kk-ink">
              {formatCurrency(metrics.upcomingExpensesCentavos, currency)}
            </span>
            <StatusText tone={metrics.overdueUpcomingCount > 0 ? 'danger' : 'neutral'} className="mt-0.5">
              {metrics.overdueUpcomingCount > 0
                ? `${metrics.overdueUpcomingCount} overdue`
                : `${metrics.upcomingExpensesCount} scheduled`}
            </StatusText>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/deliveries')}
            className="flex flex-col items-start border-l border-kk-divider px-5 py-4 text-left transition-colors hover:bg-kk-surface-hover lg:border-l-0"
          >
            <span className="text-xs text-kk-muted">Active deliveries</span>
            <span className="mt-1 text-base font-semibold tabular-nums text-kk-ink">
              {metrics.deliveriesActiveCount} {metrics.deliveriesActiveCount === 1 ? 'parcel' : 'parcels'}
            </span>
            <span className="mt-0.5 text-[11px] tabular-nums text-kk-muted">
              {formatCurrency(metrics.deliveriesActiveTotalCentavos, currency)} tracked value
            </span>
          </button>
        </div>
      </Surface>

      {/* First-time setup callout if user has zero accounts */}
      {data.accounts.length === 0 && (
        <Surface padding="md" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-kk-ink">
              Start by adding your first account
            </h2>
            <p className="mt-1 text-sm text-kk-muted">
              Add BPI, GCash, GoTyme Bank, BDO, MariBank, or a custom cash/savings wallet. All balances compute automatically from your saved entries.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button onClick={() => onNavigate('/accounts')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add account
            </Button>
          </div>
        </Surface>
      )}

      {/* Charts & Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Surface padding="md" className="min-w-0 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-kk-ink">
                Cash flow (6 months)
              </h2>
              <p className="text-xs text-kk-muted">
                Paid income compared with paid expenses
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-kk-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: chartPalette.income }} aria-hidden="true" />
                Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: chartPalette.expense }} aria-hidden="true" />
                Expenses
              </span>
            </div>
          </div>

          {hasAnyChartData ? (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartPalette.grid} />
                  <XAxis dataKey="label" tick={{ fill: chartPalette.axis, fontSize: 12 }} axisLine={false} tickLine={false} />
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
                      name === 'income' ? 'Income' : 'Expenses',
                    ]}
                  />
                  <Bar dataKey="income" fill={chartPalette.income} radius={[5, 5, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="expense" fill={chartPalette.expense} radius={[5, 5, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl bg-kk-bg px-4 text-center">
              <p className="max-w-xs text-sm text-kk-muted">
                Monthly bars appear automatically once you record paid income or expenses.
              </p>
            </div>
          )}
        </Surface>

        <Surface padding="md" className="min-w-0 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-kk-ink">
                Spending by category
              </h2>
              <p className="text-xs text-kk-muted">{range.label} · paid expenses</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/reports')}>
              Reports
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>

          {expenseBreakdown.length > 0 ? (
            <ul className="space-y-3.5">
              {expenseBreakdown.map((item) => (
                <li key={item.categoryId ?? 'uncat'} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-kk-ink">{item.name}</span>
                    <span className="shrink-0 tabular-nums text-kk-ink-2 ">
                      {formatCurrency(item.amountCentavos, currency)}{' '}
                      <span className="text-xs text-kk-muted">· {item.percentage}%</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-kk-track">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.min(100, Math.max(2, item.percentage))}%`, backgroundColor: item.color }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex h-56 items-center justify-center rounded-xl bg-kk-bg px-4 text-center">
              <p className="max-w-xs text-sm text-kk-muted">
                No paid expenses recorded in {range.label}.
              </p>
            </div>
          )}
        </Surface>
      </div>

      {/* Accounts Strip + Quick Actions */}
      <Surface padding="md">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-kk-ink">Accounts</h2>
            <p className="text-xs text-kk-muted">
              Derived live from opening balances, paid entries, and transfers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/transfers')}>
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              Transfer
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/accounts')}>
              Manage
            </Button>
          </div>
        </div>

        {activeAccounts.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {activeAccounts.slice(0, 8).map((acc) => {
              const bal = metrics.accountBalances.get(acc.id) ?? acc.openingBalanceCentavos;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onNavigate('/accounts')}
                  className="flex items-center gap-3 rounded-xl bg-kk-bg px-3.5 py-3 text-left transition-colors hover:bg-kk-surface-2"
                >
                  <InstitutionMonogram institution={acc.institution} name={acc.name} color={acc.color} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-kk-muted">{acc.name}</p>
                    <p className="truncate text-sm font-semibold tabular-nums text-kk-ink">
                      {formatCurrency(bal, currency)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-kk-muted">No accounts added yet.</p>
        )}
      </Surface>

      {/* Recent Transactions + Upcoming & Budgets */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Surface padding="none" className="min-w-0 lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-kk-divider px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-kk-ink">Recent transactions</h2>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/transactions')}>
              View all
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>

          {recentTransactions.length > 0 ? (
            <ul className="divide-y divide-kk-divider">
              {recentTransactions.map((tx) => {
                const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                const acc = tx.accountId ? accMap.get(tx.accountId) : undefined;
                const isIncome = tx.kind === 'income';
                return (
                  <li key={tx.id} className="flex items-center justify-between gap-2 px-5 py-3.5 transition-colors hover:bg-kk-surface-hover sm:px-6">
                    <button
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kk-accent rounded-lg"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-kk-surface-2 text-kk-ink-2 ">
                        <CategoryIcon name={cat?.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-kk-ink">
                          {tx.title}
                        </p>
                        <p className="truncate text-xs text-kk-muted">
                          {cat?.name ?? 'Uncategorized'} · {acc?.name ?? 'Unassigned'} ·{' '}
                          {formatDisplayDate(tx.transactionDate, dateFmt)}
                        </p>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <AttachmentTriggerButton attachment={tx.attachment} onClick={onPreviewAttachment} />
                      <button
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        className="text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kk-accent rounded-md"
                      >
                        <p
                          className={`text-sm font-semibold tabular-nums ${
 isIncome
 ? 'text-kk-positive'
 : 'text-kk-ink'
 }`}
                        >
                          {isIncome ? '+' : '-'}
                          {formatCurrency(tx.amountCentavos, currency)}
                        </p>
                        {tx.paymentStatus === 'unpaid' && (
                          <StatusText tone="warning">Unpaid</StatusText>
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              title="No transactions yet"
              description="Record your first income or expense entry to start building your reconciled ledger."
              actionLabel="Add expense"
              onAction={() => onAddTransaction('expense')}
            />
          )}
        </Surface>

        <div className="space-y-6 lg:col-span-5">
          <Surface padding="none">
            <div className="flex items-center justify-between gap-2 border-b border-kk-divider px-5 py-4">
              <h2 className="text-base font-semibold text-kk-ink">Upcoming bills</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('/upcoming')}>
                Open
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            {upcomingDue.length > 0 ? (
              <ul className="divide-y divide-kk-divider">
                {upcomingDue.map((item) => {
                  const status = getUpcomingDerivedStatus(item, today);
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-kk-ink">
                          {item.description}
                        </p>
                        <p className="text-xs text-kk-muted">
                          Due {formatDisplayDate(item.dueDate, dateFmt)} ·{' '}
                          <StatusText
                            tone={status === 'overdue' ? 'danger' : status === 'due_today' ? 'warning' : 'neutral'}
                          >
                            {status === 'overdue' ? 'Overdue' : status === 'due_today' ? 'Due today' : 'Scheduled'}
                          </StatusText>
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-kk-ink">
                        {formatCurrency(item.amountCentavos, currency)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-kk-muted">
                No upcoming bills pending.
              </p>
            )}
          </Surface>

          <Surface padding="md">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-kk-ink">Budget snapshot</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('/budgets')}>
                Manage
              </Button>
            </div>
            {budgets.length > 0 ? (
              <ul className="space-y-3">
                {budgets.map((b) => (
                  <li key={b.budget.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-kk-ink">
                        {b.categoryName}
                      </span>
                      <span className="shrink-0 tabular-nums text-kk-muted">
                        {formatCurrency(b.spentCentavos, currency)} / {formatCurrency(b.budget.amountCentavos, currency)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-kk-track">
                      <div
                        className={`h-full rounded-full ${
 b.status === 'exceeded'
 ? 'bg-kk-danger'
 : b.status === 'warning'
 ? 'bg-kk-warning'
 : 'bg-kk-positive'
 }`}
                        style={{ width: `${Math.min(100, b.percentUsed)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-kk-muted">
                No spending budgets set yet.
              </p>
            )}

            {(metrics.loansBorrowedOutstandingCentavos > 0 || metrics.loansLentOutstandingCentavos > 0) && (
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-kk-divider pt-3 text-xs">
                <span className="text-kk-muted">
                  Loans · Borrowed{' '}
                  <strong className="font-semibold tabular-nums text-kk-ink">
                    {formatCurrency(metrics.loansBorrowedOutstandingCentavos, currency)}
                  </strong>
                  {' · '}Lent{' '}
                  <strong className="font-semibold tabular-nums text-kk-ink">
                    {formatCurrency(metrics.loansLentOutstandingCentavos, currency)}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('/loans')}
                  className="shrink-0 font-medium text-kk-accent-ink hover:underline"
                >
                  View
                </button>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2 border-t border-kk-divider pt-3">
              <Button variant="ghost" size="sm" onClick={() => onNavigate('/transfers')}>
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                Record transfer
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('/deliveries')}>
                <Package className="h-3.5 w-3.5" aria-hidden="true" />
                Track delivery
              </Button>
            </div>
          </Surface>
        </div>
      </div>
    </div>
  );
}
