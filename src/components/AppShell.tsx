import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Check,
  CloudOff,
  CreditCard,
  HandCoins,
  LayoutDashboard,
  ListOrdered,
  Moon,
  MoreHorizontal,
  Package,
  PieChart,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  AlertTriangle,
  X,
} from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import type { AppRoute } from '../shared/types.ts';
import { CalculatorWidget } from './CalculatorWidget.tsx';
import { OfflineBanner, PWAInstallButton } from './PWAInstallButton.tsx';
import { BrandMark } from './ui/BrandMark.tsx';
import { Button } from './ui/Primitives.tsx';

export interface NavItem {
  route: AppRoute;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  group: 'Overview' | 'Ledger' | 'Planning' | 'Orders & App';
}

export const APP_NAV_ITEMS: NavItem[] = [
  { route: '/dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard, group: 'Overview' },
  { route: '/reports', label: 'Reports', shortLabel: 'Reports', icon: BarChart3, group: 'Overview' },
  { route: '/transactions', label: 'Transactions', shortLabel: 'Ledger', icon: ListOrdered, group: 'Ledger' },
  { route: '/income', label: 'Income', shortLabel: 'Income', icon: ArrowDownLeft, group: 'Ledger' },
  { route: '/expenses', label: 'Expenses', shortLabel: 'Expenses', icon: ArrowUpRight, group: 'Ledger' },
  { route: '/transfers', label: 'Transfers', shortLabel: 'Transfers', icon: ArrowLeftRight, group: 'Ledger' },
  { route: '/upcoming', label: 'Upcoming Expenses', shortLabel: 'Upcoming', icon: CalendarClock, group: 'Ledger' },
  { route: '/budgets', label: 'Budgets', shortLabel: 'Budgets', icon: PieChart, group: 'Planning' },
  { route: '/accounts', label: 'Accounts', shortLabel: 'Accounts', icon: CreditCard, group: 'Planning' },
  { route: '/loans', label: 'Loans', shortLabel: 'Loans', icon: HandCoins, group: 'Planning' },
  { route: '/deliveries', label: 'Delivery Tracker', shortLabel: 'Parcels', icon: Package, group: 'Orders & App' },
  { route: '/settings', label: 'Settings', shortLabel: 'Settings', icon: Settings, group: 'Orders & App' },
];

const NAV_GROUPS: Array<NavItem['group']> = ['Overview', 'Ledger', 'Planning', 'Orders & App'];
const MOBILE_PRIMARY_ROUTES: AppRoute[] = ['/dashboard', '/transactions', '/accounts', '/deliveries'];

function UserAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'U';

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-8 w-8 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E3EFEA] text-xs font-semibold text-[#0B543B] dark:bg-[#19352B] dark:text-[#6EE7B7]"
    >
      {initials}
    </span>
  );
}

