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

export function DashboardPage({
  onNavigate,
  onAddTransaction,
  onEditTransaction,
  onPreviewAttachment,
}: DashboardPageProps) {
  const { data, resolvedDark } = useAuthData();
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
  const gridStroke = resolvedDark ? '#272E2B' : '#ECE8DE';
  const axisColor = resolvedDark ? '#8B948F' : '#6B7570';
  const incomeFill = resolvedDark ? '#2FB584' : '#0F6A4B';
  const expenseFill = resolvedDark ? '#707B75' : '#A8B0AB';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Good day, ${firstName}`}
        subtitle={`Financial overview reconciled from your saved ledger · ${range.label}`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => onAddTransaction('income')}>
              <ArrowDownLeft className="h-4 w-4 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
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
        <Surface padding="md" className="kk-contour-surface">
          <p className="text-xs font-medium text-[#5C6660] dark:text-[#9DA6A1]">Available balance</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-[#161A18] dark:text-[#F2F0EA] sm:text-[28px]">
            {formatCurrency(metrics.totalAvailableBalanceCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-[#6B7570] dark:text-[#8B948F] tabular-nums">
            Across {activeAccounts.length} active {activeAccounts.length === 1 ? 'account' : 'accounts'}
          </p>
        </Surface>

        <Surface padding="md">
          <p className="text-xs font-medium text-[#5C6660] dark:text-[#9DA6A1]">Projected remaining</p>
          <p
            className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-[28px] ${
              metrics.projectedRemainingBalanceCentavos < 0
                ? 'text-[#B91C1C] dark:text-[#F87171]'
                : 'text-[#161A18] dark:text-[#F2F0EA]'
            }`}
          >
            {formatCurrency(metrics.projectedRemainingBalanceCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-[#6B7570] dark:text-[#8B948F]">
            After unpaid &amp; upcoming bills
          </p>
        </Surface>

        <Surface padding="md">
          <p className="text-xs font-medium text-[#5C6660] dark:text-[#9DA6A1]">Total income</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-[#0F6A4B] dark:text-[#3ECF9B] sm:text-[28px]">
            {formatCurrency(metrics.totalIncomeCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-[#6B7570] dark:text-[#8B948F] tabular-nums">
            {range.label} · excludes transfers
          </p>
        </Surface>

        <Surface padding="md">
          <p className="text-xs font-medium text-[#5C6660] dark:text-[#9DA6A1]">Actual expenses</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-[#161A18] dark:text-[#F2F0EA] sm:text-[28px]">
            {formatCurrency(metrics.totalActualExpensesCentavos, currency)}
          </p>
          <p className="mt-1.5 text-xs text-[#6B7570] dark:text-[#8B948F] tabular-nums">
            Paid only · {range.label}
          </p>
        </Surface>
      </div>

      {/* Secondary reconciliation strip */}
      <Surface padding="none" className="overflow-hidden">
        <div className="grid grid-cols-2 divide-y divide-[#ECE8DE] dark:divide-[#29302C] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <button
            type="button"
            onClick={() => onNavigate('/transfers')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#222725]"
          >
            <span className="text-xs text-[#6B7570] dark:text-[#8B948F]">Transfers moved</span>
            <span className="mt-1 text-base font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
              {formatCurrency(metrics.totalTransfersCentavos, currency)}
            </span>
            <span className="mt-0.5 text-[11px] text-[#6B7570] dark:text-[#8B948F]">Tracked separately</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/expenses')}
            className="flex flex-col items-start border-l border-[#ECE8DE] px-5 py-4 text-left transition-colors hover:bg-[#FAF9F5] dark:border-[#29302C] dark:hover:bg-[#222725] lg:border-l-0"
          >
            <span className="text-xs text-[#6B7570] dark:text-[#8B948F]">Unpaid expenses</span>
            <span className="mt-1 text-base font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
              {formatCurrency(metrics.unpaidExpensesCentavos, currency)}
            </span>
            <StatusText tone={metrics.unpaidExpensesCount > 0 ? 'warning' : 'neutral'} className="mt-0.5">
              {metrics.unpaidExpensesCount} open {metrics.unpaidExpensesCount === 1 ? 'item' : 'items'}
            </StatusText>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/upcoming')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#222725]"
          >
            <span className="text-xs text-[#6B7570] dark:text-[#8B948F]">Upcoming bills</span>
            <span className="mt-1 text-base font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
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
            className="flex flex-col items-start border-l border-[#ECE8DE] px-5 py-4 text-left transition-colors hover:bg-[#FAF9F5] dark:border-[#29302C] dark:hover:bg-[#222725] lg:border-l-0"
          >
            <span className="text-xs text-[#6B7570] dark:text-[#8B948F]">Active deliveries</span>
            <span className="mt-1 text-base font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
              {metrics.deliveriesActiveCount} {metrics.deliveriesActiveCount === 1 ? 'parcel' : 'parcels'}
            </span>
            <span className="mt-0.5 text-[11px] tabular-nums text-[#6B7570] dark:text-[#8B948F]">
              {formatCurrency(metrics.deliveriesActiveTotalCentavos, currency)} tracked value
            </span>
          </button>
        </div>
      </Surface>

      {/* First-time setup callout if user has zero accounts */}
      {data.accounts.length === 0 && (
        <Surface padding="md" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">
              Start by adding your first account
            </h2>
            <p className="mt-1 text-sm text-[#5C6660] dark:text-[#9DA6A1]">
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
              <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">
                Cash flow (6 months)
              </h2>
              <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">
                Paid income compared with paid expenses
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#5C6660] dark:text-[#9DA6A1]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0F6A4B] dark:bg-[#2FB584]" aria-hidden="true" />
                Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#A8B0AB] dark:bg-[#707B75]" aria-hidden="true" />
                Expenses
              </span>
            </div>
          </div>

          {hasAnyChartData ? (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => formatCurrency(Math.round(v * 100), currency, { compact: true })}
                  />
                  <Tooltip
                    cursor={{ fill: resolvedDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,106,75,0.05)' }}
                    contentStyle={{
                      backgroundColor: resolvedDark ? '#1D211F' : '#FFFFFF',
                      borderColor: resolvedDark ? '#2F3733' : '#E4E0D5',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: resolvedDark ? '#F2F0EA' : '#161A18',
                    }}
                    formatter={(value: unknown, name: unknown) => [
                      formatCurrency(Math.round(Number(value || 0) * 100), currency),
                      name === 'income' ? 'Income' : 'Expenses',
                    ]}
                  />
                  <Bar dataKey="income" fill={incomeFill} radius={[5, 5, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="expense" fill={expenseFill} radius={[5, 5, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-xl bg-[#FAF9F5] px-4 text-center dark:bg-[#171B19]">
              <p className="max-w-xs text-sm text-[#6B7570] dark:text-[#8B948F]">
                Monthly bars appear automatically once you record paid income or expenses.
              </p>
            </div>
          )}
        </Surface>

        <Surface padding="md" className="min-w-0 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">
                Spending by category
              </h2>
              <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">{range.label} · paid expenses</p>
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
                    <span className="truncate font-medium text-[#161A18] dark:text-[#F2F0EA]">{item.name}</span>
                    <span className="shrink-0 tabular-nums text-[#454E49] dark:text-[#C2C9C5]">
                      {formatCurrency(item.amountCentavos, currency)}{' '}
                      <span className="text-xs text-[#6B7570] dark:text-[#8B948F]">· {item.percentage}%</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4] dark:bg-[#272D2A]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.min(100, Math.max(2, item.percentage))}%`, backgroundColor: item.color }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex h-56 items-center justify-center rounded-xl bg-[#FAF9F5] px-4 text-center dark:bg-[#171B19]">
              <p className="max-w-xs text-sm text-[#6B7570] dark:text-[#8B948F]">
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
            <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Accounts</h2>
            <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">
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
                  className="flex items-center gap-3 rounded-xl bg-[#FAF9F5] px-3.5 py-3 text-left transition-colors hover:bg-[#EFECE4] dark:bg-[#171B19] dark:hover:bg-[#232926]"
                >
                  <InstitutionMonogram institution={acc.institution} name={acc.name} color={acc.color} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[#5C6660] dark:text-[#9DA6A1]">{acc.name}</p>
                    <p className="truncate text-sm font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                      {formatCurrency(bal, currency)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-[#6B7570] dark:text-[#8B948F]">No accounts added yet.</p>
        )}
      </Surface>

      {/* Recent Transactions + Upcoming & Budgets */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Surface padding="none" className="min-w-0 lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-[#ECE8DE] px-5 py-4 dark:border-[#29302C] sm:px-6">
            <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Recent transactions</h2>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/transactions')}>
              View all
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>

          {recentTransactions.length > 0 ? (
            <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
              {recentTransactions.map((tx) => {
                const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                const acc = tx.accountId ? accMap.get(tx.accountId) : undefined;
                const isIncome = tx.kind === 'income';
                return (
                  <li key={tx.id} className="flex items-center justify-between gap-2 px-5 py-3.5 transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#222725] sm:px-6">
                    <button
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6A4B] rounded-lg"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F2EFE8] text-[#454E49] dark:bg-[#252B28] dark:text-[#C2C9C5]">
                        <CategoryIcon name={cat?.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">
                          {tx.title}
                        </p>
                        <p className="truncate text-xs text-[#6B7570] dark:text-[#8B948F]">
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
                        className="text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6A4B] rounded-md"
                      >
                        <p
                          className={`text-sm font-semibold tabular-nums ${
                            isIncome
                              ? 'text-[#0F6A4B] dark:text-[#3ECF9B]'
                              : 'text-[#161A18] dark:text-[#F2F0EA]'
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
            <div className="flex items-center justify-between gap-2 border-b border-[#ECE8DE] px-5 py-4 dark:border-[#29302C]">
              <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Upcoming bills</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('/upcoming')}>
                Open
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            {upcomingDue.length > 0 ? (
              <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
                {upcomingDue.map((item) => {
                  const status = getUpcomingDerivedStatus(item, today);
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">
                          {item.description}
                        </p>
                        <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">
                          Due {formatDisplayDate(item.dueDate, dateFmt)} ·{' '}
                          <StatusText
                            tone={status === 'overdue' ? 'danger' : status === 'due_today' ? 'warning' : 'neutral'}
                          >
                            {status === 'overdue' ? 'Overdue' : status === 'due_today' ? 'Due today' : 'Scheduled'}
                          </StatusText>
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                        {formatCurrency(item.amountCentavos, currency)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-[#6B7570] dark:text-[#8B948F]">
                No upcoming bills pending.
              </p>
            )}
          </Surface>

          <Surface padding="md">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Budget snapshot</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('/budgets')}>
                Manage
              </Button>
            </div>
            {budgets.length > 0 ? (
              <ul className="space-y-3">
                {budgets.map((b) => (
                  <li key={b.budget.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#161A18] dark:text-[#F2F0EA]">
                        {b.categoryName}
                      </span>
                      <span className="shrink-0 tabular-nums text-[#5C6660] dark:text-[#9DA6A1]">
                        {formatCurrency(b.spentCentavos, currency)} / {formatCurrency(b.budget.amountCentavos, currency)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4] dark:bg-[#272D2A]">
                      <div
                        className={`h-full rounded-full ${
                          b.status === 'exceeded'
                            ? 'bg-[#B91C1C]'
                            : b.status === 'warning'
                              ? 'bg-[#B45309]'
                              : 'bg-[#0F6A4B] dark:bg-[#2FB584]'
                        }`}
                        style={{ width: `${Math.min(100, b.percentUsed)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#6B7570] dark:text-[#8B948F]">
                No spending budgets set yet.
              </p>
            )}

            {(metrics.loansBorrowedOutstandingCentavos > 0 || metrics.loansLentOutstandingCentavos > 0) && (
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#ECE8DE] pt-3 text-xs dark:border-[#29302C]">
                <span className="text-[#6B7570] dark:text-[#8B948F]">
                  Loans · Borrowed{' '}
                  <strong className="font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                    {formatCurrency(metrics.loansBorrowedOutstandingCentavos, currency)}
                  </strong>
                  {' · '}Lent{' '}
                  <strong className="font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                    {formatCurrency(metrics.loansLentOutstandingCentavos, currency)}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('/loans')}
                  className="shrink-0 font-medium text-[#0F6A4B] hover:underline dark:text-[#3ECF9B]"
                >
                  View
                </button>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2 border-t border-[#ECE8DE] pt-3 dark:border-[#29302C]">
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
