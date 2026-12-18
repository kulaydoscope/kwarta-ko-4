import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { ApiError, clearAttachmentMetaCache } from '../lib/api.ts';
import {
  db,
  handleFirestoreError,
  indexedDbCacheEnabled,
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
  createIsolatedWorkspace,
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
  importWorkspaceBackupDoc,
  loadExistingWorkspace,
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
  resetWorkspaceDoc,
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
import { readRegistryIdb, writeRegistryIdb } from '../lib/workspace-registry-idb.ts';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';
import type { ParsedBackup } from '../shared/backup.ts';
import {
  clearSavedWorkspaceName,
  deriveWorkspaceId,
  generateWorkspaceId,
  getActiveWorkspaceId,
  getLocalWorkspaces,
  getSavedWorkspaceName,
  isValidWorkspaceId,
  mergeLocalWorkspaces,
  normalizeAvatarStyle,
  parseRecoveryKey,
  removeLocalWorkspace,
  saveLocalWorkspaces,
  setActiveWorkspaceId,
  upsertLocalWorkspace,
  validateWorkspaceName,
  type LocalWorkspaceEntry,
} from '../shared/workspace.ts';
import { useToast } from './ToastContext.tsx';
import type {
  Account,
  AvatarStyle,
  BootstrapData,
  Budget,
  Category,
  CurrencyCode,
  DateFormatPattern,
  Delivery,
  ImportBackupSummary,
  Loan,
  LoanRepayment,
  ResolvedTheme,
  SyncStatus,
  ThemePreference,
  Transaction,
  Transfer,
  UpcomingExpense,
  UserProfile,
} from '../shared/types.ts';

function resolveThemeValue(pref: ThemePreference): ResolvedTheme {
  if (pref === 'light' || pref === 'dark' || pref === 'blue-dark') return pref;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyThemeToDom(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveThemeValue(pref);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    // Toggle .dark and .blue-dark exclusively so there is zero CSS specificity ambiguity.
    root.classList.toggle('dark', resolved === 'dark');
    root.classList.toggle('blue-dark', resolved === 'blue-dark');
    const meta = document.getElementById('kk-theme-color');
    if (meta) {
      meta.setAttribute(
        'content',
        resolved === 'blue-dark' ? '#070E1B' : resolved === 'dark' ? '#0B0C0E' : '#F5F5F7',
      );
    }
  }
  try {
    // UI appearance preference only — never stores auth tokens or financial data.
    localStorage.setItem('kwartako_theme', pref);
  } catch {
    // Ignore restricted storage.
  }
  return resolved;
}

function getInitialTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem('kwartako_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'blue-dark' || saved === 'system') return saved;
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
      'Permission denied by Firestore security rules. Refresh or switch workspaces.',
      'PERMISSION_DENIED',
    );
  }
  if (isFirestoreOfflineError(inner) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return new ApiError(
      0,
      indexedDbCacheEnabled
        ? 'You are offline. Reconnect to finish syncing with the cloud.'
        : 'You appear to be offline. Check your connection and try again.',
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
  hasPendingWrites: boolean;
  isOnline: boolean;
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  resolvedDark: boolean;
  setThemePreference: (pref: ThemePreference) => Promise<void>;

  // Isolated multi-user workspace actions (no sign-in required)
  localWorkspaces: LocalWorkspaceEntry[];
  createNewWorkspace: (rawName: string, avatarStyle?: AvatarStyle) => Promise<void>;
  selectLocalWorkspace: (workspaceId: string) => Promise<void>;
  restoreWorkspaceByKey: (input: string, mode: 'key' | 'legacy-name') => Promise<void>;
  removeLocalWorkspaceFromDevice: (workspaceId: string) => void;
  switchWorkspace: () => void;
  updateProfile: (input: {
    displayName?: string;
    avatarStyle?: AvatarStyle;
    currencyCode?: CurrencyCode;
    dateFormat?: DateFormatPattern;
    theme?: ThemePreference;
  }) => Promise<void>;

  // Sync, backup & reset
  refreshAll: (opts?: { silent?: boolean }) => Promise<void>;
  importBackup: (parsed: ParsedBackup) => Promise<ImportBackupSummary>;
  resetWorkspace: () => Promise<void>;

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
  const [localWorkspaces, setLocalWorkspaces] = useState<LocalWorkspaceEntry[]>(() => getLocalWorkspaces());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(getInitialTheme);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => {
    if (typeof document === 'undefined') return 'light';
    if (document.documentElement.classList.contains('blue-dark')) return 'blue-dark';
    if (document.documentElement.classList.contains('dark')) return 'dark';
    return 'light';
  });

  const dataRef = useRef<BootstrapData | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const activeNameRef = useRef<string | null>(null);
  const appliedThemeForUidRef = useRef<string | null>(null);
  const themeSeqRef = useRef(0);

  dataRef.current = data;
  userRef.current = user;

  if (fatalError) {
    throw fatalError;
  }

  const resolvedDark = resolvedTheme === 'dark' || resolvedTheme === 'blue-dark';

  // Sync theme to DOM and listen to OS theme changes when set to 'system'
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const updateResolved = () => {
      const next = applyThemeToDom(theme);
      setResolvedTheme(next);
    };
    updateResolved();
    mq.addEventListener('change', updateResolved);
    return () => mq.removeEventListener('change', updateResolved);
  }, [theme]);

  useEffect(() => {
    if (!user) return;
    if (!isOnline) {
      setSyncStatus('offline');
    } else if (hasPendingWrites) {
      setSyncStatus('syncing');
    } else if (data) {
      setSyncStatus('synced');
    } else {
      setSyncStatus('syncing');
    }
  }, [data, hasPendingWrites, isOnline, user]);

  const persistRegistry = useCallback((entries: LocalWorkspaceEntry[], activeId: string | null) => {
    saveLocalWorkspaces(entries);
    setActiveWorkspaceId(activeId);
    setLocalWorkspaces(entries);
    void writeRegistryIdb(entries, activeId);
  }, []);

  const recordWorkspaceOpen = useCallback(
    (profile: UserProfile, makeActive: boolean) => {
      const entry: LocalWorkspaceEntry = {
        workspaceId: profile.id,
        displayName: profile.displayName,
        avatarStyle: normalizeAvatarStyle(profile.avatarStyle),
        lastOpenedAt: new Date().toISOString(),
      };
      const next = upsertLocalWorkspace(entry);
      if (makeActive) setActiveWorkspaceId(profile.id);
      setLocalWorkspaces(next);
      void writeRegistryIdb(next, makeActive ? profile.id : getActiveWorkspaceId());
    },
    [],
  );

  const clearSessionState = useCallback(() => {
    activeUidRef.current = null;
    activeNameRef.current = null;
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
    setHasPendingWrites(false);
    setFatalError(null);
  }, []);

  const activateProfile = useCallback(
    (profile: UserProfile, fallbackName?: string) => {
      const uid = profile.id;
      const resolvedName = profile.workspaceName || fallbackName || profile.displayName;
      activeUidRef.current = uid;
      activeNameRef.current = resolvedName;
      setActiveWorkspaceContext(uid);
      setUser(profile);
      if (appliedThemeForUidRef.current !== uid) {
        appliedThemeForUidRef.current = uid;
        setTheme(profile.theme);
      }
      setWorkspaceName(resolvedName);
      setWorkspaceUid(uid);
      recordWorkspaceOpen(profile, true);
    },
    [recordWorkspaceOpen],
  );

  // Boot: hydrate registry from localStorage + IndexedDB, migrate legacy single-name key, and open active workspace.
  useEffect(() => {
    let mounted = true;

    async function boot() {
      const lsWorkspaces = getLocalWorkspaces();
      const lsActiveId = getActiveWorkspaceId();
      const idbSnap = await readRegistryIdb().catch(() => null);
      if (!mounted) return;

      let merged = mergeLocalWorkspaces(lsWorkspaces, idbSnap?.workspaces ?? []);
      let activeId = lsActiveId ?? idbSnap?.activeWorkspaceId ?? null;
      let migratedLegacyName: string | null = null;

      // Seamless first-boot migration for prior-turn single-name workspaces (never discards existing records).
      const legacyName = getSavedWorkspaceName();
      if (legacyName) {
        const checked = validateWorkspaceName(legacyName);
        if (checked.ok) {
          const legacyId = deriveWorkspaceId(checked.workspaceName);
          const alreadyListed = merged.some((w) => w.workspaceId === legacyId);
          if (!alreadyListed) {
            merged = mergeLocalWorkspaces(
              [
                {
                  workspaceId: legacyId,
                  displayName: checked.workspaceName,
                  avatarStyle: 'obsidian',
                  lastOpenedAt: new Date().toISOString(),
                },
              ],
              merged,
            );
          }
          if (!activeId) {
            activeId = legacyId;
            migratedLegacyName = checked.workspaceName;
          }
        }
        persistRegistry(merged, activeId);
        clearSavedWorkspaceName();
      } else if (idbSnap && (merged.length !== lsWorkspaces.length || activeId !== lsActiveId)) {
        persistRegistry(merged, activeId);
      } else {
        setLocalWorkspaces(merged);
      }

      if (!activeId || !isValidWorkspaceId(activeId)) {
        clearSessionState();
        setAuthReady(true);
        return;
      }

      const knownEntry = merged.find((w) => w.workspaceId === activeId);
      const fallbackName = knownEntry?.displayName || migratedLegacyName || 'KwartaKo User';

      activeUidRef.current = activeId;
      activeNameRef.current = fallbackName;
      setActiveWorkspaceContext(activeId);
      setLoadingData(true);
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);

      try {
        const profile = migratedLegacyName
          ? await ensureNamedWorkspace(migratedLegacyName)
          : await loadExistingWorkspace(activeId, fallbackName);
        if (!mounted || activeUidRef.current !== activeId) return;
        activateProfile(profile, fallbackName);
      } catch (err) {
        if (!mounted || activeUidRef.current !== activeId) return;
        if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          // Workspace no longer exists on server; return to /welcome so user can pick another or create fresh.
          persistRegistry(
            merged.filter((w) => w.workspaceId !== activeId),
            null,
          );
          clearSessionState();
          setAuthReady(true);
          return;
        }
        const raw = err instanceof Error ? err.message : String(err);
        const info = parseFirestoreErrorInfo(raw);
        if (info && (isFirestoreQuotaError(info.error) || info.error.toLowerCase().includes('permission'))) {
          setFatalError(err instanceof Error ? err : new Error(raw));
          return;
        }
        const friendly = toUserFacingError(err);
        const now = new Date().toISOString();
        setUser({
          id: activeId,
          email: '',
          workspaceName: fallbackName,
          displayName: fallbackName,
          avatarStyle: knownEntry?.avatarStyle ?? 'obsidian',
          photoUrl: null,
          authProvider: 'name',
          currencyCode: 'PHP',
          dateFormat: 'MMM d, yyyy',
          theme: getInitialTheme(),
          syncVersion: 1,
          createdAt: now,
          updatedAt: now,
        });
        setWorkspaceName(fallbackName);
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        setSyncError(friendly.message);
        setLoadingData(false);
        pushToast('error', friendly.message);
      } finally {
        if (mounted) setAuthReady(true);
      }
    }

    void boot();
    return () => {
      mounted = false;
    };
  }, [activateProfile, clearSessionState, persistRegistry, pushToast]);

  // Real-time bounded Firestore onSnapshot listeners with metadata-change tracking for honest pending-write status.
  useEffect(() => {
    if (!authReady || !workspaceUid) return;

    const uid = workspaceUid;
    const name = workspaceName;
    let active = true;
    const ready = new Set<string>();
    const pendingSlices = new Set<string>();

    const draft: BootstrapData = {
      user: userRef.current ?? {
        id: uid,
        email: '',
        workspaceName: name,
        displayName: name || 'KwartaKo User',
        avatarStyle: 'obsidian',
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

    const syncPendingFlag = (sliceKey: string, hasPending: boolean) => {
      if (hasPending) pendingSlices.add(sliceKey);
      else pendingSlices.delete(sliceKey);
      setHasPendingWrites(pendingSlices.size > 0);
    };

    const flush = (sliceKey: (typeof REQUIRED_SLICES)[number], hasPending: boolean) => {
      if (!active) return;
      syncPendingFlag(sliceKey, hasPending);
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
      if (!navigator.onLine) {
        setSyncStatus('offline');
      } else if (pendingSlices.size > 0) {
        setSyncStatus('syncing');
      } else {
        setSyncStatus('synced');
        setLastSyncedAt(now);
      }
      setSyncError(null);
    };

    const onListenerError = (op: OperationType, path: string) => (error: unknown) => {
      if (!active) return;
      if (isFirestoreOfflineError(error) || !navigator.onLine) {
        setSyncStatus('offline');
        setLoadingData(false);
        return;
      }
      try {
        handleFirestoreError(error, op, path);
      } catch (wrapped) {
        setFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    };

    const opts = { includeMetadataChanges: true };

    const unsubs = [
      onSnapshot(
        doc(db, 'workspaces', uid),
        opts,
        (snap) => {
          if (!snap.exists()) return;
          const mapped = mapUserProfile(uid, snap.data(), name);
          const prev = draft.user;
          draft.user = mapped;
          // Mirror renamed displayName / avatarStyle updates into the local workspace registry.
          if (
            ready.has('user') &&
            (prev.displayName !== mapped.displayName || prev.avatarStyle !== mapped.avatarStyle)
          ) {
            recordWorkspaceOpen(mapped, true);
          }
          flush('user', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.GET, `workspaces/${uid}`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'accounts'),
        opts,
        (snap) => {
          draft.accounts = sortAccounts(snap.docs.map((d) => mapAccount(d.id, d.data())));
          flush('accounts', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/accounts`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'categories'),
        opts,
        (snap) => {
          draft.categories = sortCategories(snap.docs.map((d) => mapCategory(d.id, d.data())));
          flush('categories', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/categories`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'transactions'),
        opts,
        (snap) => {
          draft.transactions = sortTransactions(snap.docs.map((d) => mapTransaction(d.id, d.data())));
          flush('transactions', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/transactions`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'transfers'),
        opts,
        (snap) => {
          draft.transfers = sortTransfers(snap.docs.map((d) => mapTransfer(d.id, d.data())));
          flush('transfers', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/transfers`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'upcomingExpenses'),
        opts,
        (snap) => {
          draft.upcomingExpenses = sortUpcoming(snap.docs.map((d) => mapUpcoming(d.id, d.data())));
          flush('upcomingExpenses', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/upcomingExpenses`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'budgets'),
        opts,
        (snap) => {
          draft.budgets = sortBudgets(snap.docs.map((d) => mapBudget(d.id, d.data())));
          flush('budgets', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/budgets`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'loans'),
        opts,
        (snap) => {
          draft.loans = sortLoans(snap.docs.map((d) => mapLoan(d.id, d.data())));
          flush('loans', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/loans`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'loanRepayments'),
        opts,
        (snap) => {
          draft.loanRepayments = sortLoanRepayments(snap.docs.map((d) => mapLoanRepayment(d.id, d.data())));
          flush('loanRepayments', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/loanRepayments`),
      ),
      onSnapshot(
        scopedCollectionQuery(uid, 'deliveries'),
        opts,
        (snap) => {
          draft.deliveries = sortDeliveries(snap.docs.map((d) => mapDelivery(d.id, d.data())));
          flush('deliveries', snap.metadata.hasPendingWrites);
        },
        onListenerError(OperationType.LIST, `workspaces/${uid}/deliveries`),
      ),
    ];

    return () => {
      active = false;
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, recordWorkspaceOpen, workspaceName, workspaceUid]);

  const requireUid = (): string => {
    const uid = activeUidRef.current;
    if (!uid) throw new ApiError(401, 'Open a workspace to continue.', 'UNAUTHORIZED');
    return uid;
  };

  const refreshAll = useCallback(
    async (opts?: { silent?: boolean }) => {
      const uid = activeUidRef.current ?? getActiveWorkspaceId();
      if (!uid || !isValidWorkspaceId(uid)) return;
      const fallbackName = activeNameRef.current || userRef.current?.displayName || 'KwartaKo User';
      activeUidRef.current = uid;
      setActiveWorkspaceContext(uid);

      if (!opts?.silent && !dataRef.current) setLoadingData(true);
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);
      try {
        await loadExistingWorkspace(uid, fallbackName);
        const snapshot = await fetchAllWorkspaceData(uid, fallbackName);
        activateProfile(snapshot.user, fallbackName);
        setData(snapshot);
        setSyncStatus(navigator.onLine ? 'synced' : 'offline');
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
    [activateProfile, pushToast],
  );

  const runMutation = useCallback(
    async <T,>(fn: (uid: string) => Promise<T>): Promise<T> => {
      const uid = requireUid();
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      try {
        const result = await fn(uid);
        setSyncStatus(navigator.onLine ? 'synced' : 'offline');
        setSyncError(null);
        if (navigator.onLine) setLastSyncedAt(new Date().toISOString());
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

  // --- Isolated Workspace Actions ---
  const createNewWorkspace = useCallback(
    async (rawName: string, avatarStyle: AvatarStyle = 'obsidian') => {
      const checked = validateWorkspaceName(rawName);
      if (!checked.ok) {
        throw new ApiError(400, checked.error, 'VALIDATION_ERROR');
      }
      // Always generate a unique cryptographically random 256-bit workspace ID so two people
      // with the same display name never share or collide on a workspace.
      const uid = generateWorkspaceId();
      const formattedName = checked.workspaceName;
      const safeAvatar = normalizeAvatarStyle(avatarStyle);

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
        const profile = await createIsolatedWorkspace(uid, formattedName, safeAvatar);
        if (activeUidRef.current !== uid) return;
        appliedThemeForUidRef.current = uid;
        activateProfile(profile, formattedName);
      } catch (err) {
        if (activeUidRef.current === uid) {
          clearSessionState();
        }
        throw toUserFacingError(err);
      }
    },
    [activateProfile, clearSessionState],
  );

  const selectLocalWorkspace = useCallback(
    async (workspaceId: string) => {
      if (!isValidWorkspaceId(workspaceId)) {
        throw new ApiError(400, 'Invalid workspace identifier.', 'VALIDATION_ERROR');
      }
      const entry = getLocalWorkspaces().find((w) => w.workspaceId === workspaceId);
      const fallbackName = entry?.displayName || 'KwartaKo User';

      if (activeUidRef.current && activeUidRef.current !== workspaceId) {
        clearSessionState();
      }

      activeUidRef.current = workspaceId;
      activeNameRef.current = fallbackName;
      setActiveWorkspaceContext(workspaceId);
      setLoadingData(true);
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);

      try {
        const profile = await loadExistingWorkspace(workspaceId, fallbackName);
        if (activeUidRef.current !== workspaceId) return;
        appliedThemeForUidRef.current = null;
        activateProfile(profile, fallbackName);
      } catch (err) {
        if (activeUidRef.current === workspaceId) {
          clearSessionState();
        }
        throw toUserFacingError(err);
      }
    },
    [activateProfile, clearSessionState],
  );

  const restoreWorkspaceByKey = useCallback(
    async (input: string, mode: 'key' | 'legacy-name') => {
      let uid: string;
      let fallbackName = 'KwartaKo User';

      if (mode === 'key') {
        const parsed = parseRecoveryKey(input);
        if (!parsed) {
          throw new ApiError(
            400,
            'Enter a valid recovery key starting with KK- (or a ws_ workspace ID).',
            'VALIDATION_ERROR',
          );
        }
        uid = parsed;
      } else {
        const checked = validateWorkspaceName(input);
        if (!checked.ok) {
          throw new ApiError(400, checked.error, 'VALIDATION_ERROR');
        }
        uid = deriveWorkspaceId(checked.workspaceName);
        fallbackName = checked.workspaceName;
      }

      if (activeUidRef.current && activeUidRef.current !== uid) {
        clearSessionState();
      }

      activeUidRef.current = uid;
      activeNameRef.current = fallbackName;
      setActiveWorkspaceContext(uid);
      setLoadingData(true);
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);

      try {
        const profile = await loadExistingWorkspace(uid, fallbackName);
        if (activeUidRef.current !== uid) return;
        appliedThemeForUidRef.current = null;
        activateProfile(profile, fallbackName);
      } catch (err) {
        if (activeUidRef.current === uid) {
          clearSessionState();
        }
        if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          throw new ApiError(
            404,
            mode === 'key'
              ? 'No workspace found for that recovery key. Check the characters and try again.'
              : 'No earlier workspace found for that sync name.',
            'NOT_FOUND',
          );
        }
        throw toUserFacingError(err);
      }
    },
    [activateProfile, clearSessionState],
  );

  const removeLocalWorkspaceFromDevice = useCallback(
    (workspaceId: string) => {
      const wasActive = activeUidRef.current === workspaceId;
      const next = removeLocalWorkspace(workspaceId);
      setLocalWorkspaces(next);
      void writeRegistryIdb(next, wasActive ? null : getActiveWorkspaceId());
      if (wasActive) {
        clearSessionState();
      }
    },
    [clearSessionState],
  );

  const switchWorkspace = useCallback(() => {
    // Only detach the active selection; keep all saved workspaces in the local registry and in the cloud.
    setActiveWorkspaceId(null);
    void writeRegistryIdb(getLocalWorkspaces(), null);
    clearSessionState();
  }, [clearSessionState]);

  const updateProfile = useCallback<AuthDataContextValue['updateProfile']>(
    async (input) => {
      const current = userRef.current;
      if (!current) throw new ApiError(401, 'Open a workspace to continue.', 'UNAUTHORIZED');
      const startThemeSeq = themeSeqRef.current;
      const res = await runMutation((uid) => updateUserProfile(uid, current, input));
      setUser(res.user);
      setData((prev) => (prev ? { ...prev, user: res.user, syncVersion: res.syncVersion } : prev));
      recordWorkspaceOpen(res.user, true);
      if (input.theme && themeSeqRef.current === startThemeSeq) setTheme(input.theme);
    },
    [recordWorkspaceOpen, runMutation],
  );

  const setThemePreference = useCallback(
    async (pref: ThemePreference) => {
      const seq = ++themeSeqRef.current;
      setTheme(pref);
      if (userRef.current) {
        try {
          await updateProfile({ theme: pref });
        } catch (err) {
          if (themeSeqRef.current === seq) {
            pushToast('error', err instanceof Error ? err.message : 'Could not save theme preference.');
          }
        }
      }
    },
    [pushToast, updateProfile],
  );

  const importBackup = useCallback(
    async (parsed: ParsedBackup): Promise<ImportBackupSummary> => {
      const current = dataRef.current;
      if (!current) throw new ApiError(400, 'Workspace data is still loading.', 'NOT_READY');
      return runMutation((uid) => importWorkspaceBackupDoc(uid, parsed, current));
    },
    [runMutation],
  );

  const resetWorkspace = useCallback(async () => {
    const current = dataRef.current;
    if (!current) throw new ApiError(400, 'Workspace data is still loading.', 'NOT_READY');
    await runMutation((uid) => resetWorkspaceDoc(uid, current));
  }, [runMutation]);

  // --- Accounts ---
  const createAccount = useCallback<AuthDataContextValue['createAccount']>(
    async (input, key) => (await runMutation((uid) => createAccountDoc(uid, input, key))).account,
    [runMutation],
  );
  const updateAccount = useCallback<AuthDataContextValue['updateAccount']>(
    async (id, input) => (await runMutation((uid) => updateAccountDoc(uid, id, input))).account,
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
    async (input, key) => (await runMutation((uid) => createCategoryDoc(uid, input, key))).category,
    [runMutation],
  );
  const updateCategory = useCallback<AuthDataContextValue['updateCategory']>(
    async (id, input) => (await runMutation((uid) => updateCategoryDoc(uid, id, input))).category,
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
    async (input, key) => (await runMutation((uid) => createTransactionDoc(uid, input, key))).transaction,
    [runMutation],
  );
  const updateTransaction = useCallback<AuthDataContextValue['updateTransaction']>(
    async (id, input) => (await runMutation((uid) => updateTransactionDoc(uid, id, input))).transaction,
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
    async (input, key) => (await runMutation((uid) => createTransferDoc(uid, input, dataRef.current, key))).transfer,
    [runMutation],
  );
  const updateTransfer = useCallback<AuthDataContextValue['updateTransfer']>(
    async (id, input) => (await runMutation((uid) => updateTransferDoc(uid, id, input, dataRef.current))).transfer,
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
    async (input, key) => (await runMutation((uid) => createUpcomingDoc(uid, input, key))).upcomingExpense,
    [runMutation],
  );
  const updateUpcoming = useCallback<AuthDataContextValue['updateUpcoming']>(
    async (id, input) => (await runMutation((uid) => updateUpcomingDoc(uid, id, input))).upcomingExpense,
    [runMutation],
  );
  const markUpcomingPaid = useCallback<AuthDataContextValue['markUpcomingPaid']>(
    async (id, input) => runMutation((uid) => markUpcomingPaidDoc(uid, id, input)),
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
    async (input, key) => (await runMutation((uid) => createBudgetDoc(uid, input, dataRef.current, key))).budget,
    [runMutation],
  );
  const updateBudget = useCallback<AuthDataContextValue['updateBudget']>(
    async (id, input) => (await runMutation((uid) => updateBudgetDoc(uid, id, input, dataRef.current))).budget,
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
    async (input, key) => (await runMutation((uid) => createLoanDoc(uid, input, key))).loan,
    [runMutation],
  );
  const updateLoan = useCallback<AuthDataContextValue['updateLoan']>(
    async (id, input) => (await runMutation((uid) => updateLoanDoc(uid, id, input))).loan,
    [runMutation],
  );
  const deleteLoan = useCallback<AuthDataContextValue['deleteLoan']>(
    async (id) => {
      await runMutation((uid) => deleteLoanDoc(uid, id, dataRef.current));
    },
    [runMutation],
  );
  const createRepayment = useCallback<AuthDataContextValue['createRepayment']>(
    async (loanId, input) => (await runMutation((uid) => createRepaymentDoc(uid, loanId, input, dataRef.current))).repayment,
    [runMutation],
  );
  const updateRepayment = useCallback<AuthDataContextValue['updateRepayment']>(
    async (id, input) => (await runMutation((uid) => updateRepaymentDoc(uid, id, input, dataRef.current))).repayment,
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
    async (input, key) => (await runMutation((uid) => createDeliveryDoc(uid, input, key))).delivery,
    [runMutation],
  );
  const updateDelivery = useCallback<AuthDataContextValue['updateDelivery']>(
    async (id, input) => (await runMutation((uid) => updateDeliveryDoc(uid, id, input))).delivery,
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
      hasPendingWrites,
      isOnline,
      theme,
      resolvedTheme,
      resolvedDark,
      setThemePreference,
      localWorkspaces,
      createNewWorkspace,
      selectLocalWorkspace,
      restoreWorkspaceByKey,
      removeLocalWorkspaceFromDevice,
      switchWorkspace,
      updateProfile,
      refreshAll,
      importBackup,
      resetWorkspace,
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
      createNewWorkspace,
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
      hasPendingWrites,
      importBackup,
      isOnline,
      lastSyncedAt,
      loadingData,
      localWorkspaces,
      markUpcomingPaid,
      refreshAll,
      removeLocalWorkspaceFromDevice,
      resetWorkspace,
      resolvedDark,
      resolvedTheme,
      restoreWorkspaceByKey,
      selectLocalWorkspace,
      setThemePreference,
      switchWorkspace,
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
