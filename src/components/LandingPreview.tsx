import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  ListOrdered,
  Package,
  Paperclip,
  Pause,
  Play,
  Signal,
  Wifi,
} from 'lucide-react';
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
  computeAccountBalances,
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

const SLIDES: Array<{ id: SlideId; label: string; title: string; summary: string; nav: string }> = [
  {
    id: 'overview',
    label: 'Overview',
    nav: 'Dashboard',
    title: 'Available balance and projected position',
    summary: 'Separates paid expenses, unpaid items, upcoming bills, and transfers so nothing gets double-counted.',
  },
  {
    id: 'accounts',
    label: 'Accounts',
    nav: 'Accounts',
    title: 'Banks, e-wallets, and custom accounts',
    summary: 'Track BPI, GCash, GoTyme Bank, BDO, MariBank, or your own accounts with balances derived straight from your ledger.',
  },
  {
    id: 'ledger',
    label: 'Transactions',
    nav: 'Transactions',
    title: 'Income, expenses, and receipts',
    summary: 'Filter paid and unpaid entries in seconds and keep optional receipt images or PDFs alongside each record.',
  },
  {
    id: 'budgets',
    label: 'Budgets',
    nav: 'Budgets',
    title: 'Category spending limits updated live',
    summary: 'See spent, remaining, and percentage used for each category, counting only settled expenses.',
  },
  {
    id: 'deliveries',
    label: 'Deliveries',
    nav: 'Deliveries',
    title: 'Shopee and TikTok Shop parcel tracker',
    summary: 'Follow every order from ordered to delivered with expected arrival dates, separate from posted expenses.',
  },
];

const SIDEBAR_ITEMS = [
  'Dashboard',
  'Reports',
  'Transactions',
  'Income',
  'Expenses',
  'Transfers',
  'Upcoming',
  'Budgets',
  'Accounts',
  'Loans',
  'Deliveries',
];

function usePreviewComputed() {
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
  const balances = useMemo(
    () => computeAccountBalances(PREVIEW_ACCOUNTS, PREVIEW_TRANSACTIONS, PREVIEW_TRANSFERS),
    [],
  );
  const catMap = useMemo(() => new Map(PREVIEW_CATEGORIES.map((c) => [c.id, c.name])), []);
  const accMap = useMemo(() => new Map(PREVIEW_ACCOUNTS.map((a) => [a.id, a.name])), []);
  return { metrics, budgets, balances, catMap, accMap };
}

