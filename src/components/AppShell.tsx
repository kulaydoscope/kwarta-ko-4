import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Check,
  CloudMoon,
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
  X,
} from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import type { AppRoute, ResolvedTheme } from '../shared/types.ts';
import { CalculatorWidget } from './CalculatorWidget.tsx';
import { OfflineBanner, PWAInstallButton } from './PWAInstallButton.tsx';
import { BrandMark } from './ui/BrandMark.tsx';
import { Button, ThemePickerCompact } from './ui/Primitives.tsx';
import { UserAvatar } from './ui/UserAvatar.tsx';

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

function nextThemeInCycle(current: ResolvedTheme): { next: ResolvedTheme; label: string; nextLabel: string } {
  if (current === 'light') return { next: 'dark', label: 'Light', nextLabel: 'dark' };
  if (current === 'dark') return { next: 'blue-dark', label: 'Dark', nextLabel: 'blue dark' };
  return { next: 'light', label: 'Blue dark', nextLabel: 'light' };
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
  const {
    user,
    syncStatus,
    syncError,
    lastSyncedAt,
    hasPendingWrites,
    isOnline,
    resolvedTheme,
    setThemePreference,
    refreshAll,
    switchWorkspace,
  } = useAuthData();
  const [moreOpen, setMoreOpen] = useState(false);

  const activeItem = APP_NAV_ITEMS.find((i) => i.route === route) ?? APP_NAV_ITEMS[0];
  const themeCycle = nextThemeInCycle(resolvedTheme);

  const handleNav = (next: AppRoute) => {
    setMoreOpen(false);
    onNavigate(next);
  };

  const handleSwitchWorkspace = () => {
    setMoreOpen(false);
    switchWorkspace();
    onNavigate('/welcome');
  };

  const syncLabel =
    !isOnline && hasPendingWrites
      ? 'Saved locally'
      : syncStatus === 'offline'
        ? 'Offline'
        : hasPendingWrites || syncStatus === 'syncing'
          ? 'Syncing…'
          : syncStatus === 'error'
            ? 'Sync error'
            : 'Synced';

  const syncTitle = !isOnline && hasPendingWrites
    ? 'Changes are queued locally on this device and will sync automatically when you reconnect.'
    : lastSyncedAt
      ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Click to refresh.`
      : 'Click to sync with Cloud Firestore.';

  return (
    <div className="min-h-screen bg-kk-bg text-kk-ink">
      {/* Desktop persistent sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col border-r border-kk-border bg-kk-sidebar lg:flex">
        <div className="flex h-14 items-center px-5">
          <a
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              handleNav('/dashboard');
            }}
            className="inline-flex items-center gap-2.5 font-display text-[15px] font-medium tracking-[-0.015em] whitespace-nowrap text-kk-ink"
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
                <p className="mb-1.5 px-2.5 text-[11px] font-medium text-kk-muted-2">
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
                          className={`flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
                            active
                              ? 'bg-kk-accent-soft text-kk-accent-ink'
                              : 'text-kk-ink-2 hover:bg-kk-surface-2 hover:text-kk-ink'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${active ? 'text-kk-accent' : 'text-kk-muted'}`}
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

        <div className="border-t border-kk-divider p-3">
          <div className="mb-2">
            <PWAInstallButton variant="secondary" className="w-full" />
          </div>
          {user && (
            <div className="flex items-center justify-between gap-2 rounded-[12px] px-1.5 py-1.5">
              <button
                type="button"
                onClick={() => handleNav('/settings')}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <UserAvatar name={user.displayName} styleId={user.avatarStyle} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-kk-ink">
                    {user.displayName}
                  </p>
                  <p className="truncate text-[11px] text-kk-muted">
                    Private workspace
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={handleSwitchWorkspace}
                aria-label="Switch workspace"
                title="Switch workspace"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-kk-muted transition-colors hover:bg-kk-surface-2 hover:text-kk-ink"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-h-screen flex-col lg:pl-[252px]">
        {/* Translucent frosted top bar (48px mobile so header + 56px bottom bar = 104px <= 15%) */}
        <header className="kk-glass safe-top sticky top-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-kk-border px-4 lg:h-14 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <span className="lg:hidden">
              <BrandMark size="sm" className="h-6 w-6" />
            </span>
            <p className="hidden truncate text-xs text-kk-muted lg:block">
              KwartaKo <span aria-hidden="true" className="mx-1 text-kk-muted-2">·</span>
              <span className="font-medium text-kk-ink">{activeItem.label}</span>
            </p>
            <p className="truncate text-sm font-medium text-kk-ink lg:hidden">{activeItem.label}</p>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAll()}
              title={syncTitle}
              aria-label={`Sync status: ${syncLabel}. Refresh records`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-kk-muted transition-colors hover:bg-kk-surface-2 hover:text-kk-ink"
            >
              {!isOnline ? (
                <CloudOff className="h-3.5 w-3.5 text-kk-warning" aria-hidden="true" />
              ) : hasPendingWrites || syncStatus === 'syncing' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-kk-accent" aria-hidden="true" />
              ) : syncStatus === 'error' ? (
                <AlertTriangle className="h-3.5 w-3.5 text-kk-danger" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5 text-kk-positive" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{syncLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => void setThemePreference(themeCycle.next)}
              aria-label={`Theme: ${themeCycle.label}. Switch to ${themeCycle.nextLabel} mode`}
              title={`Theme: ${themeCycle.label} — click for ${themeCycle.nextLabel}`}
              className="flex h-8 w-8 items-center justify-center rounded-full text-kk-muted transition-colors hover:bg-kk-surface-2 hover:text-kk-ink"
            >
              {resolvedTheme === 'light' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : resolvedTheme === 'dark' ? (
                <Moon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <CloudMoon className="h-4 w-4 text-kk-accent" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onQuickAddTransaction}
              aria-label="Add entry"
              className="inline-flex h-8 w-8 items-center justify-center gap-1.5 rounded-full bg-kk-btn-bg text-xs font-medium whitespace-nowrap shrink-0 text-kk-btn-ink transition-all duration-150 hover:bg-kk-btn-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kk-accent focus-visible:ring-offset-2 focus-visible:ring-offset-kk-bg sm:h-9 sm:w-auto sm:rounded-[11px] sm:px-3.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Add entry</span>
            </button>
          </div>
        </header>

        <OfflineBanner syncError={syncError} onRetry={() => void refreshAll()} />

        <main className="mx-auto w-full max-w-[1220px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>

      {/* Mobile bottom tab bar (56px height) */}
      <nav
        aria-label="Mobile navigation"
        className="kk-glass safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-kk-border lg:hidden"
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
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active ? 'text-kk-accent' : 'text-kk-muted'
                }`}
              >
                <Icon className="h-[20px] w-[20px]" aria-hidden={true} />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(true)}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              !MOBILE_PRIMARY_ROUTES.includes(route) ? 'text-kk-accent' : 'text-kk-muted'
            }`}
          >
            <MoreHorizontal className="h-[20px] w-[20px]" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" iOS bottom sheet */}
      {moreOpen && (
        <div
          className="animate-kk-fade fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="All modules"
            className="animate-kk-sheet safe-bottom max-h-[86dvh] w-full overflow-y-auto rounded-t-[28px] border-t border-kk-border bg-kk-surface px-4 pb-6 pt-3 kk-shadow-lg"
          >
            <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-kk-border-strong" aria-hidden="true" />
            <div className="mb-3 flex items-center justify-between px-1">
              {user ? (
                <button
                  type="button"
                  onClick={() => handleNav('/settings')}
                  className="flex min-w-0 items-center gap-2.5 text-left"
                >
                  <UserAvatar name={user.displayName} styleId={user.avatarStyle} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-kk-ink">{user.displayName}</p>
                    <p className="text-[11px] text-kk-muted">Private workspace</p>
                  </div>
                </button>
              ) : (
                <p className="text-base font-medium">All modules</p>
              )}
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-kk-surface-2 text-kk-muted hover:text-kk-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-3 flex items-center justify-between rounded-[14px] bg-kk-bg px-3 py-2">
              <span className="text-xs font-medium text-kk-muted">Appearance</span>
              <ThemePickerCompact resolvedTheme={resolvedTheme} onChange={(next) => void setThemePreference(next)} />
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
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                      active
                        ? 'bg-kk-accent-soft text-kk-accent-ink'
                        : 'bg-kk-bg text-kk-ink-2 hover:bg-kk-surface-2 hover:text-kk-ink'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-kk-accent' : 'text-kk-muted'}`} aria-hidden={true} />
                    <span className="truncate">{item.route === '/upcoming' ? 'Upcoming bills' : item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-kk-divider pt-3">
              <PWAInstallButton variant="secondary" showAlwaysGuide />
              <Button variant="ghost" size="sm" onClick={handleSwitchWorkspace}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Switch workspace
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
