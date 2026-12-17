import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { ApiError, clearAttachmentMetaCache } from '../lib/api.ts';
import {
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  isFirestoreQuotaError,
  OperationType,
  parseFirestoreErrorInfo,
  setActiveWorkspaceContext,
} from '../lib/firebase.ts';
import {
  createAccountDoc,
  createBudgetDoc,
  createCategoryDoc,
  createDeliveryDoc,
  createLoanDoc,
  createRepaymentDoc,
  createTransactionDoc,
  createTransferDoc,
  createUpcomingDoc,
  deleteAccountDoc,
  deleteBudgetDoc,
  deleteCategoryDoc,
  deleteDeliveryDoc,
  deleteLoanDoc,
  deleteRepaymentDoc,
  deleteTransactionDoc,
  deleteTransferDoc,
  deleteUpcomingDoc,
  ensureNamedWorkspace,
  fetchAllWorkspaceData,
  mapAccount,
  mapBudget,
  mapCategory,
  mapDelivery,
  mapLoan,
  mapLoanRepayment,
  mapTransaction,
  mapTransfer,
  mapUpcoming,
  mapUserProfile,
  markUpcomingPaidDoc,
  scopedCollectionQuery,
  sortAccounts,
  sortBudgets,
  sortCategories,
  sortDeliveries,
  sortLoanRepayments,
  sortLoans,
  sortTransactions,
  sortTransfers,
  sortUpcoming,
  updateAccountDoc,
  updateBudgetDoc,
  updateCategoryDoc,
  updateDeliveryDoc,
  updateLoanDoc,
  updateRepaymentDoc,
  updateTransactionDoc,
  updateTransferDoc,
  updateUpcomingDoc,
  updateUserProfile,
} from '../lib/firestore-store.ts';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';
import {
  clearSavedWorkspaceName,
  getSavedWorkspaceName,
  saveWorkspaceName,
  validateWorkspaceName,
} from '../shared/workspace.ts';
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