export function AppShell({
  route,
  onNavigate,
  onQuickAddTransaction,
  children,
}: {
  route: AppRoute;
  onNavigate: (next: AppRoute) => void;
  onQuickAddTransaction: () => void;
  children: React.ReactNode;
}) {
  const { user, syncStatus, syncError, lastSyncedAt, resolvedDark, setThemePreference, refreshAll, switchWorkspace } =
    useAuthData();
  const [moreOpen, setMoreOpen] = useState(false);

  const activeItem = APP_NAV_ITEMS.find((i) => i.route === route) ?? APP_NAV_ITEMS[0];

  const handleNav = (next: AppRoute) => {
    setMoreOpen(false);
    onNavigate(next);
  };

  const handleSwitchName = () => {
    setMoreOpen(false);
    switchWorkspace();
    onNavigate('/auth');
  };

  const syncLabel =
    syncStatus === 'syncing'
      ? 'Syncing…'
      : syncStatus === 'offline'
        ? 'Offline'
        : syncStatus === 'error'
          ? 'Sync error'
          : 'Synced';

  const syncTitle = lastSyncedAt
    ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Click to refresh.`
    : 'Click to sync with database.';

  return (
    <div className="min-h-screen bg-[#F6F4EE] text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
      {/* Desktop persistent sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col border-r border-[#E4E0D5] bg-[#FAF9F5] dark:border-[#272D2A] dark:bg-[#191D1B] lg:flex">
        <div className="flex h-14 items-center px-5">
          <a
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              handleNav('/dashboard');
            }}
            className="inline-flex items-center gap-2.5 text-base font-semibold tracking-tight whitespace-nowrap text-[#161A18] dark:text-[#F2F0EA]"
          >
            <BrandMark size="sm" />
            KwartaKo
          </a>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-3 py-2">
          {NAV_GROUPS.map((group, gIdx) => {
            const items = APP_NAV_ITEMS.filter((i) => i.group === group);
            return (
              <div key={group} className={gIdx > 0 ? 'mt-5' : ''}>
                <p className="mb-1 px-2.5 text-[11px] font-medium text-[#727C77] dark:text-[#7D8782]">
                  {group}
                </p>
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = item.route === route;
                    return (
                      <li key={item.route}>
                        <a
                          href={item.route}
                          aria-current={active ? 'page' : undefined}
                          onClick={(e) => {
                            e.preventDefault();
                            handleNav(item.route);
                          }}
                          className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
                            active
                              ? 'bg-[#E7F3EE] text-[#0A4F37] dark:bg-[#183329] dark:text-[#4ADEA8]'
                              : 'text-[#444E49] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#AEB6B1] dark:hover:bg-[#232926] dark:hover:text-[#F2F0EA]'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${active ? 'text-[#0F6A4B] dark:text-[#4ADEA8]' : 'text-[#6A746F] dark:text-[#86908B]'}`}
                            aria-hidden={true}
                          />
                          <span className="truncate">{item.label}</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-[#E6E2D8] p-3 dark:border-[#272D2A]">
          <div className="mb-2">
            <PWAInstallButton variant="secondary" className="w-full" />
          </div>
          {user && (
            <div className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5">
              <button
                type="button"
                onClick={() => handleNav('/settings')}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <UserAvatar name={user.displayName} photoUrl={user.photoUrl} />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#161A18] dark:text-[#F2F0EA]">
                    {user.displayName}
                  </p>
                  <p className="truncate text-[11px] text-[#6B7570] dark:text-[#8B948F]">
                    {user.workspaceName && user.workspaceName !== user.displayName
                      ? `Sync: ${user.workspaceName}`
                      : 'Cloud synced'}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={handleSwitchName}
                aria-label="Switch name"
                title="Switch name"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#252B28] dark:hover:text-[#F2F0EA]"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-h-screen flex-col lg:pl-[252px]">
        {/* Top bar (compact 48px on mobile to keep aggregate sticky <= 15%) */}
        <header className="safe-top sticky top-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-[#E4E0D5] bg-[#F6F4EE]/92 px-4 backdrop-blur-md dark:border-[#272D2A] dark:bg-[#161918]/92 lg:h-14 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <span className="lg:hidden">
              <BrandMark size="sm" className="!h-6 !w-6" />
            </span>
            <p className="hidden truncate text-xs text-[#6B7570] dark:text-[#8B948F] lg:block">
              KwartaKo <span aria-hidden="true">/</span>{' '}
              <span className="font-medium text-[#161A18] dark:text-[#F2F0EA]">{activeItem.label}</span>
            </p>
            <p className="truncate text-sm font-semibold lg:hidden">{activeItem.label}</p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAll()}
              title={syncTitle}
              aria-label={`Sync status: ${syncLabel}. Refresh records`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[#525B56] transition-colors hover:bg-[#EAE6DC] hover:text-[#161A18] dark:text-[#A5AEA9] dark:hover:bg-[#252B28] dark:hover:text-[#F2F0EA]"
            >
              {syncStatus === 'syncing' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              ) : syncStatus === 'offline' ? (
                <CloudOff className="h-3.5 w-3.5 text-[#A15007] dark:text-[#FBBF24]" aria-hidden="true" />
              ) : syncStatus === 'error' ? (
                <AlertTriangle className="h-3.5 w-3.5 text-[#B91C1C] dark:text-[#F87171]" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{syncLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => void setThemePreference(resolvedDark ? 'light' : 'dark')}
              aria-label={resolvedDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#525B56] transition-colors hover:bg-[#EAE6DC] hover:text-[#161A18] dark:text-[#A5AEA9] dark:hover:bg-[#252B28] dark:hover:text-[#F2F0EA]"
            >
              {resolvedDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={onQuickAddTransaction}
              aria-label="Add entry"
              className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl bg-[#0F6A4B] text-sm font-medium whitespace-nowrap shrink-0 text-white transition-colors duration-150 hover:bg-[#0B543B] active:bg-[#08422E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6A4B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F4EE] dark:bg-[#127854] dark:hover:bg-[#0F6647] dark:focus-visible:ring-[#3ECF9B] dark:focus-visible:ring-offset-[#161918] sm:w-auto sm:px-3"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Add entry</span>
            </button>
          </div>
        </header>

        <OfflineBanner syncError={syncError} onRetry={() => void refreshAll()} />

        <main className="mx-auto w-full max-w-[1220px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-7">
          {children}
        </main>
      </div>

      {/* Mobile bottom tab bar (56px height) */}
      <nav
        aria-label="Mobile navigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E0D5] bg-white/95 backdrop-blur-md dark:border-[#272D2A] dark:bg-[#191D1B]/95 lg:hidden"
      >
        <div className="grid h-14 grid-cols-5 items-center">
          {MOBILE_PRIMARY_ROUTES.map((r) => {
            const item = APP_NAV_ITEMS.find((i) => i.route === r)!;
            const Icon = item.icon;
            const active = route === r;
            return (
              <button
                key={r}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNav(r)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : 'text-[#5C6660] dark:text-[#96A09B]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden={true} />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(true)}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              !MOBILE_PRIMARY_ROUTES.includes(route)
                ? 'text-[#0F6A4B] dark:text-[#3ECF9B]'
                : 'text-[#5C6660] dark:text-[#96A09B]'
            }`}
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" bottom-sheet drawer containing all 12 modules */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[2px] lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="All modules"
            className="kk-enter safe-bottom max-h-[84dvh] w-full overflow-y-auto rounded-t-3xl border-t border-[#E4E0D5] bg-white px-4 pb-6 pt-3 dark:border-[#2B312E] dark:bg-[#1D211F]"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D8D3C7] dark:bg-[#3A423E]" aria-hidden="true" />
            <div className="mb-3 flex items-center justify-between px-1">
              <p className="text-base font-semibold">All modules</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#5C6660] hover:bg-[#EFECE4] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
              >
                <X className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {APP_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.route === route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => handleNav(item.route)}
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium ${
                      active
                        ? 'bg-[#E7F3EE] text-[#0A4F37] dark:bg-[#183329] dark:text-[#4ADEA8]'
                        : 'bg-[#FAF9F5] text-[#2E3632] hover:bg-[#EFECE4] dark:bg-[#242A27] dark:text-[#D5DBD7]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                    <span className="truncate">{item.route === '/upcoming' ? 'Upcoming bills' : item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#ECE8DE] pt-3 dark:border-[#2B312E]">
              <PWAInstallButton variant="secondary" showAlwaysGuide />
              <Button variant="ghost" size="sm" onClick={handleSwitchName}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Switch name
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Floating calculator available across the workspace */}
      <CalculatorWidget />
    </div>
  );
}
