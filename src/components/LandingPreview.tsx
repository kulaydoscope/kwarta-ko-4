import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Paperclip, Pause, Play } from 'lucide-react';
import {
  PREVIEW_ACCOUNTS,
  PREVIEW_BUDGETS,
  PREVIEW_CATEGORIES,
  PREVIEW_DELIVERIES,
  PREVIEW_LOANS,
  PREVIEW_REPAYMENTS,
  PREVIEW_TODAY,
  PREVIEW_TRANSACTIONS,
  PREVIEW_TRANSFERS,
  PREVIEW_UPCOMING,
} from '../data/previewData.ts';
import {
  computeBudgetProgress,
  computeDashboardMetrics,
  formatCurrency,
  formatDisplayDate,
  resolveDateRange,
} from '../shared/finance.ts';
import { DELIVERY_STATUS_META } from '../shared/types.ts';
import { BrandMark } from './ui/BrandMark.tsx';
import { InstitutionMonogram } from './ui/Icons.tsx';
import { StatusText } from './ui/Primitives.tsx';

type SlideId = 'overview' | 'accounts' | 'ledger' | 'budgets' | 'deliveries';

const SLIDES: Array<{ id: SlideId; label: string; title: string; summary: string }> = [
  {
    id: 'overview',
    label: 'Overview',
    title: 'Actual balance and projected position',
    summary: 'Separates paid expenses, unpaid items, upcoming bills, and account transfers so nothing gets double-counted.',
  },
  {
    id: 'accounts',
    label: 'Accounts',
    title: 'Philippine banks, e-wallets, and custom accounts',
    summary: 'Track BPI, GCash, GoTyme Bank, BDO, MariBank, or your own accounts with balances derived straight from your ledger.',
  },
  {
    id: 'ledger',
    label: 'Transactions',
    title: 'Income, expenses, and private receipts',
    summary: 'Attach receipt images or PDFs privately to any entry and filter paid versus unpaid activity in seconds.',
  },
  {
    id: 'budgets',
    label: 'Budgets',
    title: 'Category spending limits that update live',
    summary: 'See spent, remaining, and percentage used for each category, excluding unpaid bills until settled.',
  },
  {
    id: 'deliveries',
    label: 'Deliveries',
    title: 'Manual Shopee and TikTok Shop parcel tracker',
    summary: 'Follow every order from ordered to delivered with expected arrival dates, kept separate from posted expenses.',
  },
];

const SIDEBAR_ITEMS = [
  'Dashboard',
  'Transactions',
  'Income',
  'Expenses',
  'Transfers',
  'Upcoming',
  'Budgets',
  'Reports',
  'Deliveries',
  'Accounts',
  'Loans',
];

