import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import type { AppRoute } from '../shared/types.ts';
import { LandingPreview } from '../components/LandingPreview.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button, Surface, ThemePickerCompact } from '../components/ui/Primitives.tsx';

interface LandingPageProps {
  onNavigate: (route: AppRoute, opts?: { query?: string; replace?: boolean; hash?: string }) => void;
}

const CAPABILITIES = [
  {
    num: '01',
    title: 'Unified ledger and receipts',
    body: 'Record income and expenses with separate paid and unpaid states, filter by daily, weekly, monthly, or custom ranges, and attach optional receipt images or PDFs.',
  },
  {
    num: '02',
    title: 'Accounts and internal transfers',
    body: 'Start with presets for BPI, GCash, GoTyme Bank, BDO, and MariBank or add custom accounts. Transfers move balances cleanly without inflating income or spend.',
  },
  {
    num: '03',
    title: 'Budgets and upcoming bills',
    body: 'Set weekly, monthly, or yearly category limits that track settled spending, and convert scheduled bills into paid ledger entries in a single step.',
  },
  {
    num: '04',
    title: 'Loans and repayment tracking',
    body: 'Keep borrowed and lent balances clear with scheduled or completed repayments and live remaining principal for every person or lender.',
  },
  {
    num: '05',
    title: 'Shopee and TikTok Shop parcels',
    body: 'Log orders manually from ordered through delivered with expected arrival dates and references—kept completely separate from your posted expense totals.',
  },
  {
    num: '06',
    title: 'Three themes, calculator, backups',
    body: 'Switch between Light, Dark, and Blue dark anytime, open the built-in calculator on any screen, and export or import full JSON backups and CSV files.',
  },
];

const STEPS = [
  {
    num: '01.',
    title: 'Enter your name',
    body: 'Pick how you want to be greeted and choose an avatar style. No email address, password, or third-party registration.',
  },
  {
    num: '02.',
    title: 'Add your accounts',
    body: 'Enter opening balances for your banks, e-wallets, and cash so your available and projected totals start accurate.',
  },
  {
    num: '03.',
    title: 'Track daily activity',
    body: 'Log entries, bills, transfers, loans, and parcels in seconds. Changes cache locally and sync automatically to Cloud Firestore.',
  },
  {
    num: '04.',
    title: 'Sync or back up anytime',
    body: 'Copy your private recovery key in Settings to open the same workspace on another device, or download a JSON backup.',
  },
];

