import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { ApiError, apiRequest, createIdempotencyKey } from '../lib/api.ts';
import { firebaseAuth, signInWithGooglePopup, signOutFirebase } from '../lib/firebase.ts';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';
import { useToast } from './ToastContext.tsx';
import type {
  Account,
  BootstrapData,
  Budget,
  Category,
  CurrencyCode,
  DateFormatPattern,
  Delivery,
  Loan,
  LoanRepayment,
  SyncStatus,
  ThemePreference,
  Transaction,
  Transfer,
  UpcomingExpense,
  UserProfile,
} from '../shared/types.ts';

function applyThemeToDom(pref: ThemePreference) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = pref === 'dark' || (pref === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
  try {
    // UI appearance preference only — never stores auth tokens or financial data.
    localStorage.setItem('kwartako_theme', pref);
  } catch {
    // Ignore restricted storage.
  }
}

function getInitialTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem('kwartako_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Ignore restricted storage.
  }
  return 'system';
}

interface AuthDataContextValue {
  authReady: boolean;
  user: UserProfile | null;
  data: BootstrapData | null;
  loadingData: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  isOnline: boolean;
  theme: ThemePreference;
  resolvedDark: boolean;
  setThemePreference: (pref: ThemePreference) => Promise<void>;

  // Auth actions
  loginWithGoogle: () => Promise<void>;
  registerWithEmail: (input: { displayName: string; email: string; password: string }) => Promise<void>;
  loginWithEmail: (input: { email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  logoutAllSessions: () => Promise<void>;
  updateProfile: (input: {
    displayName?: string;
    currencyCode?: CurrencyCode;
    dateFormat?: DateFormatPattern;
    theme?: ThemePreference;
  }) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;

  // Sync
  refreshAll: (opts?: { silent?: boolean }) => Promise<void>;

  // Entities — all resolve only after remote PostgreSQL confirms persistence
  createAccount: (input: Omit<Account, 'id' | 'isArchived' | 'version' | 'createdAt' | 'updatedAt'>, key?: string) => Promise<Account>;
  updateAccount: (id: string, input: Partial<Account> & { expectedVersion?: number }) => Promise<Account>;
  deleteAccount: (id: string, archive?: boolean) => Promise<void>;

  createCategory: (input: { name: string; kind: Category['kind']; color: string; icon: string }, key?: string) => Promise<Category>;
  updateCategory: (id: string, input: Partial<Category> & { expectedVersion?: number }) => Promise<Category>;
  deleteCategory: (id: string, opts?: { archive?: boolean; reassignTo?: string }) => Promise<void>;

  createTransaction: (
    input: {
      kind: Transaction['kind'];
      amountCentavos: number;
      title: string;
      categoryId: string | null;
      accountId: string | null;
      transactionDate: string;
      paymentStatus: Transaction['paymentStatus'];
      notes: string;
      attachmentId: string | null;
    },
    key?: string,
  ) => Promise<Transaction>;
  updateTransaction: (
    id: string,
    input: Partial<Omit<Transaction, 'id' | 'attachment' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
  ) => Promise<Transaction>;
  deleteTransaction: (id: string) => Promise<void>;

  createTransfer: (
    input: { fromAccountId: string; toAccountId: string; amountCentavos: number; transferDate: string; notes: string },
    key?: string,
  ) => Promise<Transfer>;
  updateTransfer: (
    id: string,
    input: Partial<Omit<Transfer, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
  ) => Promise<Transfer>;
  deleteTransfer: (id: string) => Promise<void>;

  createUpcoming: (
    input: { description: string; amountCentavos: number; categoryId: string | null; accountId: string | null; dueDate: string; notes: string },
    key?: string,
  ) => Promise<UpcomingExpense>;
  updateUpcoming: (
    id: string,
    input: Partial<Omit<UpcomingExpense, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
  ) => Promise<UpcomingExpense>;
  markUpcomingPaid: (
    id: string,
    input: { accountId: string; paidDate: string; amountCentavos?: number; notes?: string; expectedVersion?: number },
  ) => Promise<{ upcomingExpense: UpcomingExpense; transaction: Transaction }>;
  deleteUpcoming: (id: string) => Promise<void>;

  createBudget: (input: { categoryId: string; amountCentavos: number; period: Budget['period']; notes: string }, key?: string) => Promise<Budget>;
  updateBudget: (id: string, input: Partial<Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number }) => Promise<Budget>;
  deleteBudget: (id: string) => Promise<void>;

  createLoan: (
    input: { direction: Loan['direction']; counterparty: string; principalCentavos: number; startDate: string; dueDate: string | null; notes: string },
    key?: string,
  ) => Promise<Loan>;
  updateLoan: (id: string, input: Partial<Omit<Loan, 'id' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number }) => Promise<Loan>;
  deleteLoan: (id: string) => Promise<void>;

