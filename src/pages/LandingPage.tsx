import { useState } from 'react';
import { ArrowRight, Menu, Moon, Sun, X } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import type { AppRoute } from '../shared/types.ts';
import { LandingPreview } from '../components/LandingPreview.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button } from '../components/ui/Primitives.tsx';

const HERO_LIGHT = '/src/assets/images/hero_contour_light_1797485732179.jpg';
const HERO_DARK = '/src/assets/images/hero_contour_dark_1797485734537.jpg';
const ABOUT_DESK = '/src/assets/images/about_calm_desk_1797485732905.jpg';

const FEATURES = [
  {
    title: 'Income and expense tracking',
    body: 'Record every inflow and outflow with exact centavo precision, categories, receiving or paying accounts, notes, and explicit paid or unpaid status.',
    span: 'lg:col-span-2',
  },
  {
    title: 'Account transfers',
    body: 'Move money between accounts without inflating income or expenses. Both balances adjust automatically and same-account or overdraft transfers are blocked.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Multi-account management',
    body: 'Includes ready presets for BPI, GCash, GoTyme Bank, BDO, and MariBank plus unlimited custom accounts. Balances are derived directly from opening amounts and ledger activity.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Upcoming and unpaid obligations',
    body: 'Separate scheduled bills, overdue items, and unpaid expenses from already-paid spending. Mark a bill paid once to post the expense atomically without duplicates.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Budgets with clear thresholds',
    body: 'Set weekly, monthly, or yearly spending limits per expense category and watch spent, remaining, and percentage used recalculate as expenses change.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Reports and CSV exports',
    body: 'Inspect income, expenses, net cash flow, category breakdowns, account summaries, monthly comparisons, and loan totals that reconcile with your dashboard.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Loan and repayment tracking',
    body: 'Track money borrowed separately from ordinary income and money lent separately from ordinary expenses, with repayment logs and outstanding balances.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Shopee and TikTok Shop delivery tracker',
    body: 'Manually monitor online orders from ordered through out for delivery and received, with expected arrival dates and product photos kept separate from posted expenses.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Private receipt and document storage',
    body: 'Attach PNG, JPEG, WebP images or PDFs up to 5 MB to transactions and deliveries when running on the hosted server or configured object storage. Files stay outside Firestore documents.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Persistent cross-device sync',
    body: 'Every record lives in Firebase Cloud Firestore tied to your account — not browser-only storage — so refreshing, clearing cache, or switching devices keeps your history synced in real time.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Installable app, themes, and calculator',
    body: 'Install KwartaKo as a Progressive Web App on Windows, Android, or iOS, switch cleanly between light and dark themes, and open a floating calculator anywhere inside the workspace.',
    span: 'lg:col-span-1',
  },
];

const STEPS = [
  {
    num: '01.',
    title: 'Create your account',
    body: 'Sign in with Google. Default income and expense categories are prepared automatically in your private workspace.',
  },
  {
    num: '02.',
    title: 'Add your accounts',
    body: 'Pick BPI, GCash, GoTyme Bank, BDO, MariBank, or a custom account and enter each opening balance.',
  },
  {
    num: '03.',
    title: 'Record daily activity',
    body: 'Log income, expenses, transfers, upcoming bills, loans, and Shopee or TikTok Shop parcels. Attach receipts whenever needed.',
  },
  {
    num: '04.',
    title: 'Review and stay synced',
    body: 'Check your projected balance, track budgets, export CSV reports, and install KwartaKo on desktop or mobile as a web app.',
  },
];

