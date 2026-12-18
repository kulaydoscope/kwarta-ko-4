import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ApiError, triggerBlobDownload } from '../lib/api.ts';
import { indexedDbCacheEnabled } from '../lib/firebase.ts';
import { listAuditLogs, type AuditLogRow } from '../lib/firestore-store.ts';
import { MAX_BACKUP_BYTES, parseAndValidateBackup, type ParsedBackup } from '../shared/backup.ts';
import { buildSafeCsv, centavosToInputString, getTodayDateString } from '../shared/finance.ts';
import {
  formatRecoveryKey,
  maskRecoveryKey,
  normalizeAvatarStyle,
} from '../shared/workspace.ts';
import {
  AVATAR_STYLES,
  CATEGORY_COLOR_SWATCHES,
  CATEGORY_ICON_OPTIONS,
  CURRENCY_OPTIONS,
  DATE_FORMAT_OPTIONS,
  STORAGE_NOTE_LIMITS,
  type AppRoute,
  type AvatarStyle,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type DateFormatPattern,
  type ThemePreference,
} from '../shared/types.ts';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { CategoryIcon } from '../components/ui/Icons.tsx';
import {
  Button,
  Field,
  FormError,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  Surface,
} from '../components/ui/Primitives.tsx';
import { UserAvatar } from '../components/ui/UserAvatar.tsx';

const THEME_SWATCHES: Array<{
  id: 'light' | 'dark' | 'blue-dark';
  label: string;
  caption: string;
  bg: string;
  card: string;
  ink: string;
  accent: string;
  border: string;
}> = [
  {
    id: 'light',
    label: 'Light',
    caption: 'Crisp porcelain',
    bg: '#F5F5F7',
    card: '#FFFFFF',
    ink: '#111318',
    accent: '#0066CC',
    border: '#E3E5EB',
  },
  {
    id: 'dark',
    label: 'Dark',
    caption: 'True obsidian',
    bg: '#0B0C0E',
    card: '#16181C',
    ink: '#F3F4F6',
    accent: '#4E9FFF',
    border: '#252931',
  },
  {
    id: 'blue-dark',
    label: 'Blue dark',
    caption: 'Midnight navy',
    bg: '#070E1B',
    card: '#0F1C33',
    ink: '#EEF3FC',
    accent: '#5CA4FF',
    border: '#1E3256',
  },
];