export function LandingPage({ onNavigate }: LandingPageProps) {
  const { user, resolvedTheme, setThemePreference } = useAuthData();
  const primaryTarget: AppRoute = user ? '/dashboard' : '/welcome';
  const primaryLabel = user ? 'Open workspace' : 'Get Started';

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-kk-bg text-kk-ink">
      {/* Strict 3-zone frosted navigation bar */}
      <header className="kk-glass safe-top sticky top-0 z-30 border-b border-kk-border">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <a
            href="/?home=1"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 font-display text-[15px] font-medium tracking-[-0.015em] whitespace-nowrap shrink-0 text-kk-ink"
          >
            <BrandMark size="sm" />
            KwartaKo
          </a>

          <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
            {[
              { id: 'preview', label: 'Preview' },
              { id: 'features', label: 'Capabilities' },
              { id: 'how-it-works', label: 'How it works' },
              { id: 'privacy', label: 'Privacy' },
            ].map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollTo(item.id);
                }}
                className="text-[13px] font-medium whitespace-nowrap shrink-0 text-kk-muted transition-colors hover:text-kk-ink"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" onClick={() => onNavigate(primaryTarget)}>
              {primaryLabel}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Editorial luminous light-field hero */}
        <section className="kk-hero-field relative overflow-hidden border-b border-kk-border">
          <div className="kk-hero-grain pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="relative mx-auto flex max-w-[1200px] flex-col px-5 pb-14 pt-16 sm:px-8 sm:pb-20 sm:pt-24 lg:pt-28">
            <p className="font-mono text-xs tracking-tight text-kk-muted">
              01. Personal finance ledger
            </p>

            <h1 className="mt-6 max-w-[920px] font-display text-[clamp(2.55rem,5.6vw,4.75rem)] font-medium leading-[1.03] tracking-[-0.04em] text-kk-ink">
              A calmer way to keep every peso in place.
            </h1>

            <p className="mt-6 max-w-[540px] text-[15px] leading-[1.6] text-kk-muted sm:text-[17px]">
              Manage accounts, daily spending, upcoming bills, budgets, loans, and Shopee or TikTok Shop parcels in one private workspace—no passwords or registration required.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button size="lg" onClick={() => onNavigate(primaryTarget)} className="px-6">
                  {primaryLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <a
                  href="#preview"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollTo('preview');
                  }}
                  className="inline-flex h-11 items-center gap-1.5 rounded-[12px] px-4 text-sm font-medium text-kk-ink-2 transition-colors hover:bg-kk-surface-2 hover:text-kk-ink"
                >
                  Explore preview
                  <ArrowUpRight className="h-4 w-4 text-kk-muted" aria-hidden="true" />
                </a>
              </div>

              <ThemePickerCompact
                resolvedTheme={resolvedTheme}
                onChange={(next) => void setThemePreference(next)}
              />
            </div>

            <div className="mt-14 hidden items-center justify-between border-t border-kk-border/70 pt-4 font-mono text-[11px] text-kk-muted-2 sm:flex">
              <span>01. Overview</span>
              <span>(Scroll)</span>
            </div>
          </div>
        </section>

        {/* Interactive live preview */}
        <section id="preview" className="scroll-mt-16 border-b border-kk-border py-16 sm:py-24">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
            <div className="mb-10 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="font-mono text-xs text-kk-muted">Interactive preview</p>
                <h2 className="mt-2 font-display text-2xl font-medium tracking-[-0.025em] text-kk-ink sm:text-[34px]">
                  Desktop clarity, pocket discipline.
                </h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-kk-muted">
                Every figure below is computed live with the same reconciliation engine that powers your workspace.
              </p>
            </div>
            <LandingPreview />
          </div>
        </section>

        {/* Capabilities — editorial hairline-ruled layout */}
        <section id="features" className="scroll-mt-16 border-b border-kk-border py-16 sm:py-24">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <p className="font-mono text-xs text-kk-muted">02. Capabilities</p>
                <h2 className="mt-2 font-display text-2xl font-medium leading-[1.15] tracking-[-0.025em] text-kk-ink sm:text-[34px]">
                  Everything essential, nothing noisy.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-kk-muted">
                  Designed like a quiet personal instrument. Paid entries update your available balance; unpaid items and upcoming bills shape your projected total without double-counting.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-x-8 gap-y-0 sm:grid-cols-2 lg:col-span-8">
                {CAPABILITIES.map((cap) => (
                  <div key={cap.num} className="border-t border-kk-border py-6">
                    <p className="font-mono text-[11px] text-kk-muted-2">{cap.num}</p>
                    <h3 className="mt-2 font-display text-base font-medium text-kk-ink">
                      {cap.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-kk-muted">
                      {cap.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-16 border-b border-kk-border py-16 sm:py-24">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
            <p className="font-mono text-xs text-kk-muted">03. How it works</p>
            <h2 className="mt-2 max-w-xl font-display text-2xl font-medium leading-[1.15] tracking-[-0.025em] text-kk-ink sm:text-[34px]">
              Ready in less than a minute.
            </h2>

            <div className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step) => (
                <div key={step.num} className="border-t border-kk-border pt-5">
                  <p className="font-mono text-xs font-medium text-kk-accent-ink">{step.num}</p>
                  <h3 className="mt-3 font-display text-base font-medium text-kk-ink">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-kk-muted">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Privacy & storage */}
        <section id="privacy" className="scroll-mt-16 border-b border-kk-border py-16 sm:py-24">
          <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-6">
              <p className="font-mono text-xs text-kk-muted">04. Privacy &amp; storage</p>
              <h2 className="mt-2 font-display text-2xl font-medium leading-[1.15] tracking-[-0.025em] text-kk-ink sm:text-[34px]">
                Private workspaces, even when two people share a name.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-kk-muted">
                Every new workspace gets its own unique, randomly generated 256-bit identifier—never your display name. You can change how your name appears or create multiple workspaces in the same browser without mixing or overwriting records.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-kk-muted">
                Your entries sync through Firebase Cloud Firestore on free-tier infrastructure and are cached locally in your browser with IndexedDB so KwartaKo stays responsive when your connection drops. Keep a copy of your recovery key from Settings to restore the same workspace on another phone or computer.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button onClick={() => onNavigate(primaryTarget)}>
                  {primaryLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <PWAInstallButton variant="secondary" showAlwaysGuide />
              </div>
            </div>

            <div className="lg:col-span-6">
              <Surface padding="lg">
                <p className="text-xs font-medium text-kk-muted">Architecture summary</p>
                <dl className="mt-4 divide-y divide-kk-divider text-sm">
                  {[
                    { k: 'Workspace identity', v: 'Unique random 256-bit ID per workspace' },
                    { k: 'Personal info collected', v: 'Display name only — no email or password' },
                    { k: 'Cloud database', v: 'Firebase Cloud Firestore (free tier)' },
                    { k: 'Offline resilience', v: 'Local IndexedDB cache + queued sync' },
                    { k: 'Cross-device restore', v: 'Optional private recovery key (Settings)' },
                    { k: 'Portability', v: 'Full JSON export / import and CSV files' },
                    { k: 'Installable app', v: 'Progressive Web App (iOS, Android, desktop)' },
                  ].map((row) => (
                    <div key={row.k} className="flex flex-col justify-between gap-1 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                      <dt className="text-kk-muted">{row.k}</dt>
                      <dd className="font-medium text-kk-ink sm:text-right">{row.v}</dd>
                    </div>
                  ))}
                </dl>
              </Surface>
            </div>
          </div>
        </section>

        {/* Quiet closing band */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-5 sm:flex-row sm:items-end sm:px-8">
            <div>
              <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-kk-ink sm:text-[36px]">
                Your money, your way.
              </h2>
              <p className="mt-2 text-sm text-kk-muted">
                Start fresh with just your name and stay in control from day one.
              </p>
            </div>
            <Button size="lg" onClick={() => onNavigate(primaryTarget)} className="px-6">
              {primaryLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-kk-border py-8">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-4 px-5 text-xs text-kk-muted sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-center gap-2 font-medium text-kk-ink">
            <BrandMark size="sm" className="h-6 w-6" />
            KwartaKo
          </div>
          <div className="flex flex-wrap items-center gap-5">
            {['preview', 'features', 'how-it-works', 'privacy'].map((id) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollTo(id);
                }}
                className="capitalize transition-colors hover:text-kk-ink"
              >
                {id.replace(/-/g, ' ')}
              </a>
            ))}
          </div>
          <p>© {new Date().getFullYear()} KwartaKo</p>
        </div>
      </footer>
    </div>
  );
}