function DesktopSlide({ slide }: { slide: SlideId }) {
  const { metrics, budgets, balances, catMap, accMap } = usePreviewComputed();

  if (slide === 'overview') {
    return (
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[10px] text-kk-muted">Wednesday, December 16, 2026</p>
            <p className="font-display text-base font-medium tracking-[-0.02em] text-kk-ink">
              Good morning, Nicole.
            </p>
          </div>
          <span className="text-[11px] font-medium text-kk-positive">Synced</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {[
            {
              label: 'Available balance',
              val: formatCurrency(metrics.totalAvailableBalanceCentavos),
              note: '5 active accounts',
              hero: true,
            },
            {
              label: 'Projected remaining',
              val: formatCurrency(metrics.projectedRemainingBalanceCentavos),
              note: 'After open bills',
            },
            {
              label: 'Total income',
              val: formatCurrency(metrics.totalIncomeCentavos),
              note: 'This month',
              tone: 'text-kk-positive',
            },
            {
              label: 'Actual expenses',
              val: formatCurrency(metrics.totalActualExpensesCentavos),
              note: `${formatCurrency(metrics.unpaidExpensesCentavos)} unpaid`,
            },
          ].map((m) => (
            <div
              key={m.label}
              className={`rounded-[14px] border px-3 py-2.5 ${
                m.hero
                  ? 'kk-card-glow border-kk-border-strong'
                  : 'border-kk-border bg-kk-bg/60'
              }`}
            >
              <p className="text-[10px] text-kk-muted">{m.label}</p>
              <p className={`mt-1 truncate font-display text-[15px] font-medium tracking-tight tabular-nums ${m.tone ?? 'text-kk-ink'}`}>
                {m.val}
              </p>
              <p className="mt-0.5 truncate text-[10px] tabular-nums text-kk-muted-2">{m.note}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
          <div className="sm:col-span-3">
            <p className="mb-1.5 text-xs font-medium text-kk-ink">Recent activity</p>
            <div className="divide-y divide-kk-divider">
              {PREVIEW_TRANSACTIONS.slice(0, 4).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-kk-ink">{tx.title}</p>
                    <p className="truncate text-[10px] text-kk-muted">
                      {catMap.get(tx.categoryId ?? '')} · {accMap.get(tx.accountId ?? '')} · {formatDisplayDate(tx.transactionDate)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium tabular-nums ${
                      tx.kind === 'income' ? 'text-kk-positive' : 'text-kk-ink'
                    }`}
                  >
                    {formatCurrency(tx.kind === 'income' ? tx.amountCentavos : -tx.amountCentavos, 'PHP', { showSign: true })}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs font-medium text-kk-ink">Top budgets</p>
            <div className="space-y-3 pt-1">
              {budgets.slice(0, 3).map((b) => {
                const pct = Math.min(100, Math.round(b.percentUsed));
                return (
                  <div key={b.budget.id}>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium text-kk-ink-2">{b.categoryName}</span>
                      <span className="shrink-0 tabular-nums text-kk-muted">{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-kk-track">
                      <div
                        className={`h-full rounded-full ${
                          b.percentUsed >= 100 ? 'bg-kk-danger' : b.percentUsed >= 80 ? 'bg-kk-warning' : 'bg-kk-accent'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (slide === 'accounts') {
    return (
      <div className="space-y-3">
        <div className="flex items-end justify-between">
          <div>
            <p className="font-display text-base font-medium text-kk-ink">Accounts</p>
            <p className="text-[11px] text-kk-muted">
              Combined total · {formatCurrency(metrics.totalAvailableBalanceCentavos)}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PREVIEW_ACCOUNTS.slice(0, 4).map((acc) => (
            <div key={acc.id} className="flex items-center justify-between gap-3 rounded-[14px] border border-kk-border bg-kk-bg/50 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <InstitutionMonogram institution={acc.institution} name={acc.name} color={acc.color} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-kk-ink">{acc.name}</p>
                  <p className="truncate text-[10px] text-kk-muted">{acc.institution}</p>
                </div>
              </div>
              <p className="shrink-0 text-xs font-medium tabular-nums text-kk-ink">
                {formatCurrency(balances.get(acc.id) ?? acc.openingBalanceCentavos)}
              </p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-kk-divider pt-2.5 text-[11px] text-kk-muted">
          <ArrowLeftRight className="h-3.5 w-3.5 text-kk-accent" aria-hidden="true" />
          Internal transfers move funds between accounts without inflating income or expenses.
        </div>
      </div>
    );
  }

  if (slide === 'ledger') {
    return (
      <div className="space-y-3">
        <div>
          <p className="font-display text-base font-medium text-kk-ink">Transactions</p>
          <p className="text-[11px] text-kk-muted">All paid and unpaid entries · Illustrative sample</p>
        </div>
        <div className="divide-y divide-kk-divider">
          {PREVIEW_TRANSACTIONS.slice(0, 5).map((tx) => (
            <div key={tx.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-medium text-kk-ink">{tx.title}</p>
                  {tx.attachment && <Paperclip className="h-3 w-3 shrink-0 text-kk-muted" aria-hidden="true" />}
                </div>
                <p className="truncate text-[10px] text-kk-muted">
                  {catMap.get(tx.categoryId ?? '')} · {accMap.get(tx.accountId ?? '')} ·{' '}
                  {tx.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                </p>
              </div>
              <span className={`shrink-0 text-xs font-medium tabular-nums ${tx.kind === 'income' ? 'text-kk-positive' : 'text-kk-ink'}`}>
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
      <div className="space-y-3">
        <div>
          <p className="font-display text-base font-medium text-kk-ink">Budgets</p>
          <p className="text-[11px] text-kk-muted">Monthly spending envelopes</p>
        </div>
        <div className="space-y-3.5">
          {budgets.slice(0, 4).map((b) => {
            const pct = Math.min(100, Math.round(b.percentUsed));
            return (
              <div key={b.budget.id}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-kk-ink">{b.categoryName}</span>
                  <span className="tabular-nums text-kk-muted">
                    {formatCurrency(b.spentCentavos)} / {formatCurrency(b.budget.amountCentavos)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-kk-track">
                  <div
                    className={`h-full rounded-full ${
                      b.percentUsed >= 100 ? 'bg-kk-danger' : b.percentUsed >= 80 ? 'bg-kk-warning' : 'bg-kk-accent'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="font-display text-base font-medium text-kk-ink">Delivery tracker</p>
        <p className="text-[11px] text-kk-muted">Shopee &amp; TikTok Shop parcels</p>
      </div>
      <div className="divide-y divide-kk-divider">
        {PREVIEW_DELIVERIES.slice(0, 4).map((d) => {
          const meta = DELIVERY_STATUS_META[d.status];
          const tone = meta.tone === 'success' ? 'positive' : meta.tone;
          return (
            <div key={d.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-kk-ink">{d.productName}</p>
                <p className="truncate text-[10px] text-kk-muted">
                  {d.platform} · {d.expectedArrivalDate ? `ETA ${formatDisplayDate(d.expectedArrivalDate)}` : 'No ETA'}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-medium tabular-nums text-kk-ink">{formatCurrency(d.amountCentavos)}</p>
                <StatusText tone={tone} className="text-[10px]">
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

function MobileMockup() {
  const { metrics, balances } = usePreviewComputed();
  return (
    <div className="mx-auto w-[238px] rounded-[40px] border border-kk-border-strong bg-kk-surface p-2.5 kk-shadow-lg">
      <div className="overflow-hidden rounded-[31px] border border-kk-border bg-kk-bg">
        {/* iOS status bar + Dynamic Island */}
        <div className="flex items-center justify-between px-4 pt-2 pb-1.5 text-[10px] font-medium text-kk-ink">
          <span className="tabular-nums">9:41</span>
          <span className="h-[18px] w-[62px] rounded-full bg-black" aria-hidden="true" />
          <span className="flex items-center gap-1">
            <Signal className="h-2.5 w-2.5" aria-hidden="true" />
            <Wifi className="h-2.5 w-2.5" aria-hidden="true" />
          </span>
        </div>

        <div className="space-y-3 px-3 pb-3 pt-1">
          <div>
            <p className="text-[9px] text-kk-muted">Good morning, Nicole.</p>
            <p className="font-display text-[13px] font-medium tracking-tight text-kk-ink">Your overview</p>
          </div>

          {/* Apple Wallet-inspired balance pass */}
          <div className="rounded-[18px] bg-gradient-to-br from-[#0F172A] via-[#13213C] to-[#0B1220] p-3.5 text-white">
            <div className="flex items-center justify-between text-[9px] text-white/70">
              <span>Available balance</span>
              <span>PHP</span>
            </div>
            <p className="mt-1.5 font-display text-[19px] font-medium tracking-tight tabular-nums">
              {formatCurrency(metrics.totalAvailableBalanceCentavos)}
            </p>
            <p className="mt-2 text-[9px] text-white/65 tabular-nums">
              Projected {formatCurrency(metrics.projectedRemainingBalanceCentavos)}
            </p>
          </div>

          <div className="rounded-[14px] border border-kk-border bg-kk-surface px-2.5 py-2">
            <p className="mb-1.5 text-[9.5px] font-medium text-kk-muted">Accounts</p>
            <div className="divide-y divide-kk-divider">
              {PREVIEW_ACCOUNTS.slice(0, 3).map((acc) => (
                <div key={acc.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate text-[10px] font-medium text-kk-ink">{acc.name}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-kk-muted">
                    {formatCurrency(balances.get(acc.id) ?? acc.openingBalanceCentavos)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Mini iOS tab bar */}
        <div className="border-t border-kk-border bg-kk-surface/90 px-4 py-2">
          <div className="flex items-center justify-between text-kk-muted">
            <LayoutDashboard className="h-3.5 w-3.5 text-kk-accent" aria-hidden="true" />
            <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div className="mx-auto mt-2 h-[3px] w-16 rounded-full bg-kk-ink/25" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

export function LandingPreview() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % SLIDES.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [playing]);

  const current = SLIDES[index];
  const prev = () => {
    setPlaying(false);
    setIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length);
  };
  const next = () => {
    setPlaying(false);
    setIndex((i) => (i + 1) % SLIDES.length);
  };

  return (
    <div className="space-y-6">
      {/* Controls bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Preview screens"
          className="no-scrollbar inline-flex items-center gap-1 overflow-x-auto rounded-[12px] bg-kk-control p-1"
        >
          {SLIDES.map((s, i) => {
            const active = i === index;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPlaying(false);
                  setIndex(i);
                }}
                className={`whitespace-nowrap shrink-0 rounded-[8px] px-3 py-1.5 text-xs font-medium transition-all ${
                  active ? 'bg-kk-control-active text-kk-ink kk-shadow-sm' : 'text-kk-muted hover:text-kk-ink'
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
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause preview rotation' : 'Play preview rotation'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-kk-border bg-kk-surface text-kk-muted transition-colors hover:text-kk-ink"
          >
            {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={prev}
            aria-label="Previous preview screen"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-kk-border bg-kk-surface text-kk-muted transition-colors hover:text-kk-ink"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Next preview screen"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-kk-border bg-kk-surface text-kk-muted transition-colors hover:text-kk-ink"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Desktop + iPhone composition */}
      <div className="relative grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        {/* Desktop browser window */}
        <div className="overflow-hidden rounded-[24px] border border-kk-border bg-kk-surface kk-shadow-lg lg:col-span-9">
          <div className="flex items-center justify-between border-b border-kk-divider bg-kk-sidebar px-4 py-2.5">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-kk-border-strong" />
              <span className="h-2.5 w-2.5 rounded-full bg-kk-border-strong" />
              <span className="h-2.5 w-2.5 rounded-full bg-kk-border-strong" />
            </div>
            <span className="rounded-md bg-kk-surface-2 px-3 py-0.5 text-[10px] text-kk-muted">
              kwartako · {current.label.toLowerCase()}
            </span>
            <span className="w-10 text-right text-[10px] text-kk-muted-2">Sample</span>
          </div>

          <div className="grid min-h-[340px] grid-cols-1 md:grid-cols-12">
            <div className="hidden border-r border-kk-divider bg-kk-sidebar/80 p-3 md:col-span-3 md:block">
              <div className="mb-3 flex items-center gap-2 px-2">
                <BrandMark size="sm" className="h-5 w-5" />
                <span className="font-display text-xs font-medium text-kk-ink">KwartaKo</span>
              </div>
              <ul className="space-y-0.5">
                {SIDEBAR_ITEMS.map((item) => {
                  const active = item === current.nav;
                  return (
                    <li
                      key={item}
                      className={`rounded-lg px-2 py-1 text-[11px] font-medium ${
                        active ? 'bg-kk-accent-soft text-kk-accent-ink' : 'text-kk-muted'
                      }`}
                    >
                      {item}
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="p-5 sm:p-6 md:col-span-9">
              <DesktopSlide slide={current.id} />
            </div>
          </div>
        </div>

        {/* Floating iPhone frame */}
        <div className="lg:col-span-3 lg:-ml-6">
          <MobileMockup />
        </div>
      </div>

      {/* Caption */}
      <div className="flex flex-col gap-1 border-t border-kk-border pt-4 sm:flex-row sm:items-baseline sm:justify-between">
        <p className="text-sm font-medium text-kk-ink">{current.title}</p>
        <p className="max-w-xl text-xs leading-relaxed text-kk-muted">{current.summary}</p>
      </div>
    </div>
  );
}