export function SettingsPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const {
    user,
    data,
    theme,
    resolvedTheme,
    setThemePreference,
    updateProfile,
    localWorkspaces,
    selectLocalWorkspace,
    removeLocalWorkspaceFromDevice,
    switchWorkspace,
    importBackup,
    resetWorkspace,
    createCategory,
    updateCategory,
    deleteCategory,
  } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const today = getTodayDateString();

  // Profile & preferences
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>(normalizeAvatarStyle(user?.avatarStyle));
  const [currencyCode, setCurrencyCode] = useState<CurrencyCode>(user?.currencyCode ?? 'PHP');
  const [dateFormat, setDateFormat] = useState<DateFormatPattern>(user?.dateFormat ?? 'MMM d, yyyy');
  const [savingProfile, setSavingProfile] = useState(false);

  // Recovery key & workspaces
  const [showRecoveryKey, setShowRecoveryKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // Categories
  const [catKindTab, setCatKindTab] = useState<CategoryKind>('expense');
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<CategoryKind>('expense');
  const [catColor, setCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);
  const [catIcon, setCatIcon] = useState('tag');
  const [savingCat, setSavingCat] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  const [deletingCat, setDeletingCat] = useState<Category | null>(null);
  const [deleteCatConflict, setDeleteCatConflict] = useState<string | null>(null);
  const [reassignToId, setReassignToId] = useState('');
  const [deleteCatLoading, setDeleteCatLoading] = useState(false);

  // Import JSON backup
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Reset workspace
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Audit log
  const [logs, setLogs] = useState<AuditLogRow[] | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setAvatarStyle(normalizeAvatarStyle(user.avatarStyle));
      setCurrencyCode(user.currencyCode);
      setDateFormat(user.dateFormat);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.displayName, user?.avatarStyle, user?.currencyCode, user?.dateFormat]);

  const importDuplicateEstimate = useMemo(() => {
    if (!pendingBackup || !data) return { willAdd: 0, willSkip: 0 };
    const sets = {
      accounts: new Set(data.accounts.map((a) => a.id)),
      categories: new Set(data.categories.map((c) => c.id)),
      transactions: new Set(data.transactions.map((t) => t.id)),
      transfers: new Set(data.transfers.map((t) => t.id)),
      upcomingExpenses: new Set(data.upcomingExpenses.map((u) => u.id)),
      budgets: new Set(data.budgets.map((b) => b.id)),
      loans: new Set(data.loans.map((l) => l.id)),
      loanRepayments: new Set(data.loanRepayments.map((r) => r.id)),
      deliveries: new Set(data.deliveries.map((d) => d.id)),
    };
    let willAdd = 0;
    let willSkip = 0;
    const countList = (list: Array<{ id: string }>, set: Set<string>) => {
      for (const item of list) {
        if (set.has(item.id)) willSkip += 1;
        else willAdd += 1;
      }
    };
    countList(pendingBackup.accounts, sets.accounts);
    countList(pendingBackup.categories, sets.categories);
    countList(pendingBackup.transactions, sets.transactions);
    countList(pendingBackup.transfers, sets.transfers);
    countList(pendingBackup.upcomingExpenses, sets.upcomingExpenses);
    countList(pendingBackup.budgets, sets.budgets);
    countList(pendingBackup.loans, sets.loans);
    countList(pendingBackup.loanRepayments, sets.loanRepayments);
    countList(pendingBackup.deliveries, sets.deliveries);
    return { willAdd, willSkip };
  }, [data, pendingBackup]);

  if (!user || !data) return null;

  const totalRecords =
    data.accounts.length +
    data.transactions.length +
    data.transfers.length +
    data.upcomingExpenses.length +
    data.budgets.length +
    data.loans.length +
    data.loanRepayments.length +
    data.deliveries.length;

  const formattedKey = formatRecoveryKey(user.id);
  const maskedKey = maskRecoveryKey(user.id);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      pushToast('error', 'Display name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({ displayName: trimmed, avatarStyle, currencyCode, dateFormat });
      pushToast('success', 'Profile and preferences saved.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyRecoveryKey = async () => {
    try {
      await navigator.clipboard.writeText(formattedKey);
      setCopiedKey(true);
      pushToast('success', 'Recovery key copied.');
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      setShowRecoveryKey(true);
      pushToast('info', 'Select and copy the revealed recovery key.');
    }
  };

  const handleSwitchLocal = async (workspaceId: string) => {
    if (switchingId || workspaceId === user.id) return;
    setSwitchingId(workspaceId);
    try {
      await selectLocalWorkspace(workspaceId);
      setShowRecoveryKey(false);
      setLogs(null);
      pushToast('success', 'Switched workspace.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to open workspace.');
    } finally {
      setSwitchingId(null);
    }
  };

  const handleRemoveLocal = (workspaceId: string, label: string) => {
    const isCurrent = workspaceId === user.id;
    removeLocalWorkspaceFromDevice(workspaceId);
    pushToast('info', `Removed ${label} from this device. Cloud records remain intact.`);
    if (isCurrent) {
      onNavigate('/welcome');
    }
  };

  const handleCreateNewWorkspace = () => {
    switchWorkspace();
    onNavigate('/welcome');
  };

  const openCreateCat = () => {
    setEditingCat(null);
    setCatName('');
    setCatKind(catKindTab);
    setCatColor(CATEGORY_COLOR_SWATCHES[0]);
    setCatIcon('tag');
    setCatError(null);
    setCatModalOpen(true);
  };

  const openEditCat = (cat: Category) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatKind(cat.kind);
    setCatColor(cat.color);
    setCatIcon(cat.icon);
    setCatError(null);
    setCatModalOpen(true);
  };

  const handleSaveCat = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (savingCat) return;
    setCatError(null);
    const trimmed = catName.trim();
    if (!trimmed) {
      setCatError('Enter a category name.');
      return;
    }
    setSavingCat(true);
    try {
      if (editingCat) {
        await updateCategory(editingCat.id, {
          name: trimmed,
          color: catColor,
          icon: catIcon,
          expectedVersion: editingCat.version,
        });
        pushToast('success', 'Category updated.');
      } else {
        await createCategory({ name: trimmed, kind: catKind, color: catColor, icon: catIcon });
        pushToast('success', 'Category created.');
      }
      setCatModalOpen(false);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Unable to save category.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleToggleArchiveCat = async (cat: Category) => {
    try {
      await updateCategory(cat.id, { isArchived: !cat.isArchived, expectedVersion: cat.version });
      pushToast('success', cat.isArchived ? `${cat.name} restored.` : `${cat.name} archived.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to update category.');
    }
  };

  const handleDeleteCat = async (opts?: { archive?: boolean; reassignTo?: string }) => {
    if (!deletingCat) return;
    setDeleteCatLoading(true);
    try {
      await deleteCategory(deletingCat.id, opts);
      pushToast(
        'success',
        opts?.archive
          ? `${deletingCat.name} archived.`
          : opts?.reassignTo
            ? `${deletingCat.name} removed and records reassigned.`
            : `${deletingCat.name} deleted.`,
      );
      setDeletingCat(null);
      setDeleteCatConflict(null);
      setReassignToId('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDeleteCatConflict(
          err.message ||
            'This category is referenced by saved records. Choose a replacement category to reassign them, or archive it instead.',
        );
      } else {
        pushToast('error', err instanceof Error ? err.message : 'Unable to delete category.');
        setDeletingCat(null);
      }
    } finally {
      setDeleteCatLoading(false);
    }
  };

  const handleExportJson = () => {
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      application: 'KwartaKo',
      profile: {
        displayName: user.displayName,
        avatarStyle: normalizeAvatarStyle(user.avatarStyle),
        currencyCode: user.currencyCode,
        dateFormat: user.dateFormat,
      },
      accounts: data.accounts,
      categories: data.categories,
      transactions: data.transactions,
      transfers: data.transfers,
      upcomingExpenses: data.upcomingExpenses,
      budgets: data.budgets,
      loans: data.loans,
      loanRepayments: data.loanRepayments,
      deliveries: data.deliveries,
    };
    triggerBlobDownload(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
      `kwartako-backup-${today}.json`,
    );
    pushToast('success', 'JSON backup downloaded.');
  };

  const handleExportAllTransactions = () => {
    const catMap = new Map(data.categories.map((c) => [c.id, c.name]));
    const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));
    const csv = buildSafeCsv(
      ['Date', 'Type', 'Title', 'Category', 'Account', 'Status', 'Amount', 'Currency', 'Notes'],
      data.transactions.map((tx) => [
        tx.transactionDate,
        tx.kind,
        tx.title,
        tx.categoryId ? catMap.get(tx.categoryId) ?? 'Uncategorized' : 'Uncategorized',
        tx.accountId ? accMap.get(tx.accountId) ?? 'Unassigned' : 'Unassigned',
        tx.paymentStatus,
        centavosToInputString(tx.amountCentavos),
        user.currencyCode,
        tx.notes,
      ]),
    );
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `kwartako-transactions-${today}.csv`);
  };

  const handleExportDeliveries = () => {
    const csv = buildSafeCsv(
      ['Platform', 'Product', 'Order Ref', 'Order Date', 'ETA', 'Received', 'Status', 'Amount', 'Currency', 'Notes'],
      data.deliveries.map((d) => [
        d.platform,
        d.productName,
        d.orderRef,
        d.orderDate,
        d.expectedArrivalDate ?? '',
        d.actualArrivalDate ?? '',
        d.status,
        centavosToInputString(d.amountCentavos),
        user.currencyCode,
        d.notes,
      ]),
    );
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `kwartako-deliveries-${today}.csv`);
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      pushToast('error', 'Backup file exceeds the 5 MB limit.');
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackup(text);
      setImportError(null);
      setPendingBackup(parsed);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to read backup file.');
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingBackup || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const summary = await importBackup(pendingBackup);
      setPendingBackup(null);
      pushToast(
        'success',
        summary.added > 0
          ? `Imported ${summary.added} record${summary.added === 1 ? '' : 's'}${summary.skipped > 0 ? ` (${summary.skipped} skipped)` : ''}.`
          : `No new records imported (${summary.skipped} already present or skipped).`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmReset = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET' || resetting) return;
    setResetting(true);
    setResetError(null);
    try {
      await resetWorkspace();
      setResetOpen(false);
      setResetConfirmText('');
      pushToast('success', 'Workspace records cleared. Default categories were preserved.');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to reset workspace.');
    } finally {
      setResetting(false);
    }
  };

  const loadAuditLogs = async () => {
    setLogsLoading(true);
    try {
      const rows = await listAuditLogs(user.id);
      setLogs(rows);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load activity log.');
    } finally {
      setLogsLoading(false);
    }
  };

  const visibleCategories = data.categories
    .filter((c) => c.kind === catKindTab)
    .sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.name.localeCompare(b.name));

  const replacementCandidates = deletingCat
    ? data.categories.filter((c) => c.kind === deletingCat.kind && c.id !== deletingCat.id && !c.isArchived)
    : [];

  return (
    <div className="mx-auto max-w-[880px] space-y-8">
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, appearance, workspaces, categories, and backups."
      />

      {/* 1. Profile & preferences */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-xs font-medium text-kk-muted">Profile &amp; preferences</h2>
        <Surface padding="lg">
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <UserAvatar name={displayName || user.displayName} styleId={avatarStyle} size="lg" />
              <div className="space-y-2">
                <p className="text-[13px] font-medium text-kk-ink-2">Avatar style</p>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Avatar style">
                  {AVATAR_STYLES.map((swatch) => {
                    const selected = swatch.id === avatarStyle;
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        aria-label={`Avatar style: ${swatch.label}`}
                        aria-pressed={selected}
                        onClick={() => setAvatarStyle(swatch.id)}
                        className={`h-7 w-7 rounded-full transition-transform ${
                          selected ? 'scale-110 ring-2 ring-kk-accent ring-offset-2 ring-offset-kk-surface' : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: swatch.bg }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field
                label="Display name"
                htmlFor={`${baseId}-display-name`}
                required
                hint="Updates your greeting without creating a new workspace."
              >
                <Input
                  id={`${baseId}-display-name`}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={100}
                />
              </Field>

              <Field label="Currency format" htmlFor={`${baseId}-currency`}>
                <Select
                  id={`${baseId}-currency`}
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value as CurrencyCode)}
                >
                  {CURRENCY_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Date format" htmlFor={`${baseId}-date-fmt`}>
                <Select
                  id={`${baseId}-date-fmt`}
                  value={dateFormat}
                  onChange={(e) => setDateFormat(e.target.value as DateFormatPattern)}
                >
                  {DATE_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="flex justify-end">
              <Button type="submit" loading={savingProfile}>
                Save preferences
              </Button>
            </div>
          </form>
        </Surface>
      </section>

      {/* 2. Appearance */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-xs font-medium text-kk-muted">Appearance</h2>
        <Surface padding="lg" className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-kk-ink">Theme</p>
              <p className="text-xs text-kk-muted">
                Choose Light, Dark, Blue dark, or match your device automatically.
              </p>
            </div>
            <SegmentedControl<ThemePreference>
              ariaLabel="Theme preference"
              value={theme}
              onChange={(next) => void setThemePreference(next)}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'blue-dark', label: 'Blue dark' },
                { value: 'system', label: 'System' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {THEME_SWATCHES.map((swatch) => {
              const active = theme === swatch.id || (theme === 'system' && resolvedTheme === swatch.id);
              return (
                <button
                  key={swatch.id}
                  type="button"
                  onClick={() => void setThemePreference(swatch.id)}
                  className={`flex flex-col rounded-[16px] border p-3 text-left transition-all ${
                    active ? 'border-kk-accent ring-2 ring-kk-accent/20' : 'border-kk-border hover:border-kk-border-strong'
                  }`}
                >
                  <div
                    className="h-14 w-full rounded-[10px] border p-2"
                    style={{ backgroundColor: swatch.bg, borderColor: swatch.border }}
                    aria-hidden="true"
                  >
                    <div
                      className="flex h-full items-center justify-between rounded-[6px] border px-2"
                      style={{ backgroundColor: swatch.card, borderColor: swatch.border }}
                    >
                      <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: swatch.ink, opacity: 0.8 }} />
                      <span className="h-2.5 w-6 rounded-full" style={{ backgroundColor: swatch.accent }} />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between">
                    <span className="text-xs font-medium text-kk-ink">{swatch.label}</span>
                    <span className="text-[11px] text-kk-muted">{swatch.caption}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </Surface>
      </section>

      {/* 3. Workspaces & storage */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-xs font-medium text-kk-muted">Workspaces &amp; storage</h2>
        <Surface padding="none" className="divide-y divide-kk-divider overflow-hidden">
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3 sm:p-6">
            <div>
              <p className="text-xs text-kk-muted">Cloud database</p>
              <p className="mt-1 text-sm font-medium text-kk-ink">Firebase Cloud Firestore</p>
              <p className="text-[11px] text-kk-muted">Free tier · up to {STORAGE_NOTE_LIMITS.dbStorageGb} GB</p>
            </div>
            <div>
              <p className="text-xs text-kk-muted">Offline cache</p>
              <p className="mt-1 text-sm font-medium text-kk-ink">
                {indexedDbCacheEnabled ? 'IndexedDB active' : 'Online only'}
              </p>
              <p className="text-[11px] text-kk-muted">
                {indexedDbCacheEnabled ? 'Changes queue offline and sync later' : 'Browser blocked local IndexedDB'}
              </p>
            </div>
            <div>
              <p className="text-xs text-kk-muted">Saved records</p>
              <p className="mt-1 text-sm font-medium tabular-nums text-kk-ink">
                {totalRecords} {totalRecords === 1 ? 'record' : 'records'}
              </p>
              <p className="text-[11px] text-kk-muted tabular-nums">
                {data.categories.length} categories · sync v{data.syncVersion}
              </p>
            </div>
          </div>

          <div className="space-y-3 p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm font-medium text-kk-ink">Private recovery key</p>
                <p className="mt-0.5 max-w-lg text-xs leading-relaxed text-kk-muted">
                  Use this key on another device under Restore workspace to open your exact records. Because KwartaKo uses no password or sign-in, keep this key private—anyone with it can open and edit this workspace.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button variant="secondary" size="sm" onClick={() => setShowRecoveryKey((s) => !s)}>
                  {showRecoveryKey ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                  {showRecoveryKey ? 'Hide' : 'Show'}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void handleCopyRecoveryKey()}>
                  {copiedKey ? <Check className="h-3.5 w-3.5 text-kk-positive" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  {copiedKey ? 'Copied' : 'Copy key'}
                </Button>
              </div>
            </div>
            <div
              data-testid="recovery-key-value"
              className="select-all break-all rounded-[12px] bg-kk-bg px-3.5 py-2.5 font-mono text-xs text-kk-ink"
            >
              {showRecoveryKey ? formattedKey : maskedKey}
            </div>
          </div>

          <div className="space-y-3 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-kk-ink">Workspaces on this device</p>
                <p className="text-xs text-kk-muted">
                  Each workspace has its own isolated storage, even if two use the same name.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={handleCreateNewWorkspace}>
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                Switch / create new
              </Button>
            </div>

            <div className="divide-y divide-kk-divider rounded-[14px] bg-kk-bg px-3.5">
              {localWorkspaces.map((entry) => {
                const isCurrent = entry.workspaceId === user.id;
                return (
                  <div key={entry.workspaceId} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar name={entry.displayName} styleId={entry.avatarStyle} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-kk-ink">
                          {entry.displayName}
                        </p>
                        <p className="truncate text-xs text-kk-muted">
                          {isCurrent ? 'Active workspace' : 'Saved on this device'} · …{entry.workspaceId.slice(-4).toUpperCase()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isCurrent && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={switchingId === entry.workspaceId}
                          onClick={() => void handleSwitchLocal(entry.workspaceId)}
                        >
                          Switch
                        </Button>
                      )}
                      {(localWorkspaces.length > 1 || !isCurrent) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveLocal(entry.workspaceId, entry.displayName)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Surface>
      </section>

      {/* 4. Categories */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-xs font-medium text-kk-muted">Categories</h2>
        <Surface padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl<CategoryKind>
              ariaLabel="Category type"
              value={catKindTab}
              onChange={setCatKindTab}
              options={[
                { value: 'expense', label: 'Expense' },
                { value: 'income', label: 'Income' },
              ]}
            />
            <Button variant="secondary" size="sm" onClick={openCreateCat}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New category
            </Button>
          </div>

          <div className="divide-y divide-kk-divider">
            {visibleCategories.map((cat) => (
              <div
                key={cat.id}
                className={`flex items-center justify-between gap-3 py-2.5 ${cat.isArchived ? 'opacity-60' : ''}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-white"
                    style={{ backgroundColor: cat.color }}
                  >
                    <CategoryIcon name={cat.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-kk-ink">{cat.name}</p>
                    <p className="text-xs text-kk-muted">
                      {cat.isArchived ? 'Archived' : cat.isDefault ? 'Default' : 'Custom'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Edit ${cat.name}`}
                    onClick={() => openEditCat(cat)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-kk-muted hover:bg-kk-surface-2 hover:text-kk-ink"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={cat.isArchived ? `Restore ${cat.name}` : `Archive ${cat.name}`}
                    onClick={() => void handleToggleArchiveCat(cat)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-kk-muted hover:bg-kk-surface-2 hover:text-kk-ink"
                  >
                    {cat.isArchived ? (
                      <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${cat.name}`}
                    onClick={() => {
                      setDeletingCat(cat);
                      setDeleteCatConflict(null);
                      setReassignToId('');
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-kk-muted hover:bg-kk-danger-soft hover:text-kk-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Surface>
      </section>

      {/* 5. Backup, import & reset */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-xs font-medium text-kk-muted">Backup &amp; data</h2>
        <Surface padding="none" className="divide-y divide-kk-divider overflow-hidden">
          <div className="space-y-3 p-5 sm:p-6">
            <div>
              <p className="text-sm font-medium text-kk-ink">Export records</p>
              <p className="text-xs text-kk-muted">
                Download a structured JSON backup of this workspace or CSV spreadsheets. Uploaded receipt files are excluded from JSON exports.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={handleExportJson}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Full JSON backup
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExportAllTransactions}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Transactions CSV
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExportDeliveries}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Deliveries CSV
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="text-sm font-medium text-kk-ink">Import JSON backup</p>
              <p className="text-xs text-kk-muted">
                Restore records from a KwartaKo JSON backup (up to 5 MB). Existing IDs are skipped safely so nothing is duplicated.
              </p>
            </div>
            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleSelectBackupFile(e)}
                className="sr-only"
                aria-label="Import JSON backup file"
              />
              <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import JSON backup
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="text-sm font-medium text-kk-danger">Reset this workspace</p>
              <p className="text-xs text-kk-muted">
                Permanently deletes all accounts, transactions, transfers, upcoming bills, budgets, loans, deliveries, and custom categories in this workspace only.
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setResetConfirmText('');
                setResetError(null);
                setResetOpen(true);
              }}
            >
              Reset workspace
            </Button>
          </div>
        </Surface>
      </section>

      {/* 6. Install app & recent activity */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-xs font-medium text-kk-muted">App &amp; activity</h2>
        <Surface padding="none" className="divide-y divide-kk-divider overflow-hidden">
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="text-sm font-medium text-kk-ink">Install KwartaKo</p>
              <p className="text-xs text-kk-muted">
                Add KwartaKo to your home screen or desktop as a Progressive Web App.
              </p>
            </div>
            <PWAInstallButton variant="primary" showAlwaysGuide />
          </div>

          <div className="space-y-3 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-kk-muted" aria-hidden="true" />
                <p className="text-sm font-medium text-kk-ink">Recent activity</p>
              </div>
              <Button variant="secondary" size="sm" loading={logsLoading} onClick={() => void loadAuditLogs()}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {logs ? 'Refresh log' : 'View recent activity'}
              </Button>
            </div>

            {logs && (
              <div className="max-h-60 divide-y divide-kk-divider overflow-y-auto rounded-[12px] bg-kk-bg px-3.5 text-xs">
                {logs.length === 0 ? (
                  <p className="py-4 text-center text-kk-muted">No recent activity recorded yet.</p>
                ) : (
                  logs.map((row) => (
                    <div key={row.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="font-medium text-kk-ink">
                        {row.action.replace(/_/g, ' ')} · <span className="font-normal text-kk-muted">{row.entityType}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-kk-muted">
                        {new Date(row.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </Surface>
      </section>

      {/* Add/Edit Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => !savingCat && setCatModalOpen(false)}
        title={editingCat ? 'Edit category' : 'New category'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCatModalOpen(false)} disabled={savingCat}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveCat()} loading={savingCat}>
              {editingCat ? 'Save changes' : 'Create category'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSaveCat(e)} className="space-y-4">
          <FormError message={catError} />
          <Field label="Category name" htmlFor={`${baseId}-cat-name`} required>
            <Input
              id={`${baseId}-cat-name`}
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="e.g. Coffee"
              maxLength={60}
            />
          </Field>
          {!editingCat && (
            <Field label="Type" htmlFor={`${baseId}-cat-kind`}>
              <Select
                id={`${baseId}-cat-kind`}
                value={catKind}
                onChange={(e) => setCatKind(e.target.value as CategoryKind)}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </Select>
            </Field>
          )}
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-kk-ink-2">Color</p>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Color ${hex}`}
                  onClick={() => setCatColor(hex)}
                  className={`h-7 w-7 rounded-full ${catColor === hex ? 'ring-2 ring-kk-accent ring-offset-2 ring-offset-kk-surface' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-kk-ink-2">Icon</p>
            <div className="grid grid-cols-5 gap-1.5">
              {CATEGORY_ICON_OPTIONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  aria-label={`Icon ${icon}`}
                  onClick={() => setCatIcon(icon)}
                  className={`flex h-9 items-center justify-center rounded-[10px] border transition-colors ${
                    catIcon === icon
                      ? 'border-kk-accent bg-kk-accent-soft text-kk-accent-ink'
                      : 'border-kk-border bg-kk-bg text-kk-muted hover:text-kk-ink'
                  }`}
                >
                  <CategoryIcon name={icon} className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Delete Category Modal */}
      <Modal
        open={Boolean(deletingCat)}
        onClose={() => !deleteCatLoading && setDeletingCat(null)}
        title={`Delete ${deletingCat?.name ?? 'category'}`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeletingCat(null)} disabled={deleteCatLoading}>
              Cancel
            </Button>
            {deleteCatConflict ? (
              <>
                <Button variant="secondary" loading={deleteCatLoading} onClick={() => void handleDeleteCat({ archive: true })}>
                  Archive instead
                </Button>
                <Button
                  variant="danger"
                  loading={deleteCatLoading}
                  disabled={!reassignToId}
                  onClick={() => void handleDeleteCat({ reassignTo: reassignToId })}
                >
                  Reassign &amp; delete
                </Button>
              </>
            ) : (
              <Button variant="danger" loading={deleteCatLoading} onClick={() => void handleDeleteCat()}>
                Delete
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3 text-sm text-kk-ink-2">
          {deleteCatConflict ? (
            <>
              <FormError message={deleteCatConflict} />
              <Field label="Reassign records to" htmlFor={`${baseId}-reassign`}>
                <Select
                  id={`${baseId}-reassign`}
                  value={reassignToId}
                  onChange={(e) => setReassignToId(e.target.value)}
                >
                  <option value="">Select a replacement category…</option>
                  {replacementCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          ) : (
            <p>
              Remove <strong>{deletingCat?.name}</strong> from your categories? If existing records use it, you can reassign or archive it safely.
            </p>
          )}
        </div>
      </Modal>

      {/* Import Backup Preview Modal */}
      <Modal
        open={Boolean(pendingBackup)}
        onClose={() => !importing && setPendingBackup(null)}
        title="Import JSON backup"
        description={
          pendingBackup?.exportedAt
            ? `Exported ${new Date(pendingBackup.exportedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
            : 'Review what will be added to this workspace.'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPendingBackup(null)} disabled={importing}>
              Cancel
            </Button>
            <Button onClick={() => void handleConfirmImport()} loading={importing} disabled={importDuplicateEstimate.willAdd === 0}>
              Import {importDuplicateEstimate.willAdd} {importDuplicateEstimate.willAdd === 1 ? 'record' : 'records'}
            </Button>
          </>
        }
      >
        {pendingBackup && (
          <div className="space-y-4 text-sm">
            <FormError message={importError} />
            <div className="flex items-center justify-between rounded-[12px] bg-kk-bg px-3.5 py-2.5 text-xs">
              <span className="text-kk-muted">New records to add</span>
              <span className="font-medium tabular-nums text-kk-positive">{importDuplicateEstimate.willAdd}</span>
            </div>
            <div className="flex items-center justify-between rounded-[12px] bg-kk-bg px-3.5 py-2.5 text-xs">
              <span className="text-kk-muted">Existing duplicates (skipped)</span>
              <span className="font-medium tabular-nums text-kk-ink">{importDuplicateEstimate.willSkip}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t border-kk-divider pt-3 text-xs">
              {[
                ['Accounts', pendingBackup.counts.accounts],
                ['Categories', pendingBackup.counts.categories],
                ['Transactions', pendingBackup.counts.transactions],
                ['Transfers', pendingBackup.counts.transfers],
                ['Upcoming bills', pendingBackup.counts.upcomingExpenses],
                ['Budgets', pendingBackup.counts.budgets],
                ['Loans', pendingBackup.counts.loans],
                ['Repayments', pendingBackup.counts.loanRepayments],
                ['Deliveries', pendingBackup.counts.deliveries],
              ].map(([label, count]) => (
                <div key={String(label)} className="flex justify-between">
                  <dt className="text-kk-muted">{label}</dt>
                  <dd className="font-medium tabular-nums text-kk-ink">{count}</dd>
                </div>
              ))}
            </dl>
            {pendingBackup.counts.ignoredInvalid > 0 && (
              <p className="text-xs text-kk-warning">
                {pendingBackup.counts.ignoredInvalid} invalid or incomplete {pendingBackup.counts.ignoredInvalid === 1 ? 'entry was' : 'entries were'} ignored during validation.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Reset Workspace Confirmation Modal */}
      <Modal
        open={resetOpen}
        onClose={() => !resetting && setResetOpen(false)}
        title="Reset workspace"
        description="This clears every record inside the active workspace only. Other workspaces on this device are unaffected."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetOpen(false)} disabled={resetting}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={resetting}
              disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
              onClick={() => void handleConfirmReset()}
            >
              Confirm reset
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormError message={resetError} />
          <p className="text-sm leading-relaxed text-kk-ink-2">
            Consider exporting a full JSON backup first. Type <strong>RESET</strong> below to permanently delete all records in <strong>{user.displayName}</strong>&apos;s workspace.
          </p>
          <Field label="Type RESET to confirm" htmlFor={`${baseId}-reset-input`} required>
            <Input
              id={`${baseId}-reset-input`}
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="RESET"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