function toUserFacingError(err: unknown): Error {
  if (err instanceof ApiError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  const info = parseFirestoreErrorInfo(raw);
  const inner = info ? info.error : raw;
  if (isFirestoreQuotaError(inner)) {
    return new ApiError(
      429,
      'Daily free-tier Firestore quota reached. Quota resets at midnight Pacific time.',
      'QUOTA_EXCEEDED',
    );
  }
  if (inner.toLowerCase().includes('permission') || inner.toLowerCase().includes('insufficient')) {
    return new ApiError(
      403,
      'Permission denied by Firestore security rules. Refresh or try switching your sync name.',
      'PERMISSION_DENIED',
    );
  }
  if (isFirestoreOfflineError(inner) || !navigator.onLine) {
    return new ApiError(
      0,
      'You appear to be offline. Check your connection and try again.',
      'NETWORK_ERROR',
      undefined,
      true,
    );
  }
  return err instanceof Error ? new Error(inner) : new Error('Unable to save changes. Please retry.');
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

  // Workspace actions (name-keyed, no sign-in required)
  openByName: (rawName: string) => Promise<void>;
  switchWorkspace: () => void;
  updateProfile: (input: {
    displayName?: string;
    currencyCode?: CurrencyCode;
    dateFormat?: DateFormatPattern;
    theme?: ThemePreference;
  }) => Promise<void>;

  // Sync
  refreshAll: (opts?: { silent?: boolean }) => Promise<void>;

  // Entities — backed by Firebase Cloud Firestore with real-time cross-device sync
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

const REQUIRED_SLICES = [
  'user',
  'accounts',
  'categories',
  'transactions',
  'transfers',
  'upcomingExpenses',
  'budgets',
  'loans',
  'loanRepayments',
  'deliveries',
] as const;

export function AuthDataProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useToast();
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [workspaceUid, setWorkspaceUid] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string>('');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(getInitialTheme);
  const [resolvedDark, setResolvedDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );

  const dataRef = useRef<BootstrapData | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const activeNameRef = useRef<string | null>(null);
  const initPromiseRef = useRef<{ uid: string; promise: Promise<UserProfile> } | null>(null);
  const appliedThemeForUidRef = useRef<string | null>(null);

  dataRef.current = data;
  userRef.current = user;

  if (fatalError) {
    throw fatalError;
  }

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
    if (!user) return;
    setSyncStatus(isOnline ? (data ? 'synced' : 'syncing') : 'offline');
  }, [data, isOnline, user]);

  const clearSessionState = useCallback(() => {
    activeUidRef.current = null;
    activeNameRef.current = null;
    initPromiseRef.current = null;
    appliedThemeForUidRef.current = null;
    dataRef.current = null;
    userRef.current = null;
    setActiveWorkspaceContext(null);
    clearAttachmentMetaCache();
    setWorkspaceUid(null);
    setWorkspaceName('');
    setUser(null);
    setData(null);
    setLoadingData(false);
    setSyncStatus('idle');
    setSyncError(null);
    setLastSyncedAt(null);
    setFatalError(null);
  }, []);

  const ensureWorkspaceOnce = useCallback((uid: string, rawName: string): Promise<UserProfile> => {
    if (initPromiseRef.current && initPromiseRef.current.uid === uid) {
      return initPromiseRef.current.promise;
    }
    const promise = ensureNamedWorkspace(rawName).catch((err) => {
      if (initPromiseRef.current?.uid === uid) {
        initPromiseRef.current = null;
      }
      throw err;
    });
    initPromiseRef.current = { uid, promise };
    return promise;
  }, []);

  // Restore the last entered sync name on mount (name string only; all records live in Cloud Firestore).
  useEffect(() => {
    let mounted = true;
    const savedName = getSavedWorkspaceName();

    if (!savedName) {
      clearSessionState();
      setAuthReady(true);
      return () => {
        mounted = false;
      };
    }

    const checked = validateWorkspaceName(savedName);
    if (!checked.ok) {
      clearSavedWorkspaceName();
      clearSessionState();
      setAuthReady(true);
      return () => {
        mounted = false;
      };
    }

    const uid = checked.workspaceId;
    const name = checked.workspaceName;
    activeUidRef.current = uid;
    activeNameRef.current = name;
    setActiveWorkspaceContext(uid);
    setLoadingData(true);
    setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
    setSyncError(null);

    void ensureWorkspaceOnce(uid, name)
      .then((profile) => {
        if (!mounted || activeUidRef.current !== uid) return;
        const resolvedName = profile.workspaceName || name;
        activeNameRef.current = resolvedName;
        saveWorkspaceName(resolvedName);
        setUser(profile);
        if (appliedThemeForUidRef.current !== uid) {
          appliedThemeForUidRef.current = uid;
          setTheme(profile.theme);
        }
        setWorkspaceName(resolvedName);
        setWorkspaceUid(uid);
      })
      .catch((err) => {
        if (!mounted || activeUidRef.current !== uid) return;
        const raw = err instanceof Error ? err.message : String(err);
        const info = parseFirestoreErrorInfo(raw);
        if (info && (isFirestoreQuotaError(info.error) || info.error.toLowerCase().includes('permission'))) {
          setFatalError(err instanceof Error ? err : new Error(raw));
          return;
        }
        const friendly = toUserFacingError(err);
        const now = new Date().toISOString();
        // Keep the saved name and show a retryable workspace shell when temporarily offline.
        setUser({
          id: uid,
          email: '',
          workspaceName: name,
          displayName: name,
          photoUrl: null,
          authProvider: 'name',
          currencyCode: 'PHP',
          dateFormat: 'MMM d, yyyy',
          theme: getInitialTheme(),
          syncVersion: 1,
          createdAt: now,
          updatedAt: now,
        });
        setWorkspaceName(name);
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        setSyncError(friendly.message);
        setLoadingData(false);
        pushToast('error', friendly.message);
      })
      .finally(() => {
        if (mounted) setAuthReady(true);
      });

    return () => {
      mounted = false;
    };
  }, [clearSessionState, ensureWorkspaceOnce, pushToast]);

  // Real-time bounded Firestore onSnapshot listeners (strictly gated on workspace setup).
  // Never writes to Firestore inside any snapshot callback.
  useEffect(() => {
    if (!authReady || !workspaceUid) return;

    const uid = workspaceUid;
    const name = workspaceName;
    let active = true;
    const ready = new Set<string>();

    const draft: BootstrapData = {
      user: userRef.current ?? {
        id: uid,
        email: '',
        workspaceName: name,
        displayName: name || 'KwartaKo User',
        photoUrl: null,
        authProvider: 'name',
        currencyCode: 'PHP',
        dateFormat: 'MMM d, yyyy',
        theme: getInitialTheme(),
        syncVersion: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      accounts: [],
      categories: [],
      transactions: [],
      transfers: [],
      upcomingExpenses: [],
      budgets: [],
      loans: [],
      loanRepayments: [],
      deliveries: [],
      syncVersion: 1,
      serverTime: new Date().toISOString(),
    };

    const flush = (sliceKey: (typeof REQUIRED_SLICES)[number]) => {
      if (!active) return;
      ready.add(sliceKey);
      if (ready.size < REQUIRED_SLICES.length) return;
      const now = new Date().toISOString();
      const snapshot: BootstrapData = {
        ...draft,
        syncVersion: draft.user.syncVersion,
        serverTime: now,
      };
      setUser(draft.user);
      setData(snapshot);
      setLoadingData(false);
      setSyncStatus(navigator.onLine ? 'synced' : 'offline');
      setSyncError(null);
      setLastSyncedAt(now);
    };

    const onListenerError = (op: OperationType, path: string) => (error: unknown) => {
      if (!active) return;
      if (isFirestoreOfflineError(error) || !navigator.onLine) {
        setSyncStatus('offline');
        setSyncError('You appear to be offline. Waiting to reconnect to Cloud Firestore.');
        setLoadingData(false);
        return;
      }
      try {
        handleFirestoreError(error, op, path);
      } catch (wrapped) {
        setFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    };

    const unsubs = [
      onSnapshot(
        doc(db, 'workspaces', uid),
        (snap) => {
          if (!snap.exists()) return;
          draft.user = mapUserProfile(uid, snap.data(), name);
          flush('user');
        },
        onListenerError(OperationType.GET, `workspaces/${uid}`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'accounts'),
        (snap) => {
          draft.accounts = sortAccounts(snap.docs.map((d) => mapAccount(d.id, d.data())));
          flush('accounts');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/accounts`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'categories'),
        (snap) => {
          draft.categories = sortCategories(snap.docs.map((d) => mapCategory(d.id, d.data())));
          flush('categories');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/categories`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'transactions'),
        (snap) => {
          draft.transactions = sortTransactions(snap.docs.map((d) => mapTransaction(d.id, d.data())));
          flush('transactions');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/transactions`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'transfers'),
        (snap) => {
          draft.transfers = sortTransfers(snap.docs.map((d) => mapTransfer(d.id, d.data())));
          flush('transfers');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/transfers`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'upcomingExpenses'),
        (snap) => {
          draft.upcomingExpenses = sortUpcoming(snap.docs.map((d) => mapUpcoming(d.id, d.data())));
          flush('upcomingExpenses');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/upcomingExpenses`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'budgets'),
        (snap) => {
          draft.budgets = sortBudgets(snap.docs.map((d) => mapBudget(d.id, d.data())));
          flush('budgets');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/budgets`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'loans'),
        (snap) => {
          draft.loans = sortLoans(snap.docs.map((d) => mapLoan(d.id, d.data())));
          flush('loans');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/loans`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'loanRepayments'),
        (snap) => {
          draft.loanRepayments = sortLoanRepayments(snap.docs.map((d) => mapLoanRepayment(d.id, d.data())));
          flush('loanRepayments');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/loanRepayments`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'deliveries'),
        (snap) => {
          draft.deliveries = sortDeliveries(snap.docs.map((d) => mapDelivery(d.id, d.data())));
          flush('deliveries');
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/deliveries`),
      ),
    ];

    return () => {
      active = false;
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, workspaceName, workspaceUid]);

  const requireUid = (): string => {
    const uid = activeUidRef.current;
    if (!uid) throw new ApiError(401, 'Enter your name to continue.', 'UNAUTHORIZED');
    return uid;
  };

  const refreshAll = useCallback(
    async (opts?: { silent?: boolean }) => {
      const currentName = activeNameRef.current ?? getSavedWorkspaceName();
      if (!currentName) return;
      const checked = validateWorkspaceName(currentName);
      if (!checked.ok) return;
      const uid = checked.workspaceId;
      const name = checked.workspaceName;
      activeUidRef.current = uid;
      activeNameRef.current = name;
      setActiveWorkspaceContext(uid);

      if (!opts?.silent && !dataRef.current) setLoadingData(true);
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);
      try {
        await ensureWorkspaceOnce(uid, name);
        const snapshot = await fetchAllWorkspaceData(uid, name);
        const resolvedName = snapshot.user.workspaceName || name;
        activeNameRef.current = resolvedName;
        saveWorkspaceName(resolvedName);
        setUser(snapshot.user);
        setData(snapshot);
        setWorkspaceName(resolvedName);
        setWorkspaceUid(snapshot.user.id);
        setSyncStatus('synced');
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        const friendly = toUserFacingError(err);
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        setSyncError(friendly.message);
        if (!opts?.silent) pushToast('error', friendly.message);
      } finally {
        setLoadingData(false);
      }
    },
    [ensureWorkspaceOnce, pushToast],
  );

  const runMutation = useCallback(
    async <T,>(fn: (uid: string) => Promise<T>): Promise<T> => {
      const uid = requireUid();
      setSyncStatus('syncing');
      try {
        const result = await fn(uid);
        setSyncStatus('synced');
        setSyncError(null);
        setLastSyncedAt(new Date().toISOString());
        return result;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === 'CONFLICT') {
          void refreshAll({ silent: true });
          setSyncStatus('synced');
          throw err;
        }
        const friendly = toUserFacingError(err);
        if (friendly instanceof ApiError && friendly.isNetworkError) {
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
        } else if (friendly instanceof ApiError && friendly.code === 'QUOTA_EXCEEDED') {
          setSyncStatus('error');
          setSyncError(friendly.message);
        } else {
          setSyncStatus(navigator.onLine ? 'synced' : 'offline');
        }
        throw friendly;
      }
    },
    [refreshAll],
  );

  // --- Workspace actions ---
  const openByName = useCallback(
    async (rawName: string) => {
      const checked = validateWorkspaceName(rawName);
      if (!checked.ok) {
        throw new ApiError(400, checked.error, 'VALIDATION_ERROR');
      }
      const { workspaceId: uid, workspaceName: formattedName } = checked;

      if (activeUidRef.current && activeUidRef.current !== uid) {
        clearSessionState();
      }

      activeUidRef.current = uid;
      activeNameRef.current = formattedName;
      setActiveWorkspaceContext(uid);
      setLoadingData(true);
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);

      try {
        const profile = await ensureWorkspaceOnce(uid, formattedName);
        if (activeUidRef.current !== uid) return;
        const resolvedName = profile.workspaceName || formattedName;
        activeNameRef.current = resolvedName;
        saveWorkspaceName(resolvedName);
        setUser(profile);
        appliedThemeForUidRef.current = uid;
        setTheme(profile.theme);
        setWorkspaceName(resolvedName);
        setWorkspaceUid(uid);
      } catch (err) {
        if (activeUidRef.current === uid) {
          clearSessionState();
        }
        throw toUserFacingError(err);
      }
    },
    [clearSessionState, ensureWorkspaceOnce],
  );

  const switchWorkspace = useCallback(() => {
    clearSavedWorkspaceName();
    clearSessionState();
  }, [clearSessionState]);

  const updateProfile = useCallback<AuthDataContextValue['updateProfile']>(
    async (input) => {
      const current = userRef.current;
      if (!current) throw new ApiError(401, 'Enter your name to continue.', 'UNAUTHORIZED');
      const res = await runMutation((uid) => updateUserProfile(uid, current, input));
      setUser(res.user);
      setData((prev) => (prev ? { ...prev, user: res.user, syncVersion: res.syncVersion } : prev));
      if (input.theme) setTheme(input.theme);
    },
    [runMutation],
  );

  const setThemePreference = useCallback(
    async (pref: ThemePreference) => {
      setTheme(pref);
      if (userRef.current) {
        try {
          await updateProfile({ theme: pref });
        } catch (err) {
          pushToast('error', err instanceof Error ? err.message : 'Could not save theme preference.');
        }
      }
    },
    [pushToast, updateProfile],
  );

  // --- Accounts ---
  const createAccount = useCallback<AuthDataContextValue['createAccount']>(
    async (input, key) => {
      const res = await runMutation((uid) => createAccountDoc(uid, input, key));
      return res.account;
    },
    [runMutation],
  );

  const updateAccount = useCallback<AuthDataContextValue['updateAccount']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateAccountDoc(uid, id, input));
      return res.account;
    },
    [runMutation],
  );

  const deleteAccount = useCallback<AuthDataContextValue['deleteAccount']>(
    async (id, archive) => {
      await runMutation((uid) => deleteAccountDoc(uid, id, archive, dataRef.current));
    },
    [runMutation],
  );

  // --- Categories ---
  const createCategory = useCallback<AuthDataContextValue['createCategory']>(
    async (input, key) => {
      const res = await runMutation((uid) => createCategoryDoc(uid, input, key));
      return res.category;
    },
    [runMutation],
  );

  const updateCategory = useCallback<AuthDataContextValue['updateCategory']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateCategoryDoc(uid, id, input));
      return res.category;
    },
    [runMutation],
  );

  const deleteCategory = useCallback<AuthDataContextValue['deleteCategory']>(
    async (id, opts) => {
      await runMutation((uid) => deleteCategoryDoc(uid, id, opts, dataRef.current));
    },
    [runMutation],
  );

  // --- Transactions ---
  const createTransaction = useCallback<AuthDataContextValue['createTransaction']>(
    async (input, key) => {
      const res = await runMutation((uid) => createTransactionDoc(uid, input, key));
      return res.transaction;
    },
    [runMutation],
  );

  const updateTransaction = useCallback<AuthDataContextValue['updateTransaction']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateTransactionDoc(uid, id, input));
      return res.transaction;
    },
    [runMutation],
  );

  const deleteTransaction = useCallback<AuthDataContextValue['deleteTransaction']>(
    async (id) => {
      await runMutation((uid) => deleteTransactionDoc(uid, id));
    },
    [runMutation],
  );

  // --- Transfers ---
  const createTransfer = useCallback<AuthDataContextValue['createTransfer']>(
    async (input, key) => {
      const res = await runMutation((uid) => createTransferDoc(uid, input, dataRef.current, key));
      return res.transfer;
    },
    [runMutation],
  );

  const updateTransfer = useCallback<AuthDataContextValue['updateTransfer']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateTransferDoc(uid, id, input, dataRef.current));
      return res.transfer;
    },
    [runMutation],
  );

  const deleteTransfer = useCallback<AuthDataContextValue['deleteTransfer']>(
    async (id) => {
      await runMutation((uid) => deleteTransferDoc(uid, id));
    },
    [runMutation],
  );

  // --- Upcoming Expenses ---
  const createUpcoming = useCallback<AuthDataContextValue['createUpcoming']>(
    async (input, key) => {
      const res = await runMutation((uid) => createUpcomingDoc(uid, input, key));
      return res.upcomingExpense;
    },
    [runMutation],
  );

  const updateUpcoming = useCallback<AuthDataContextValue['updateUpcoming']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateUpcomingDoc(uid, id, input));
      return res.upcomingExpense;
    },
    [runMutation],
  );

  const markUpcomingPaid = useCallback<AuthDataContextValue['markUpcomingPaid']>(
    async (id, input) => {
      return runMutation((uid) => markUpcomingPaidDoc(uid, id, input));
    },
    [runMutation],
  );

  const deleteUpcoming = useCallback<AuthDataContextValue['deleteUpcoming']>(
    async (id) => {
      await runMutation((uid) => deleteUpcomingDoc(uid, id));
    },
    [runMutation],
  );

  // --- Budgets ---
  const createBudget = useCallback<AuthDataContextValue['createBudget']>(
    async (input, key) => {
      const res = await runMutation((uid) => createBudgetDoc(uid, input, dataRef.current, key));
      return res.budget;
    },
    [runMutation],
  );

  const updateBudget = useCallback<AuthDataContextValue['updateBudget']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateBudgetDoc(uid, id, input, dataRef.current));
      return res.budget;
    },
    [runMutation],
  );

  const deleteBudget = useCallback<AuthDataContextValue['deleteBudget']>(
    async (id) => {
      await runMutation((uid) => deleteBudgetDoc(uid, id));
    },
    [runMutation],
  );

  // --- Loans & Repayments ---
  const createLoan = useCallback<AuthDataContextValue['createLoan']>(
    async (input, key) => {
      const res = await runMutation((uid) => createLoanDoc(uid, input, key));
      return res.loan;
    },
    [runMutation],
  );

  const updateLoan = useCallback<AuthDataContextValue['updateLoan']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateLoanDoc(uid, id, input));
      return res.loan;
    },
    [runMutation],
  );

  const deleteLoan = useCallback<AuthDataContextValue['deleteLoan']>(
    async (id) => {
      await runMutation((uid) => deleteLoanDoc(uid, id, dataRef.current));
    },
    [runMutation],
  );

  const createRepayment = useCallback<AuthDataContextValue['createRepayment']>(
    async (loanId, input) => {
      const res = await runMutation((uid) => createRepaymentDoc(uid, loanId, input, dataRef.current));
      return res.repayment;
    },
    [runMutation],
  );

  const updateRepayment = useCallback<AuthDataContextValue['updateRepayment']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateRepaymentDoc(uid, id, input, dataRef.current));
      return res.repayment;
    },
    [runMutation],
  );

  const deleteRepayment = useCallback<AuthDataContextValue['deleteRepayment']>(
    async (id) => {
      await runMutation((uid) => deleteRepaymentDoc(uid, id, dataRef.current));
    },
    [runMutation],
  );

  // --- Deliveries ---
  const createDelivery = useCallback<AuthDataContextValue['createDelivery']>(
    async (input, key) => {
      const res = await runMutation((uid) => createDeliveryDoc(uid, input, key));
      return res.delivery;
    },
    [runMutation],
  );

  const updateDelivery = useCallback<AuthDataContextValue['updateDelivery']>(
    async (id, input) => {
      const res = await runMutation((uid) => updateDeliveryDoc(uid, id, input));
      return res.delivery;
    },
    [runMutation],
  );

  const deleteDelivery = useCallback<AuthDataContextValue['deleteDelivery']>(
    async (id) => {
      await runMutation((uid) => deleteDeliveryDoc(uid, id));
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
      openByName,
      switchWorkspace,
      updateProfile,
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
      openByName,
      switchWorkspace,
      markUpcomingPaid,
      refreshAll,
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