export function LandingPage({
  onNavigate,
}: {
  onNavigate: (route: AppRoute, opts?: { query?: string; hash?: string }) => void;
}) {
  const { user, resolvedDark, setThemePreference } = useAuthData();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const toggleTheme = () => {
    void setThemePreference(resolvedDark ? 'light' : 'dark');
  };

  return (
    <div className="min-h-screen bg-[#F6F4EE] text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
      {/* Strict 3-zone top navigation bar */}
      <header className="sticky top-0 z-40 border-b border-[#E4E0D5]/90 bg-[#F6F4EE]/90 backdrop-blur-md dark:border-[#282F2B]/90 dark:bg-[#161918]/90">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
          {/* Zone 1: Single-line brand mark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight whitespace-nowrap shrink-0 text-[#161A18] dark:text-[#F2F0EA]"
          >
            <BrandMark size="sm" />
            KwartaKo
          </a>

          {/* Zone 2: Clean single-line text nav links */}
          <nav aria-label="Primary" className="hidden items-center gap-7 text-sm font-medium text-[#4A534E] dark:text-[#B5BDB8] md:flex">
            <a href="#features" className="whitespace-nowrap shrink-0 transition-colors hover:text-[#161A18] dark:hover:text-[#F2F0EA]">
              Features
            </a>
            <a href="#how-it-works" className="whitespace-nowrap shrink-0 transition-colors hover:text-[#161A18] dark:hover:text-[#F2F0EA]">
              How it works
            </a>
            <a href="#about" className="whitespace-nowrap shrink-0 transition-colors hover:text-[#161A18] dark:hover:text-[#F2F0EA]">
              About
            </a>
            {!user && (
              <a
                href="/auth"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/auth', { query: 'mode=login' });
                }}
                className="whitespace-nowrap shrink-0 transition-colors hover:text-[#161A18] dark:hover:text-[#F2F0EA]"
              >
                Sign in
              </a>
            )}
          </nav>

          {/* Zone 3: Single primary action (+ compact mobile menu trigger) */}
          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <Button size="sm" onClick={() => onNavigate('/dashboard')}>
                Open dashboard
              </Button>
            ) : (
              <Button size="sm" onClick={() => onNavigate('/auth', { query: 'mode=register' })}>
                Get started
              </Button>
            )}
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#3E4742] hover:bg-[#EAE6DC] dark:text-[#C5CCC8] dark:hover:bg-[#252B28] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            aria-label="Mobile menu"
            className="border-t border-[#E4E0D5] bg-[#F6F4EE] px-4 py-3 dark:border-[#282F2B] dark:bg-[#161918] md:hidden"
          >
            <div className="flex flex-col gap-1 text-sm font-medium">
              <a
                href="#features"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 text-[#2E3632] hover:bg-[#EAE6DC] dark:text-[#D5DBD7] dark:hover:bg-[#252B28]"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 text-[#2E3632] hover:bg-[#EAE6DC] dark:text-[#D5DBD7] dark:hover:bg-[#252B28]"
              >
                How it works
              </a>
              <a
                href="#about"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3 py-2.5 text-[#2E3632] hover:bg-[#EAE6DC] dark:text-[#D5DBD7] dark:hover:bg-[#252B28]"
              >
                About
              </a>
              {!user && (
                <a
                  href="/auth"
                  onClick={(e) => {
                    e.preventDefault();
                    setMobileMenuOpen(false);
                    onNavigate('/auth', { query: 'mode=login' });
                  }}
                  className="rounded-xl px-3 py-2.5 text-[#0F6A4B] hover:bg-[#EAF5F0] dark:text-[#3ECF9B] dark:hover:bg-[#18342A]"
                >
                  Sign in
                </a>
              )}
            </div>
          </nav>
        )}
      </header>

      {/* Hero with subtle contour-line backdrop */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <img
            src={HERO_LIGHT}
            alt=""
            className="h-full w-full object-cover opacity-80 dark:hidden"
          />
          <img
            src={HERO_DARK}
            alt=""
            className="hidden h-full w-full object-cover opacity-85 dark:block"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#F6F4EE]/35 to-[#F6F4EE] dark:via-[#161918]/35 dark:to-[#161918]" />
        </div>

        <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 sm:pb-24 sm:pt-20">
          <div className="max-w-2xl">
            <h1
              className="font-semibold tracking-[-0.03em] text-[#161A18] dark:text-[#F2F0EA]"
              style={{ fontSize: 'clamp(2.2rem, 4.3vw, 3.65rem)', lineHeight: 1.08 }}
            >
              Every peso, account, and parcel in one calm ledger.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#454F4A] dark:text-[#B5BDB8] sm:text-lg">
              KwartaKo brings together income, expenses, Philippine bank and e-wallet accounts, budgets, upcoming bills, loans, private receipts, and manual Shopee or TikTok Shop delivery tracking — backed by persistent cloud sync.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {user ? (
                <Button size="lg" onClick={() => onNavigate('/dashboard')}>
                  Go to dashboard
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : (
                <>
                  <Button size="lg" onClick={() => onNavigate('/auth', { query: 'mode=register' })}>
                    Create account
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button variant="secondary" size="lg" onClick={() => onNavigate('/auth', { query: 'mode=login' })}>
                    Sign in
                  </Button>
                </>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={resolvedDark ? 'Switch to light theme' : 'Switch to dark theme'}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#4A534E] transition-colors hover:bg-[#EAE6DC]/80 hover:text-[#161A18] dark:text-[#B0B8B3] dark:hover:bg-[#252B28] dark:hover:text-[#F2F0EA]"
              >
                {resolvedDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
                {resolvedDark ? 'Light theme' : 'Dark theme'}
              </button>
            </div>
          </div>

          <LandingPreview />
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-20 border-t border-[#E4E0D5] py-20 dark:border-[#262C29] sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Built for accurate day-to-day personal finance.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#4F5954] dark:text-[#AEB6B1]">
              Twelve focused modules built on one structured cloud database so totals match across your dashboard, accounts, budgets, and reports.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className={`rounded-2xl border border-[#E4E0D5] bg-white p-6 dark:border-[#2A302D] dark:bg-[#1D211F] ${f.span}`}
              >
                <h3 className="text-base font-semibold tracking-tight text-[#161A18] dark:text-[#F2F0EA]">
                  {f.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#525C57] dark:text-[#A5AEA9]">
                  {f.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-20 border-t border-[#E4E0D5] bg-[#FAF9F5] py-20 dark:border-[#262C29] dark:bg-[#191D1B] sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              How KwartaKo works
            </h2>
            <p className="mt-3 text-base text-[#4F5954] dark:text-[#AEB6B1]">
              Start from a clean workspace with zero cluttered sample numbers, and build a ledger you can trust.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <div key={s.num} className="border-t border-[#DCD7CA] pt-5 dark:border-[#2F3632]">
                <p className="font-mono text-sm font-medium text-[#0F6A4B] dark:text-[#3ECF9B]">{s.num}</p>
                <h3 className="mt-2 text-base font-semibold tracking-tight text-[#161A18] dark:text-[#F2F0EA]">
                  {s.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#525C57] dark:text-[#A5AEA9]">
                  {s.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* About */}
      <section id="about" className="scroll-mt-20 border-t border-[#E4E0D5] py-20 dark:border-[#262C29] sm:py-24">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-stretch gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="overflow-hidden rounded-2xl border border-[#E4E0D5] bg-[#EFECE4] dark:border-[#2A302D] dark:bg-[#1D211F] lg:col-span-5">
            <img
              src={ABOUT_DESK}
              alt="Minimalist oak and limestone desk with a linen notebook, brass pen, espresso cup, and eucalyptus stem"
              className="h-72 w-full object-cover lg:h-full"
            />
          </div>
          <div className="flex flex-col justify-center lg:col-span-7 lg:pl-6">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Clear separation between what is paid and what is planned.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#4B5550] dark:text-[#B0B8B3]">
              KwartaKo stores every amount as exact integer centavos inside Firebase Cloud Firestore, keeps every user&apos;s data strictly isolated behind authenticated security rules, and never treats browser cache as your primary database.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-[#58625D] dark:text-[#9DA6A1]">
              Shopee and TikTok Shop deliveries are tracked manually without connecting to unauthorized third-party scrapers, so order status updates stay completely under your control. You can also install KwartaKo directly from Chrome, Edge, or Safari as a Progressive Web App on Windows, Android, and iOS.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button onClick={() => onNavigate(user ? '/dashboard' : '/auth', user ? undefined : { query: 'mode=register' })}>
                {user ? 'Open your workspace' : 'Get started with KwartaKo'}
              </Button>
              <PWAInstallButton variant="secondary" showAlwaysGuide />
            </div>
          </div>
        </div>
      </section>

      {/* Quiet footer */}
      <footer className="border-t border-[#E4E0D5] bg-[#F2EFE7] py-10 dark:border-[#262C29] dark:bg-[#131615]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
              <BrandMark size="sm" className="!h-6 !w-6" />
              KwartaKo
            </div>
            <p className="text-xs text-[#5C6660] dark:text-[#8E9893]">
              Personal finance and manual delivery tracker · Installable web app (not a native App Store or Google Play app).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#4A534E] dark:text-[#A5AEA9]">
            <a href="#features" className="hover:text-[#161A18] dark:hover:text-[#F2F0EA]">Features</a>
            <a href="#how-it-works" className="hover:text-[#161A18] dark:hover:text-[#F2F0EA]">How it works</a>
            <a href="#about" className="hover:text-[#161A18] dark:hover:text-[#F2F0EA]">About</a>
            <button
              type="button"
              onClick={() => onNavigate(user ? '/dashboard' : '/auth', user ? undefined : { query: 'mode=login' })}
              className="hover:text-[#161A18] dark:hover:text-[#F2F0EA]"
            >
              {user ? 'Dashboard' : 'Sign in'}
            </button>
            <span className="text-[#727C77] dark:text-[#78827D]">© {new Date().getFullYear()} KwartaKo</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