  createRepayment: (
    loanId: string,
    input: { amountCentavos: number; repaymentDate: string; status: LoanRepayment['status']; accountId: string | null; notes: string },
  ) => Promise<LoanRepayment>;
  updateRepayment: (id: string, input: { status: LoanRepayment['status']; repaymentDate?: string; notes?: string }) => Promise<LoanRepayment>;
  deleteRepayment: (id: string) => Promise<void>;

  createDelivery: (
    input: {
      platform: Delivery['platform'];
      productName: string;
      orderRef: string;
      orderDate: string;
      expectedArrivalDate: string | null;
      actualArrivalDate: string | null;
      amountCentavos: number;
      status: Delivery['status'];
      notes: string;
      attachmentId: string | null;
    },
    key?: string,
  ) => Promise<Delivery>;
  updateDelivery: (
    id: string,
    input: Partial<Omit<Delivery, 'id' | 'attachment' | 'createdAt' | 'updatedAt'>> & { expectedVersion?: number },
  ) => Promise<Delivery>;
  deleteDelivery: (id: string) => Promise<void>;
}

const AuthDataContext = createContext<AuthDataContextValue | null>(null);

export function AuthDataProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useToast();
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(getInitialTheme);
  const [resolvedDark, setResolvedDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );

  const syncVersionRef = useRef<number>(0);
  const activeUserIdRef = useRef<string | null>(null);
  const authProviderRef = useRef<'google' | 'password' | null>(null);
  const isFetchingRef = useRef<boolean>(false);

  // Sync theme to DOM and listen to OS theme changes when set to 'system'
  useEffect(() => {
    applyThemeToDom(theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const updateResolved = () => {
      applyThemeToDom(theme);
      setResolvedDark(document.documentElement.classList.contains('dark'));
    };
    updateResolved();
    mq.addEventListener('change', updateResolved);
    return () => mq.removeEventListener('change', updateResolved);
  }, [theme]);

  useEffect(() => {
    if (!isOnline && user) {
      setSyncStatus('offline');
    }
  }, [isOnline, user]);

  const clearSessionState = useCallback(() => {
    activeUserIdRef.current = null;
    authProviderRef.current = null;
    syncVersionRef.current = 0;
    setUser(null);
    setData(null);
    setSyncStatus('idle');
    setSyncError(null);
    setLastSyncedAt(null);
  }, []);

  const loadBootstrap = useCallback(
    async (opts?: { silent?: boolean; clearOnUnauthorized?: boolean }) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      if (!opts?.silent && !data) {
        setLoadingData(true);
      }
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);

      try {
        const snapshot = await apiRequest<BootstrapData>('/api/bootstrap', { method: 'GET' });
        // Always prevent cross-user state leakage
        activeUserIdRef.current = snapshot.user.id;
        authProviderRef.current = snapshot.user.authProvider;
        syncVersionRef.current = snapshot.syncVersion;
        setUser(snapshot.user);
        setData(snapshot);
        setTheme(snapshot.user.theme);
        setSyncStatus('synced');
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          if (opts?.clearOnUnauthorized !== false) {
            clearSessionState();
          }
          return;
        }
        // CRITICAL: Never wipe existing records on transient network/DB errors!
        const msg = err instanceof Error ? err.message : 'Unable to sync with the database.';
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        setSyncError(msg);
        if (!opts?.silent) {
          pushToast('error', msg);
        }
      } finally {
        isFetchingRef.current = false;
        setLoadingData(false);
      }
    },
    [clearSessionState, data, pushToast],
  );

  // Initial auth bootstrap (waits for Firebase Auth persistence, then checks backend session/token)
  useEffect(() => {
    let mounted = true;

    const init = async () => {
      await firebaseAuth.authStateReady();
      if (!mounted) return;
      try {
        const snapshot = await apiRequest<BootstrapData>('/api/bootstrap', { method: 'GET' });
        if (!mounted) return;
        activeUserIdRef.current = snapshot.user.id;
        authProviderRef.current = snapshot.user.authProvider;
        syncVersionRef.current = snapshot.syncVersion;
        setUser(snapshot.user);
        setData(snapshot);
        setTheme(snapshot.user.theme);
        setSyncStatus('synced');
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          clearSessionState();
        } else if (err instanceof ApiError && err.status === 409) {
          await signOutFirebase();
          clearSessionState();
          pushToast('error', err.message);
        } else {
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
          setSyncError(err instanceof Error ? err.message : 'Unable to reach server.');
        }
      } finally {
        if (mounted) setAuthReady(true);
      }
    };

    void init();

    const unsubscribe = onAuthStateChanged(firebaseAuth, (fbUser) => {
      // If a Google-authenticated user signs out in another tab, clear state immediately.
      if (!fbUser && authProviderRef.current === 'google') {
        clearSessionState();
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lightweight cross-device sync check (1-integer syncVersion comparison)
  const checkForUpdates = useCallback(async () => {
    if (!activeUserIdRef.current || !navigator.onLine || document.visibilityState === 'hidden') return;
    try {
      const status = await apiRequest<{ syncVersion: number }>('/api/sync/status', { method: 'GET' });
      if (status.syncVersion > syncVersionRef.current) {
        await loadBootstrap({ silent: true });
      } else {
        setSyncStatus('synced');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearSessionState();
      } else {
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
      }
    }
  }, [clearSessionState, loadBootstrap]);

  // Real-time SSE (for cookie sessions) + visibility-gated version checks + focus/online sync
  useEffect(() => {
    if (!user) return;

    let es: EventSource | null = null;
    if (user.authProvider === 'password' && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource('/api/sync/events');
        es.addEventListener('sync', (event) => {
          try {
            const payload = JSON.parse((event as MessageEvent).data) as { syncVersion?: number };
            if (typeof payload.syncVersion === 'number' && payload.syncVersion > syncVersionRef.current) {
              void loadBootstrap({ silent: true });
            }
          } catch {
            // Ignore malformed keepalive.
          }
        });
      } catch {
        es = null;
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void checkForUpdates();
      }
    }, 25000);

    const onFocus = () => void checkForUpdates();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void checkForUpdates();
    };
    const onOnline = () => void checkForUpdates();

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      es?.close();
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [checkForUpdates, loadBootstrap, user]);

  // Helper to wrap mutations with conflict handling and sync version updates
  const runMutation = useCallback(
    async <T extends { syncVersion?: number }>(fn: () => Promise<T>): Promise<T> => {
      setSyncStatus('syncing');
      try {
        const result = await fn();
        if (typeof result.syncVersion === 'number') {
          syncVersionRef.current = Math.max(syncVersionRef.current, result.syncVersion);
        }
        setSyncStatus('synced');
        setSyncError(null);
        setLastSyncedAt(new Date().toISOString());
        return result;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === 'CONFLICT') {
          void loadBootstrap({ silent: true });
          setSyncStatus('synced');
        } else if (err instanceof ApiError && err.isNetworkError) {
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
        } else if (err instanceof ApiError && err.status === 401) {
          clearSessionState();
        } else {
          setSyncStatus(navigator.onLine ? 'synced' : 'offline');
        }
        throw err;
      }
    },
    [clearSessionState, loadBootstrap],
  );

  // --- Auth actions ---
  const loginWithGoogle = useCallback(async () => {
    // Clear any stale password session cookie before switching accounts
    await apiRequest('/api/auth/logout', { method: 'POST', skipAuthHeader: true }).catch(() => {});
    clearSessionState();
    await signInWithGooglePopup();
    const snapshot = await apiRequest<BootstrapData>('/api/bootstrap', { method: 'GET' });
    activeUserIdRef.current = snapshot.user.id;
    authProviderRef.current = snapshot.user.authProvider;
    syncVersionRef.current = snapshot.syncVersion;
    setUser(snapshot.user);
    setData(snapshot);
    setTheme(snapshot.user.theme);
    setSyncStatus('synced');
    setLastSyncedAt(new Date().toISOString());
  }, [clearSessionState]);

  const registerWithEmail = useCallback(
    async (input: { displayName: string; email: string; password: string }) => {
      await signOutFirebase().catch(() => {});
      clearSessionState();
      await apiRequest('/api/auth/register', { method: 'POST', body: input, skipAuthHeader: true });
      const snapshot = await apiRequest<BootstrapData>('/api/bootstrap', { method: 'GET', skipAuthHeader: true });
      activeUserIdRef.current = snapshot.user.id;
      authProviderRef.current = snapshot.user.authProvider;
      syncVersionRef.current = snapshot.syncVersion;
      setUser(snapshot.user);
      setData(snapshot);
      setTheme(snapshot.user.theme);
      setSyncStatus('synced');
      setLastSyncedAt(new Date().toISOString());
    },
    [clearSessionState],
  );

  const loginWithEmail = useCallback(
    async (input: { email: string; password: string }) => {
      await signOutFirebase().catch(() => {});
      clearSessionState();
      await apiRequest('/api/auth/login', { method: 'POST', body: input, skipAuthHeader: true });
      const snapshot = await apiRequest<BootstrapData>('/api/bootstrap', { method: 'GET', skipAuthHeader: true });
      activeUserIdRef.current = snapshot.user.id;
      authProviderRef.current = snapshot.user.authProvider;
      syncVersionRef.current = snapshot.syncVersion;
      setUser(snapshot.user);
      setData(snapshot);
      setTheme(snapshot.user.theme);
      setSyncStatus('synced');
      setLastSyncedAt(new Date().toISOString());
    },
    [clearSessionState],
  );

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST', skipAuthHeader: true }).catch(() => {});
    await signOutFirebase().catch(() => {});
    clearSessionState();
  }, [clearSessionState]);

  const logoutAllSessions = useCallback(async () => {
    await apiRequest('/api/auth/logout-all', { method: 'POST' });
    await signOutFirebase().catch(() => {});
    clearSessionState();
  }, [clearSessionState]);

  const updateProfile = useCallback(
    async (input: {
      displayName?: string;
      currencyCode?: CurrencyCode;
      dateFormat?: DateFormatPattern;
      theme?: ThemePreference;
    }) => {
      const res = await runMutation(() =>
        apiRequest<{ user: UserProfile; syncVersion: number }>('/api/auth/profile', {
          method: 'PATCH',
          body: input,
        }),
      );
      setUser(res.user);
      setData((prev) => (prev ? { ...prev, user: res.user, syncVersion: res.syncVersion } : prev));
      if (input.theme) setTheme(input.theme);
    },
    [runMutation],
  );

  const setThemePreference = useCallback(
    async (pref: ThemePreference) => {
      setTheme(pref);
      if (user) {
        try {
          await updateProfile({ theme: pref });
        } catch (err) {
          pushToast('error', err instanceof Error ? err.message : 'Could not save theme preference.');
        }
      }
    },
    [pushToast, updateProfile, user],
  );

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  }, []);

  const refreshAll = useCallback(
    async (opts?: { silent?: boolean }) => {
      await loadBootstrap({ silent: opts?.silent });
    },
    [loadBootstrap],
  );

  // --- Accounts ---
  const createAccount = useCallback<AuthDataContextValue['createAccount']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ account: Account; syncVersion: number }>('/api/accounts', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              accounts: [...prev.accounts.filter((a) => a.id !== res.account.id), res.account],
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.account;
    },
    [runMutation],
  );

  const updateAccount = useCallback<AuthDataContextValue['updateAccount']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ account: Account; syncVersion: number }>(`/api/accounts/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              accounts: prev.accounts.map((a) => (a.id === id ? res.account : a)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.account;
    },
    [runMutation],
  );

  const deleteAccount = useCallback<AuthDataContextValue['deleteAccount']>(
    async (id, archive) => {
      const qs = archive ? '?archive=true' : '';
      const res = await runMutation(() =>
        apiRequest<{ deleted?: boolean; archived?: boolean; account?: Account; syncVersion: number }>(
          `/api/accounts/${id}${qs}`,
          { method: 'DELETE' },
        ),
      );
      setData((prev) => {
        if (!prev) return prev;
        if (res.archived && res.account) {
          return {
            ...prev,
            accounts: prev.accounts.map((a) => (a.id === id ? res.account! : a)),
            syncVersion: res.syncVersion,
          };
        }
        return {
          ...prev,
          accounts: prev.accounts.filter((a) => a.id !== id),
          syncVersion: res.syncVersion,
        };
      });
    },
    [runMutation],
  );

  // --- Categories ---
  const createCategory = useCallback<AuthDataContextValue['createCategory']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ category: Category; syncVersion: number }>('/api/categories', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              categories: [...prev.categories.filter((c) => c.id !== res.category.id), res.category].sort((a, b) =>
                a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind.localeCompare(b.kind),
              ),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.category;
    },
    [runMutation],
  );

  const updateCategory = useCallback<AuthDataContextValue['updateCategory']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ category: Category; syncVersion: number }>(`/api/categories/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              categories: prev.categories.map((c) => (c.id === id ? res.category : c)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.category;
    },
    [runMutation],
  );

  const deleteCategory = useCallback<AuthDataContextValue['deleteCategory']>(
    async (id, opts) => {
      const params = new URLSearchParams();
      if (opts?.archive) params.set('archive', 'true');
      if (opts?.reassignTo) params.set('reassignTo', opts.reassignTo);
      const qs = params.toString() ? `?${params.toString()}` : '';
      await runMutation(() => apiRequest<{ syncVersion: number }>(`/api/categories/${id}${qs}`, { method: 'DELETE' }));
      await loadBootstrap({ silent: true });
    },
    [loadBootstrap, runMutation],
  );

  // --- Transactions ---
  const createTransaction = useCallback<AuthDataContextValue['createTransaction']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ transaction: Transaction; syncVersion: number }>('/api/transactions', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              transactions: [res.transaction, ...prev.transactions.filter((t) => t.id !== res.transaction.id)].sort((a, b) =>
                b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt),
              ),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.transaction;
    },
    [runMutation],
  );

  const updateTransaction = useCallback<AuthDataContextValue['updateTransaction']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ transaction: Transaction; syncVersion: number }>(`/api/transactions/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              transactions: prev.transactions
                .map((t) => (t.id === id ? res.transaction : t))
                .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.transaction;
    },
    [runMutation],
  );

  const deleteTransaction = useCallback<AuthDataContextValue['deleteTransaction']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ deleted: boolean; reopenedUpcomingId?: string | null; syncVersion: number }>(
          `/api/transactions/${id}`,
          { method: 'DELETE' },
        ),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              transactions: prev.transactions.filter((t) => t.id !== id),
              upcomingExpenses: res.reopenedUpcomingId
                ? prev.upcomingExpenses.map((u) =>
                    u.id === res.reopenedUpcomingId ? { ...u, status: 'upcoming', paidTransactionId: null, paidAt: null } : u,
                  )
                : prev.upcomingExpenses,
              syncVersion: res.syncVersion,
            }
          : prev,
      );
    },
    [runMutation],
  );

  // --- Transfers ---
  const createTransfer = useCallback<AuthDataContextValue['createTransfer']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ transfer: Transfer; syncVersion: number }>('/api/transfers', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              transfers: [res.transfer, ...prev.transfers.filter((t) => t.id !== res.transfer.id)].sort((a, b) =>
                b.transferDate.localeCompare(a.transferDate) || b.createdAt.localeCompare(a.createdAt),
              ),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.transfer;
    },
    [runMutation],
  );

  const updateTransfer = useCallback<AuthDataContextValue['updateTransfer']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ transfer: Transfer; syncVersion: number }>(`/api/transfers/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              transfers: prev.transfers.map((t) => (t.id === id ? res.transfer : t)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.transfer;
    },
    [runMutation],
  );

  const deleteTransfer = useCallback<AuthDataContextValue['deleteTransfer']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ syncVersion: number }>(`/api/transfers/${id}`, { method: 'DELETE' }),
      );
      setData((prev) =>
        prev
          ? { ...prev, transfers: prev.transfers.filter((t) => t.id !== id), syncVersion: res.syncVersion }
          : prev,
      );
    },
    [runMutation],
  );

  // --- Upcoming Expenses ---
  const createUpcoming = useCallback<AuthDataContextValue['createUpcoming']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ upcomingExpense: UpcomingExpense; syncVersion: number }>('/api/upcoming', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              upcomingExpenses: [...prev.upcomingExpenses.filter((u) => u.id !== res.upcomingExpense.id), res.upcomingExpense].sort((a, b) =>
                a.dueDate.localeCompare(b.dueDate),
              ),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.upcomingExpense;
    },
    [runMutation],
  );

  const updateUpcoming = useCallback<AuthDataContextValue['updateUpcoming']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ upcomingExpense: UpcomingExpense; syncVersion: number }>(`/api/upcoming/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              upcomingExpenses: prev.upcomingExpenses
                .map((u) => (u.id === id ? res.upcomingExpense : u))
                .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.upcomingExpense;
    },
    [runMutation],
  );

  const markUpcomingPaid = useCallback<AuthDataContextValue['markUpcomingPaid']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ upcomingExpense: UpcomingExpense; transaction: Transaction; syncVersion: number }>(
          `/api/upcoming/${id}/pay`,
          { method: 'POST', body: input },
        ),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              upcomingExpenses: prev.upcomingExpenses.map((u) => (u.id === id ? res.upcomingExpense : u)),
              transactions: [res.transaction, ...prev.transactions].sort((a, b) =>
                b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt),
              ),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return { upcomingExpense: res.upcomingExpense, transaction: res.transaction };
    },
    [runMutation],
  );

  const deleteUpcoming = useCallback<AuthDataContextValue['deleteUpcoming']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ syncVersion: number }>(`/api/upcoming/${id}`, { method: 'DELETE' }),
      );
      setData((prev) =>
        prev
          ? { ...prev, upcomingExpenses: prev.upcomingExpenses.filter((u) => u.id !== id), syncVersion: res.syncVersion }
          : prev,
      );
    },
    [runMutation],
  );

  // --- Budgets ---
  const createBudget = useCallback<AuthDataContextValue['createBudget']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ budget: Budget; syncVersion: number }>('/api/budgets', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? { ...prev, budgets: [...prev.budgets.filter((b) => b.id !== res.budget.id), res.budget], syncVersion: res.syncVersion }
          : prev,
      );
      return res.budget;
    },
    [runMutation],
  );

  const updateBudget = useCallback<AuthDataContextValue['updateBudget']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ budget: Budget; syncVersion: number }>(`/api/budgets/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? { ...prev, budgets: prev.budgets.map((b) => (b.id === id ? res.budget : b)), syncVersion: res.syncVersion }
          : prev,
      );
      return res.budget;
    },
    [runMutation],
  );

  const deleteBudget = useCallback<AuthDataContextValue['deleteBudget']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ syncVersion: number }>(`/api/budgets/${id}`, { method: 'DELETE' }),
      );
      setData((prev) =>
        prev
          ? { ...prev, budgets: prev.budgets.filter((b) => b.id !== id), syncVersion: res.syncVersion }
          : prev,
      );
    },
    [runMutation],
  );

  // --- Loans & Repayments ---
  const createLoan = useCallback<AuthDataContextValue['createLoan']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ loan: Loan; syncVersion: number }>('/api/loans', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? { ...prev, loans: [res.loan, ...prev.loans.filter((l) => l.id !== res.loan.id)], syncVersion: res.syncVersion }
          : prev,
      );
      return res.loan;
    },
    [runMutation],
  );

  const updateLoan = useCallback<AuthDataContextValue['updateLoan']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ loan: Loan; syncVersion: number }>(`/api/loans/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? { ...prev, loans: prev.loans.map((l) => (l.id === id ? res.loan : l)), syncVersion: res.syncVersion }
          : prev,
      );
      return res.loan;
    },
    [runMutation],
  );

  const deleteLoan = useCallback<AuthDataContextValue['deleteLoan']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ syncVersion: number }>(`/api/loans/${id}`, { method: 'DELETE' }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              loans: prev.loans.filter((l) => l.id !== id),
              loanRepayments: prev.loanRepayments.filter((r) => r.loanId !== id),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
    },
    [runMutation],
  );

  const createRepayment = useCallback<AuthDataContextValue['createRepayment']>(
    async (loanId, input) => {
      const res = await runMutation(() =>
        apiRequest<{ repayment: LoanRepayment; loan: Loan; syncVersion: number }>(`/api/loans/${loanId}/repayments`, {
          method: 'POST',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              loanRepayments: [res.repayment, ...prev.loanRepayments],
              loans: prev.loans.map((l) => (l.id === loanId ? res.loan : l)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.repayment;
    },
    [runMutation],
  );

  const updateRepayment = useCallback<AuthDataContextValue['updateRepayment']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ repayment: LoanRepayment; loan: Loan | null; syncVersion: number }>(`/api/repayments/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              loanRepayments: prev.loanRepayments.map((r) => (r.id === id ? res.repayment : r)),
              loans: res.loan ? prev.loans.map((l) => (l.id === res.loan!.id ? res.loan! : l)) : prev.loans,
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.repayment;
    },
    [runMutation],
  );

  const deleteRepayment = useCallback<AuthDataContextValue['deleteRepayment']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ loan: Loan | null; syncVersion: number }>(`/api/repayments/${id}`, { method: 'DELETE' }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              loanRepayments: prev.loanRepayments.filter((r) => r.id !== id),
              loans: res.loan ? prev.loans.map((l) => (l.id === res.loan!.id ? res.loan! : l)) : prev.loans,
              syncVersion: res.syncVersion,
            }
          : prev,
      );
    },
    [runMutation],
  );

  // --- Deliveries ---
  const createDelivery = useCallback<AuthDataContextValue['createDelivery']>(
    async (input, key) => {
      const res = await runMutation(() =>
        apiRequest<{ delivery: Delivery; syncVersion: number }>('/api/deliveries', {
          method: 'POST',
          body: input,
          idempotencyKey: key ?? createIdempotencyKey(),
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              deliveries: [res.delivery, ...prev.deliveries.filter((d) => d.id !== res.delivery.id)],
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.delivery;
    },
    [runMutation],
  );

  const updateDelivery = useCallback<AuthDataContextValue['updateDelivery']>(
    async (id, input) => {
      const res = await runMutation(() =>
        apiRequest<{ delivery: Delivery; syncVersion: number }>(`/api/deliveries/${id}`, {
          method: 'PATCH',
          body: input,
        }),
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              deliveries: prev.deliveries.map((d) => (d.id === id ? res.delivery : d)),
              syncVersion: res.syncVersion,
            }
          : prev,
      );
      return res.delivery;
    },
    [runMutation],
  );

  const deleteDelivery = useCallback<AuthDataContextValue['deleteDelivery']>(
    async (id) => {
      const res = await runMutation(() =>
        apiRequest<{ syncVersion: number }>(`/api/deliveries/${id}`, { method: 'DELETE' }),
      );
      setData((prev) =>
        prev
          ? { ...prev, deliveries: prev.deliveries.filter((d) => d.id !== id), syncVersion: res.syncVersion }
          : prev,
      );
    },
    [runMutation],
  );

  const value = useMemo<AuthDataContextValue>(
    () => ({
      authReady,
      user,
      data,
      loadingData,
      syncStatus,
      syncError,
      lastSyncedAt,
      isOnline,
      theme,
      resolvedDark,
      setThemePreference,
      loginWithGoogle,
      registerWithEmail,
      loginWithEmail,
      logout,
      logoutAllSessions,
      updateProfile,
      changePassword,
      refreshAll,
      createAccount,
      updateAccount,
      deleteAccount,
      createCategory,
      updateCategory,
      deleteCategory,
      createTransaction,
      updateTransaction,
      deleteTransaction,
      createTransfer,
      updateTransfer,
      deleteTransfer,
      createUpcoming,
      updateUpcoming,
      markUpcomingPaid,
      deleteUpcoming,
      createBudget,
      updateBudget,
      deleteBudget,
      createLoan,
      updateLoan,
      deleteLoan,
      createRepayment,
      updateRepayment,
      deleteRepayment,
      createDelivery,
      updateDelivery,
      deleteDelivery,
    }),
    [
      authReady,
      changePassword,
      createAccount,
      createBudget,
      createCategory,
      createDelivery,
      createLoan,
      createRepayment,
      createTransaction,
      createTransfer,
      createUpcoming,
      data,
      deleteAccount,
      deleteBudget,
      deleteCategory,
      deleteDelivery,
      deleteLoan,
      deleteRepayment,
      deleteTransaction,
      deleteTransfer,
      deleteUpcoming,
      isOnline,
      lastSyncedAt,
      loadingData,
      loginWithEmail,
      loginWithGoogle,
      logout,
      logoutAllSessions,
      markUpcomingPaid,
      refreshAll,
      registerWithEmail,
      resolvedDark,
      setThemePreference,
      syncError,
      syncStatus,
      theme,
      updateAccount,
      updateBudget,
      updateCategory,
      updateDelivery,
      updateLoan,
      updateProfile,
      updateRepayment,
      updateTransaction,
      updateTransfer,
      updateUpcoming,
      user,
    ],
  );

  return <AuthDataContext.Provider value={value}>{children}</AuthDataContext.Provider>;
}

export function useAuthData() {
  const ctx = useContext(AuthDataContext);
  if (!ctx) throw new Error('useAuthData must be used within AuthDataProvider');
  return ctx;
}
