import React, { useEffect, useId, useState } from 'react';
import { Archive, ArchiveRestore, Download, LogOut, Pencil, Plus, Shield, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ApiError, apiRequest, triggerBlobDownload } from '../lib/api.ts';
import { buildSafeCsv, centavosToInputString, getTodayDateString } from '../shared/finance.ts';
import {
  CATEGORY_COLOR_SWATCHES,
  CATEGORY_ICON_OPTIONS,
  CURRENCY_OPTIONS,
  DATE_FORMAT_OPTIONS,
  type AppRoute,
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

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
}

export function SettingsPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const {
    user,
    data,
    theme,
    setThemePreference,
    updateProfile,
    changePassword,
    logout,
    logoutAllSessions,
    createCategory,
    updateCategory,
    deleteCategory,
  } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const today = getTodayDateString();

  // Profile & preferences
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [currencyCode, setCurrencyCode] = useState<CurrencyCode>(user?.currencyCode ?? 'PHP');
  const [dateFormat, setDateFormat] = useState<DateFormatPattern>(user?.dateFormat ?? 'MMM d, yyyy');
  const [savingProfile, setSavingProfile] = useState(false);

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

  // Security
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[] | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setCurrencyCode(user.currencyCode);
      setDateFormat(user.dateFormat);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.displayName, user?.currencyCode, user?.dateFormat]);

  if (!user || !data) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      pushToast('error', 'Display name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({ displayName: trimmed, currencyCode, dateFormat });
      pushToast('success', 'Profile and preferences saved.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingProfile(false);
    }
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

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 10) {
      setPasswordError('New password must be at least 10 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast('success', 'Password updated and other sessions revoked.');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const loadAuditLogs = async () => {
    setLogsLoading(true);
    try {
      const res = await apiRequest<{ logs: AuditLogRow[] }>('/api/auth/audit-logs', { method: 'GET' });
      setLogs(res.logs);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load activity log.');
    } finally {
      setLogsLoading(false);
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      application: 'KwartaKo',
      profile: {
        displayName: user.displayName,
        email: user.email,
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

  const handleSignOut = async () => {
    await logout();
    onNavigate('/');
  };

  const handleSignOutAll = async () => {
    try {
      await logoutAllSessions();
      onNavigate('/');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to revoke sessions.');
    }
  };

  const visibleCategories = data.categories
    .filter((c) => c.kind === catKindTab)
    .sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.name.localeCompare(b.name));

  const replacementCandidates = deletingCat
    ? data.categories.filter((c) => c.kind === deletingCat.kind && c.id !== deletingCat.id && !c.isArchived)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, appearance, currency, categories, backups, installability, and account security."
      />

      {/* Profile & Display Preferences */}
      <Surface padding="md">
        <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Profile &amp; preferences</h2>
        <p className="mt-0.5 text-xs text-[#6B7570] dark:text-[#8B948F]">
          Signed in with {user.authProvider === 'google' ? 'Google' : 'email and password'} · synced across devices.
        </p>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Display name" htmlFor={`${baseId}-name`} required>
            <Input
              id={`${baseId}-name`}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>
          <Field label="Email address" htmlFor={`${baseId}-email`}>
            <Input id={`${baseId}-email`} value={user.email} disabled />
          </Field>
          <Field label="Currency format" htmlFor={`${baseId}-currency`}>
            <Select
              id={`${baseId}-currency`}
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value as CurrencyCode)}
            >
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date format" htmlFor={`${baseId}-datefmt`}>
            <Select
              id={`${baseId}-datefmt`}
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value as DateFormatPattern)}
            >
              {DATE_FORMAT_OPTIONS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-center justify-between gap-4 sm:col-span-2">
            <div>
              <p className="text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Appearance</p>
              <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Saved to your profile and synced across devices.</p>
            </div>
            <SegmentedControl<ThemePreference>
              ariaLabel="Theme preference"
              value={theme}
              onChange={(pref) => void setThemePreference(pref)}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'system', label: 'System' },
              ]}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" loading={savingProfile}>
              Save preferences
            </Button>
          </div>
        </form>
      </Surface>

      {/* Categories */}
      <Surface padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Categories</h2>
            <p className="mt-0.5 text-xs text-[#6B7570] dark:text-[#8B948F]">
              Add, rename, or archive categories. Deleting an in-use category safely offers reassignment or archiving.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={openCreateCat}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add category
          </Button>
        </div>

        <SegmentedControl<CategoryKind>
          ariaLabel="Category kind"
          value={catKindTab}
          onChange={setCatKindTab}
          options={[
            { value: 'expense', label: 'Expense categories' },
            { value: 'income', label: 'Income categories' },
          ]}
        />

        <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
          {visibleCategories.map((cat) => (
            <li
              key={cat.id}
              className={`flex items-center justify-between gap-3 py-2.5 ${cat.isArchived ? 'opacity-65' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: cat.color }}
                >
                  <CategoryIcon name={cat.icon} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">{cat.name}</p>
                  <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">
                    {cat.isDefault ? 'Default' : 'Custom'}
                    {cat.isArchived ? ' · Archived' : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditCat(cat)}
                  aria-label={`Edit ${cat.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleArchiveCat(cat)}
                  aria-label={cat.isArchived ? `Restore ${cat.name}` : `Archive ${cat.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                >
                  {cat.isArchived ? (
                    <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeletingCat(cat);
                    setDeleteCatConflict(null);
                    setReassignToId('');
                  }}
                  aria-label={`Delete ${cat.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#FCEAEA] hover:text-[#B91C1C] dark:text-[#9DA6A1] dark:hover:bg-[#3A1E1E] dark:hover:text-[#F87171]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Surface>

      {/* Installable Web App & Data Export */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Surface padding="md" className="space-y-3">
          <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Install KwartaKo</h2>
          <p className="text-sm leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">
            KwartaKo is an installable Progressive Web App (PWA) for Windows, Android, and iOS home screens. It is not a native Apple App Store or Google Play binary.
          </p>
          <p className="text-xs leading-relaxed text-[#6B7570] dark:text-[#8B948F]">
            Only the app shell is cached for offline loading; all private financial records stay in your PostgreSQL database and require an active connection to sync.
          </p>
          <div className="pt-1">
            <PWAInstallButton variant="primary" showAlwaysGuide />
          </div>
        </Surface>

        <Surface padding="md" className="space-y-3">
          <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Export your data</h2>
          <p className="text-sm leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">
            Download copies of your saved records anytime in CSV format or a structured JSON backup (attachments are downloaded individually from their records).
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={handleExportAllTransactions}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Transactions CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportDeliveries}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Deliveries CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportJson}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Full JSON backup
            </Button>
          </div>
        </Surface>
      </div>

      {/* Security & Sessions */}
      <Surface padding="md" className="space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="h-4.5 w-4.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">Security &amp; sessions</h2>
        </div>

        {user.authProvider === 'password' ? (
          <form onSubmit={(e) => void handleChangePassword(e)} className="max-w-lg space-y-3.5">
            <FormError message={passwordError} />
            <Field label="Current password" htmlFor={`${baseId}-curpw`} required>
              <Input
                id={`${baseId}-curpw`}
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <Field label="New password" htmlFor={`${baseId}-newpw`} required hint="At least 10 characters.">
                <Input
                  id={`${baseId}-newpw`}
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </Field>
              <Field label="Confirm new password" htmlFor={`${baseId}-confpw`} required>
                <Input
                  id={`${baseId}-confpw`}
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </Field>
            </div>
            <Button type="submit" variant="secondary" loading={savingPassword}>
              Update password
            </Button>
          </form>
        ) : (
          <p className="text-sm text-[#5C6660] dark:text-[#9DA6A1]">
            Your sign-in credentials are managed by Google. Manage your password and 2-step verification in your Google Account settings.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5 border-t border-[#ECE8DE] pt-4 dark:border-[#29302C]">
          <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void handleSignOutAll()}>
            Sign out all devices
          </Button>
          <Button variant="ghost" size="sm" loading={logsLoading} onClick={() => void loadAuditLogs()}>
            {logs ? 'Refresh activity log' : 'View recent activity'}
          </Button>
        </div>

        {logs && (
          <div className="rounded-xl bg-[#FAF9F5] p-4 dark:bg-[#171B19]">
            <p className="mb-2 text-xs font-semibold text-[#2E3632] dark:text-[#D5DBD7]">Recent account activity</p>
            {logs.length === 0 ? (
              <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">No recent actions recorded.</p>
            ) : (
              <ul className="max-h-56 divide-y divide-[#ECE8DE] overflow-y-auto text-xs dark:divide-[#29302C]">
                {logs.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="text-[#2E3632] dark:text-[#D5DBD7]">
                      {row.action.replace(/_/g, ' ')} ({row.entityType.replace(/_/g, ' ')})
                    </span>
                    <span className="shrink-0 tabular-nums text-[#6B7570] dark:text-[#8B948F]">
                      {new Date(row.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Surface>

      {/* Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCat ? 'Edit category' : 'Add category'}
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
          <Field label="Category name" htmlFor={`${baseId}-cname`} required>
            <Input
              id={`${baseId}-cname`}
              maxLength={60}
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              autoFocus
            />
          </Field>
          {!editingCat && (
            <Field label="Type" htmlFor={`${baseId}-ckind`}>
              <Select
                id={`${baseId}-ckind`}
                value={catKind}
                onChange={(e) => setCatKind(e.target.value as CategoryKind)}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </Select>
            </Field>
          )}
          <div className="space-y-1.5">
            <span className="block text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Color</span>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Color ${swatch}`}
                  onClick={() => setCatColor(swatch)}
                  className={`h-7 w-7 rounded-full ${
                    catColor === swatch ? 'ring-2 ring-[#161A18] ring-offset-2 dark:ring-[#F2F0EA] dark:ring-offset-[#1D211F]' : ''
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="block text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Icon</span>
            <div className="grid grid-cols-5 gap-2">
              {CATEGORY_ICON_OPTIONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  aria-label={`Icon ${ic}`}
                  onClick={() => setCatIcon(ic)}
                  className={`flex h-9 items-center justify-center rounded-xl border ${
                    catIcon === ic
                      ? 'border-[#0F6A4B] bg-[#EAF5F0] text-[#0F6A4B] dark:border-[#3ECF9B] dark:bg-[#173228] dark:text-[#3ECF9B]'
                      : 'border-[#E4E0D5] text-[#5C6660] hover:bg-[#FAF9F5] dark:border-[#2E3531] dark:text-[#9DA6A1]'
                  }`}
                >
                  <CategoryIcon name={ic} className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </Modal>

      {/* Safe Category Delete / Reassign Modal */}
      <Modal
        open={Boolean(deletingCat)}
        onClose={() => {
          setDeletingCat(null);
          setDeleteCatConflict(null);
          setReassignToId('');
        }}
        title={`Delete "${deletingCat?.name ?? ''}"?`}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={deleteCatLoading}
              onClick={() => {
                setDeletingCat(null);
                setDeleteCatConflict(null);
              }}
            >
              Cancel
            </Button>
            {deleteCatConflict ? (
              <>
                <Button
                  variant="secondary"
                  loading={deleteCatLoading}
                  onClick={() => void handleDeleteCat({ archive: true })}
                >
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
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[#454E49] dark:text-[#C0C7C3]">
            {deleteCatConflict ??
              'If this category is currently used by saved transactions, bills, or budgets, you can reassign them or archive the category instead.'}
          </p>
          {deleteCatConflict && replacementCandidates.length > 0 && (
            <Field label="Reassign linked records to" htmlFor={`${baseId}-reassign`}>
              <Select
                id={`${baseId}-reassign`}
                value={reassignToId}
                onChange={(e) => setReassignToId(e.target.value)}
              >
                <option value="">Select replacement category</option>
                {replacementCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </Modal>
    </div>
  );
}
