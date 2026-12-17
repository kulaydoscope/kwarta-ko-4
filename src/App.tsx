import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthDataProvider, useAuthData } from './context/AuthDataContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { isProtectedRoute, useRouter } from './hooks/useRouter.ts';
import type { AttachmentMeta, Transaction, TransactionKind } from './shared/types.ts';
import { AppShell } from './components/AppShell.tsx';
import { TransactionModal } from './components/TransactionModal.tsx';
import { AttachmentViewerModal } from './components/ui/AttachmentField.tsx';
import { BrandMark } from './components/ui/BrandMark.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { Button, SkeletonBlock } from './components/ui/Primitives.tsx';
import { AccountsPage } from './pages/AccountsPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { BudgetsPage } from './pages/BudgetsPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { DeliveriesPage } from './pages/DeliveriesPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { LoansPage } from './pages/LoansPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { TransactionsPage } from './pages/TransactionsPage.tsx';
import { TransfersPage } from './pages/TransfersPage.tsx';
import { UpcomingPage } from './pages/UpcomingPage.tsx';

function AppRouter() {
  const { authReady, user, data, loadingData, syncError, refreshAll, logout } = useAuthData();
  const { route, search, navigate } = useRouter();

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txDefaultKind, setTxDefaultKind] = useState<TransactionKind>('expense');
  const [txLockKind, setTxLockKind] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentMeta | null>(null);

  const openAddTransaction = useCallback((kind: TransactionKind = 'expense', lockKind = false) => {
    setEditingTx(null);
    setTxDefaultKind(kind);
    setTxLockKind(lockKind);
    setTxModalOpen(true);
  }, []);

  const openEditTransaction = useCallback((tx: Transaction) => {
    setEditingTx(tx);
    setTxDefaultKind(tx.kind);
    setTxLockKind(false);
    setTxModalOpen(true);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (isProtectedRoute(route) && !user) {
      navigate('/auth', { query: 'mode=login', replace: true });
    } else if (route === '/auth' && user) {
      navigate('/dashboard', { replace: true });
    }
  }, [authReady, user, route, navigate]);

  // Clear modals when signing out
  useEffect(() => {
    if (!user) {
      setTxModalOpen(false);
      setEditingTx(null);
      setPreviewAttachment(null);
    }
  }, [user]);

  if (!authReady) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#F6F4EE] text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
        <div className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <BrandMark size="md" />
          KwartaKo
        </div>
        <Loader2 className="h-5 w-5 animate-spin text-[#0F6A4B] dark:text-[#3ECF9B]" aria-label="Loading KwartaKo" />
      </div>
    );
  }

  if (route === '/') {
    return <LandingPage onNavigate={navigate} />;
  }

  if (route === '/auth') {
    if (user) return null;
    return <AuthPage search={search} onNavigate={navigate} />;
  }

  if (!user) {
    return null;
  }

  return (
    <>
      <AppShell
        route={route}
        onNavigate={(next) => navigate(next)}
        onQuickAddTransaction={() => openAddTransaction('expense', false)}
      >
        {!data ? (
          loadingData ? (
            <div className="space-y-4">
              <SkeletonBlock className="h-10 w-56" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <SkeletonBlock className="h-28" />
                <SkeletonBlock className="h-28" />
                <SkeletonBlock className="h-28" />
                <SkeletonBlock className="h-28" />
              </div>
              <SkeletonBlock className="h-72" />
            </div>
          ) : (
            <div className="mx-auto mt-12 max-w-md rounded-2xl border border-[#E4E0D5] bg-white p-6 text-center dark:border-[#2B312E] dark:bg-[#1D211F]">
              <h1 className="text-lg font-semibold">Unable to load your workspace</h1>
              <p className="mt-2 text-sm text-[#5C6660] dark:text-[#9DA6A1]">
                {syncError ?? 'Check your connection and retry. Your saved records remain intact on the server.'}
              </p>
              <div className="mt-5 flex justify-center gap-2.5">
                <Button onClick={() => void refreshAll()}>Retry</Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void logout().then(() => navigate('/'));
                  }}
                >
                  Sign out
                </Button>
              </div>
            </div>
          )
        ) : (
          <>
            {route === '/dashboard' && (
              <DashboardPage
                onNavigate={(next) => navigate(next)}
                onAddTransaction={(kind) => openAddTransaction(kind, false)}
                onEditTransaction={openEditTransaction}
                onPreviewAttachment={setPreviewAttachment}
              />
            )}
            {route === '/transactions' && (
              <TransactionsPage
                mode="all"
                onAddTransaction={openAddTransaction}
                onEditTransaction={openEditTransaction}
                onPreviewAttachment={setPreviewAttachment}
              />
            )}
            {route === '/income' && (
              <TransactionsPage
                mode="income"
                onAddTransaction={openAddTransaction}
                onEditTransaction={openEditTransaction}
                onPreviewAttachment={setPreviewAttachment}
              />
            )}
            {route === '/expenses' && (
              <TransactionsPage
                mode="expenses"
                onAddTransaction={openAddTransaction}
                onEditTransaction={openEditTransaction}
                onPreviewAttachment={setPreviewAttachment}
              />
            )}
            {route === '/transfers' && <TransfersPage />}
            {route === '/upcoming' && <UpcomingPage onEditTransaction={openEditTransaction} />}
            {route === '/budgets' && <BudgetsPage />}
            {route === '/reports' && <ReportsPage />}
            {route === '/deliveries' && <DeliveriesPage onPreviewAttachment={setPreviewAttachment} />}
            {route === '/accounts' && <AccountsPage />}
            {route === '/loans' && <LoansPage />}
            {route === '/settings' && <SettingsPage onNavigate={(next) => navigate(next)} />}
          </>
        )}
      </AppShell>

      <TransactionModal
        open={txModalOpen}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
        }}
        initialTransaction={editingTx}
        defaultKind={txDefaultKind}
        lockKind={txLockKind}
        onPreviewAttachment={setPreviewAttachment}
      />

      <AttachmentViewerModal attachment={previewAttachment} onClose={() => setPreviewAttachment(null)} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthDataProvider>
          <AppRouter />
        </AuthDataProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