function DesktopSlideContent({ slide }: { slide: SlideId }) {
  const range = useMemo(() => resolveDateRange('monthly', undefined, undefined, PREVIEW_TODAY), []);
  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        {
          accounts: PREVIEW_ACCOUNTS,
          transactions: PREVIEW_TRANSACTIONS,
          transfers: PREVIEW_TRANSFERS,
          upcomingExpenses: PREVIEW_UPCOMING,
          loans: PREVIEW_LOANS,
          loanRepayments: PREVIEW_REPAYMENTS,
          deliveries: PREVIEW_DELIVERIES,
        },
        range,
        PREVIEW_TODAY,
      ),
    [range],
  );
  const budgets = useMemo(
    () => computeBudgetProgress(PREVIEW_BUDGETS, PREVIEW_TRANSACTIONS, PREVIEW_CATEGORIES, PREVIEW_TODAY),
    [],
  );
  const catMap = useMemo(() => new Map(PREVIEW_CATEGORIES.map((c) => [c.id, c.name])), []);
  const accMap = useMemo(() => new Map(PREVIEW_ACCOUNTS.map((a) => [a.id, a.name])), []);

  if (slide === 'overview') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">Dashboard</p>
            <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">December 2026 · Illustrative preview</p>
          </div>
          <span className="text-[11px] font-medium text-[#0F6A4B] dark:text-[#3ECF9B]">Synced</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {[
            { label: 'Available balance', val: formatCurrency(metrics.totalAvailableBalanceCentavos), note: '5 accounts', primary: true },
            { label: 'Projected remaining', val: formatCurrency(metrics.projectedRemainingBalanceCentavos), note: 'After open bills' },
            { label: 'Total income', val: formatCurrency(metrics.totalIncomeCentavos), note: 'This month', tone: 'text-[#0F6A4B] dark:text-[#3ECF9B]' },
            { label: 'Actual expenses', val: formatCurrency(metrics.totalActualExpensesCentavos), note: `${formatCurrency(metrics.unpaidExpensesCentavos)} unpaid` },
          ].map((m) => (
            <div
              key={m.label}
              className={`rounded-xl border px-3 py-2.5 ${
                m.primary
                  ? 'border-[#CBE2D8] bg-[#F1F8F5] dark:border-[#214738] dark:bg-[#172B23]'
                  : 'border-[#E6E2D8] bg-[#FAF9F5] dark:border-[#29302C] dark:bg-[#191D1B]'
              }`}
            >
              <p className="text-[10px] text-[#5C6660] dark:text-[#9DA6A1]">{m.label}</p>
              <p className={`mt-1 truncate text-sm font-semibold tabular-nums ${m.tone ?? 'text-[#161A18] dark:text-[#F2F0EA]'}`}>
                {m.val}
              </p>
              <p className="mt-0.5 truncate text-[10px] text-[#6B7570] dark:text-[#8B948F] tabular-nums">{m.note}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
          <div className="sm:col-span-3">
            <p className="mb-2 text-xs font-semibold text-[#161A18] dark:text-[#F2F0EA]">Recent activity</p>
            <div className="divide-y divide-[#ECE8DE] dark:divide-[#282F2B]">
              {PREVIEW_TRANSACTIONS.slice(0, 4).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#161A18] dark:text-[#F2F0EA]">{tx.title}</p>
                    <p className="truncate text-[10px] text-[#6B7570] dark:text-[#8B948F]">
                      {catMap.get(tx.categoryId ?? '')} · {accMap.get(tx.accountId ?? '')} · {formatDisplayDate(tx.transactionDate)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-semibold tabular-nums ${
                      tx.kind === 'income' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : 'text-[#161A18] dark:text-[#F2F0EA]'
                    }`}
                  >
                    {formatCurrency(tx.kind === 'income' ? tx.amountCentavos : -tx.amountCentavos, 'PHP', { showSign: true })}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <p className="mb-2 text-xs font-semibold text-[#161A18] dark:text-[#F2F0EA]">Upcoming obligations</p>
            <div className="divide-y divide-[#ECE8DE] dark:divide-[#282F2B]">
              {PREVIEW_UPCOMING.map((u) => (
                <div key={u.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-medium text-[#161A18] dark:text-[#F2F0EA]">{u.description}</p>
                    <span className="text-xs font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                      {formatCurrency(u.amountCentavos)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#6B7570] dark:text-[#8B948F]">
                    Due {formatDisplayDate(u.dueDate)} · Scheduled
                  </p>
                </div>
              ))}
              <div className="pt-2.5 text-[10px] text-[#5C6660] dark:text-[#9DA6A1] tabular-nums">
                Transfers moved separately: {formatCurrency(metrics.totalTransfersCentavos)}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (slide === 'accounts') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">Accounts</p>
            <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">Total available · {formatCurrency(metrics.totalAvailableBalanceCentavos)}</p>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#255A6B] dark:text-[#7EC4D4]">
            <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
            2 transfers this month
          </span>
        </div>
        <div className="divide-y divide-[#ECE8DE] dark:divide-[#282F2B]">
          {PREVIEW_ACCOUNTS.map((acc) => (
            <div key={acc.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <InstitutionMonogram institution={acc.institution} name={acc.name} color={acc.color} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#161A18] dark:text-[#F2F0EA]">{acc.name}</p>
                  <p className="truncate text-[10px] text-[#6B7570] dark:text-[#8B948F]">{acc.institution}</p>
                </div>
              </div>
              <p className="shrink-0 text-xs font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                {formatCurrency(metrics.accountBalances.get(acc.id) ?? 0)}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (slide === 'ledger') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">Transactions</p>
            <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">Income and expenses with payment status</p>
          </div>
          <span className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">6 entries</span>
        </div>
        <div className="divide-y divide-[#ECE8DE] dark:divide-[#282F2B]">
          {PREVIEW_TRANSACTIONS.map((tx) => (
            <div key={tx.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-xs font-medium text-[#161A18] dark:text-[#F2F0EA]">{tx.title}</p>
                  {tx.attachment && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#0F6A4B] dark:text-[#3ECF9B]">
                      <Paperclip className="h-2.5 w-2.5" aria-hidden="true" />
                      Receipt
                    </span>
                  )}
                </div>
                <p className="truncate text-[10px] text-[#6B7570] dark:text-[#8B948F]">
                  {catMap.get(tx.categoryId ?? '')} · {accMap.get(tx.accountId ?? '')} ·{' '}
                  <span className={tx.paymentStatus === 'unpaid' ? 'font-medium text-[#A15007] dark:text-[#FBBF24]' : ''}>
                    {tx.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                  </span>
                </p>
              </div>
              <span
                className={`shrink-0 text-xs font-semibold tabular-nums ${
                  tx.kind === 'income' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : 'text-[#161A18] dark:text-[#F2F0EA]'
                }`}
              >
                {formatCurrency(tx.kind === 'income' ? tx.amountCentavos : -tx.amountCentavos, 'PHP', { showSign: true })}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (slide === 'budgets') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">Monthly budgets</p>
            <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">December 2026 · Paid expenses only</p>
          </div>
          <span className="text-[11px] font-medium text-[#A15007] dark:text-[#FBBF24]">1 approaching limit</span>
        </div>
        <div className="space-y-3.5">
          {budgets.map((b) => (
            <div key={b.budget.id} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#161A18] dark:text-[#F2F0EA]">{b.categoryName}</span>
                <span className="tabular-nums text-[#5C6660] dark:text-[#9DA6A1]">
                  {formatCurrency(b.spentCentavos)} / {formatCurrency(b.budget.amountCentavos)} ({b.percentUsed}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECE8DF] dark:bg-[#262C29]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    b.status === 'exceeded'
                      ? 'bg-[#B91C1C]'
                      : b.status === 'warning'
                        ? 'bg-[#D97706]'
                        : 'bg-[#0F6A4B] dark:bg-[#2BB684]'
                  }`}
                  style={{ width: `${Math.min(100, b.percentUsed)}%` }}
                />
              </div>
              <p className="text-[10px] text-[#6B7570] dark:text-[#8B948F] tabular-nums">
                {formatCurrency(b.remainingCentavos)} remaining
                {b.status === 'warning' ? ' · Approaching limit' : ''}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">Delivery tracker</p>
          <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">Manual tracking · Shopee and TikTok Shop</p>
        </div>
        <span className="text-[11px] font-medium text-[#255A6B] dark:text-[#7EC4D4]">2 in transit</span>
      </div>
      <div className="divide-y divide-[#ECE8DE] dark:divide-[#282F2B]">
        {PREVIEW_DELIVERIES.map((d) => {
          const meta = DELIVERY_STATUS_META[d.status];
          return (
            <div key={d.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#161A18] dark:text-[#F2F0EA]">{d.productName}</p>
                <p className="mt-0.5 truncate text-[10px] text-[#6B7570] dark:text-[#8B948F]">
                  {d.platform} · {d.orderRef} ·{' '}
                  {d.actualArrivalDate
                    ? `Received ${formatDisplayDate(d.actualArrivalDate)}`
                    : `ETA ${formatDisplayDate(d.expectedArrivalDate)}`}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                  {formatCurrency(d.amountCentavos)}
                </p>
                <StatusText tone={meta.tone === 'success' ? 'positive' : meta.tone} className="text-[10px]">
                  {meta.label}
                </StatusText>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MobileIPhoneScreen({ slide }: { slide: SlideId }) {
  const range = useMemo(() => resolveDateRange('monthly', undefined, undefined, PREVIEW_TODAY), []);
  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        {
          accounts: PREVIEW_ACCOUNTS,
          transactions: PREVIEW_TRANSACTIONS,
          transfers: PREVIEW_TRANSFERS,
          upcomingExpenses: PREVIEW_UPCOMING,
          loans: PREVIEW_LOANS,
          loanRepayments: PREVIEW_REPAYMENTS,
          deliveries: PREVIEW_DELIVERIES,
        },
        range,
        PREVIEW_TODAY,
      ),
    [range],
  );
  const budgets = useMemo(
    () => computeBudgetProgress(PREVIEW_BUDGETS, PREVIEW_TRANSACTIONS, PREVIEW_CATEGORIES, PREVIEW_TODAY),
    [],
  );

  return (
    <div className="flex h-full flex-col bg-[#F6F4EE] text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
      {/* iOS status bar */}
      <div className="flex items-center justify-between px-5 pt-3 pb-2 text-[10px] font-semibold">
        <span>9:41</span>
        <div className="h-[18px] w-[68px] rounded-full bg-[#111312]" aria-hidden="true" />
        <div className="flex items-center gap-1" aria-hidden="true">
          <span className="inline-block h-2 w-3 rounded-[2px] border border-current p-[1px]">
            <span className="block h-full w-full bg-current" />
          </span>
        </div>
      </div>

      {/* App bar */}
      <div className="flex items-center justify-between px-4 pb-2.5 pt-1">
        <div className="flex items-center gap-1.5">
          <BrandMark size="sm" className="!h-5 !w-5" />
          <span className="text-xs font-semibold tracking-tight">KwartaKo</span>
        </div>
        <span className="text-[10px] text-[#0F6A4B] dark:text-[#3ECF9B]">Dec 2026</span>
      </div>

      {/* Screen body */}
      <div className="flex-1 overflow-hidden px-3.5 pb-2">
        {slide === 'overview' && (
          <div className="space-y-2.5">
            <div className="rounded-2xl bg-[#0F6A4B] p-3.5 text-white dark:bg-[#126E4D]">
              <p className="text-[10px] text-white/80">Total available balance</p>
              <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">
                {formatCurrency(metrics.totalAvailableBalanceCentavos)}
              </p>
              <div className="mt-2.5 flex items-center justify-between border-t border-white/15 pt-2 text-[10px]">
                <span className="text-white/80">Projected</span>
                <span className="font-medium tabular-nums">
                  {formatCurrency(metrics.projectedRemainingBalanceCentavos)}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-[#E4E0D5] bg-white p-2.5 dark:border-[#2B312E] dark:bg-[#1D211F]">
                <p className="text-[9px] text-[#6B7570] dark:text-[#8B948F]">Income</p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#0F6A4B] dark:text-[#3ECF9B]">
                  {formatCurrency(metrics.totalIncomeCentavos, 'PHP', { hideDecimals: true })}
                </p>
              </div>
              <div className="rounded-xl border border-[#E4E0D5] bg-white p-2.5 dark:border-[#2B312E] dark:bg-[#1D211F]">
                <p className="text-[9px] text-[#6B7570] dark:text-[#8B948F]">Paid expenses</p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums">
                  {formatCurrency(metrics.totalActualExpensesCentavos, 'PHP', { hideDecimals: true })}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-[#E4E0D5] bg-white px-3 py-2 dark:border-[#2B312E] dark:bg-[#1D211F]">
              <p className="mb-1 text-[10px] font-semibold">Recent</p>
              {PREVIEW_TRANSACTIONS.slice(0, 3).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-2 border-t border-[#EFECE4] py-1.5 text-[10px] first:border-t-0 dark:border-[#282F2B]">
                  <span className="truncate">{tx.title}</span>
                  <span className={`shrink-0 font-medium tabular-nums ${tx.kind === 'income' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : ''}`}>
                    {formatCurrency(tx.kind === 'income' ? tx.amountCentavos : -tx.amountCentavos, 'PHP', { showSign: true, hideDecimals: true })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {slide === 'accounts' && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold">Accounts</p>
            {PREVIEW_ACCOUNTS.slice(0, 4).map((acc) => (
              <div key={acc.id} className="flex items-center justify-between rounded-xl border border-[#E4E0D5] bg-white px-2.5 py-2 dark:border-[#2B312E] dark:bg-[#1D211F]">
                <div className="flex min-w-0 items-center gap-2">
                  <InstitutionMonogram institution={acc.institution} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium">{acc.name}</p>
                    <p className="text-[9px] text-[#6B7570] dark:text-[#8B948F]">{acc.institution}</p>
                  </div>
                </div>
                <span className="text-[10px] font-semibold tabular-nums">
                  {formatCurrency(metrics.accountBalances.get(acc.id) ?? 0, 'PHP', { hideDecimals: true })}
                </span>
              </div>
            ))}
          </div>
        )}

        {slide === 'ledger' && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold">Transactions</p>
            <div className="divide-y divide-[#EFECE4] rounded-xl border border-[#E4E0D5] bg-white px-2.5 dark:divide-[#282F2B] dark:border-[#2B312E] dark:bg-[#1D211F]">
              {PREVIEW_TRANSACTIONS.slice(0, 5).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium">{tx.title}</p>
                    <p className="text-[9px] text-[#6B7570] dark:text-[#8B948F]">
                      {tx.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                      {tx.attachment ? ' · Receipt' : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[10px] font-semibold tabular-nums ${tx.kind === 'income' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : ''}`}>
                    {formatCurrency(tx.kind === 'income' ? tx.amountCentavos : -tx.amountCentavos, 'PHP', { showSign: true, hideDecimals: true })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {slide === 'budgets' && (
          <div className="space-y-2.5">
            <p className="text-[11px] font-semibold">Budgets</p>
            {budgets.map((b) => (
              <div key={b.budget.id} className="rounded-xl border border-[#E4E0D5] bg-white p-2.5 dark:border-[#2B312E] dark:bg-[#1D211F]">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-medium">{b.categoryName}</span>
                  <span className="tabular-nums font-semibold">{b.percentUsed}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#ECE8DF] dark:bg-[#262C29]">
                  <div
                    className={`h-full rounded-full ${b.status === 'warning' ? 'bg-[#D97706]' : 'bg-[#0F6A4B] dark:bg-[#2BB684]'}`}
                    style={{ width: `${Math.min(100, b.percentUsed)}%` }}
                  />
                </div>
                <p className="mt-1 text-[9px] text-[#6B7570] dark:text-[#8B948F] tabular-nums">
                  {formatCurrency(b.remainingCentavos, 'PHP', { hideDecimals: true })} left
                </p>
              </div>
            ))}
          </div>
        )}

        {slide === 'deliveries' && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold">Delivery tracker</p>
            {PREVIEW_DELIVERIES.map((d) => (
              <div key={d.id} className="rounded-xl border border-[#E4E0D5] bg-white p-2.5 dark:border-[#2B312E] dark:bg-[#1D211F]">
                <p className="truncate text-[10px] font-medium">{d.productName}</p>
                <div className="mt-1 flex items-center justify-between text-[9px] text-[#6B7570] dark:text-[#8B948F]">
                  <span>{d.platform}</span>
                  <span className="font-medium text-[#0F6A4B] dark:text-[#3ECF9B]">
                    {DELIVERY_STATUS_META[d.status].label}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom tab bar + home indicator */}
      <div className="border-t border-[#E4E0D5] bg-white/95 px-3 pt-1.5 pb-1.5 dark:border-[#2B312E] dark:bg-[#1A1E1C]/95">
        <div className="grid grid-cols-4 text-center text-[8px] font-medium text-[#6B7570] dark:text-[#8B948F]">
          <span className={slide === 'overview' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : ''}>Home</span>
          <span className={slide === 'ledger' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : ''}>Ledger</span>
          <span className={slide === 'accounts' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : ''}>Accounts</span>
          <span className={slide === 'deliveries' ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : ''}>Parcels</span>
        </div>
        <div className="mx-auto mt-1.5 h-1 w-20 rounded-full bg-[#161A18]/25 dark:bg-[#F2F0EA]/25" aria-hidden="true" />
      </div>
    </div>
  );
}

export function LandingPreview() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (paused || prefersReduced) return;
    const timer = window.setInterval(() => {
      setActiveIndex((i) => (i + 1) % SLIDES.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [paused]);

  const current = SLIDES[activeIndex];
  const activeSidebarLabel =
    current.id === 'overview'
      ? 'Dashboard'
      : current.id === 'accounts'
        ? 'Accounts'
        : current.id === 'ledger'
          ? 'Transactions'
          : current.id === 'budgets'
            ? 'Budgets'
            : 'Deliveries';

  return (
    <div className="mt-10 sm:mt-14">
      {/* Interactive slide controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Application preview screens" className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl bg-[#ECE8DF] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:bg-[#232926]">
          {SLIDES.map((s, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={s.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveIndex(idx)}
                className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-white text-[#161A18] shadow-xs dark:bg-[#171B19] dark:text-[#F2F0EA]'
                    : 'text-[#525B56] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:text-[#F2F0EA]'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length)}
            aria-label="Previous preview slide"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD8CB] bg-white text-[#3E4742] hover:bg-[#FAF9F5] dark:border-[#323A36] dark:bg-[#1E2220] dark:text-[#C5CCC8]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? 'Play preview slideshow' : 'Pause preview slideshow'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD8CB] bg-white text-[#3E4742] hover:bg-[#FAF9F5] dark:border-[#323A36] dark:bg-[#1E2220] dark:text-[#C5CCC8]"
          >
            {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveIndex((i) => (i + 1) % SLIDES.length)}
            aria-label="Next preview slide"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD8CB] bg-white text-[#3E4742] hover:bg-[#FAF9F5] dark:border-[#323A36] dark:bg-[#1E2220] dark:text-[#C5CCC8]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Desktop + proportionally accurate iPhone composite */}
      <div className="relative mx-auto flex flex-col items-center gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_242px] lg:items-end lg:gap-6">
        {/* Desktop application frame */}
        <div className="w-full min-w-0 overflow-hidden rounded-2xl border border-[#DFDBD0] bg-white shadow-xl shadow-black/[0.04] dark:border-[#2C332F] dark:bg-[#1D211F] dark:shadow-black/30">
          <div className="flex items-center justify-between border-b border-[#ECE8DE] bg-[#FAF9F5] px-4 py-2.5 dark:border-[#282F2B] dark:bg-[#181C1A]">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[#D8D3C7] dark:bg-[#363E3A]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#D8D3C7] dark:bg-[#363E3A]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#D8D3C7] dark:bg-[#363E3A]" />
            </div>
            <span className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">KwartaKo workspace preview</span>
            <span className="w-10" aria-hidden="true" />
          </div>

          <div className="grid min-h-[396px] grid-cols-1 md:grid-cols-[152px_minmax(0,1fr)]">
            {/* Mini sidebar */}
            <aside className="hidden border-r border-[#ECE8DE] bg-[#FAF9F5] p-3 dark:border-[#282F2B] dark:bg-[#191D1B] md:block">
              <div className="mb-3 flex items-center gap-2 px-2">
                <BrandMark size="sm" className="!h-6 !w-6" />
                <span className="text-xs font-semibold tracking-tight">KwartaKo</span>
              </div>
              <ul className="space-y-0.5 text-[11px]">
                {SIDEBAR_ITEMS.map((item) => (
                  <li
                    key={item}
                    className={`rounded-lg px-2.5 py-1.5 font-medium ${
                      item === activeSidebarLabel
                        ? 'bg-[#EAF5F0] text-[#0B543B] dark:bg-[#18342A] dark:text-[#4ADEA8]'
                        : 'text-[#5C6660] dark:text-[#96A09B]'
                    }`}
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </aside>

            {/* Active slide content */}
            <div key={current.id} className="kk-enter min-w-0 p-4 sm:p-5">
              <DesktopSlideContent slide={current.id} />
            </div>
          </div>
        </div>

        {/* Proportionally accurate iPhone device frame (~1:2.05 aspect ratio, nested radii 42 - 8 = 34) */}
        <div
          aria-label={`Mobile preview: ${current.title}`}
          className="w-[238px] shrink-0 rounded-[42px] border-[3px] border-[#3B403D] bg-[#1A1D1C] p-[8px] shadow-2xl shadow-black/20 dark:border-[#49514D] dark:bg-[#101211] lg:w-[242px]"
          style={{ aspectRatio: '248 / 508' }}
        >
          <div className="h-full w-full overflow-hidden rounded-[34px] border border-black/15">
            <div key={`m-${current.id}`} className="kk-enter h-full">
              <MobileIPhoneScreen slide={current.id} />
            </div>
          </div>
        </div>
      </div>

      {/* Active slide explanation */}
      <div className="mt-5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">{current.title}</p>
        <p className="text-xs text-[#5C6660] dark:text-[#9DA6A1] sm:text-right">{current.summary}</p>
      </div>
    </div>
  );
}
