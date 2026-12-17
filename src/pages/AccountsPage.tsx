import React, { useId, useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ApiError, createIdempotencyKey } from '../lib/api.ts';
import {
  centavosToInputString,
  computeAccountBalances,
  formatCurrency,
  formatDisplayDate,
  getCurrencySymbol,
  parseAmountToCentavos,
} from '../shared/finance.ts';
import {
  ACCOUNT_TYPE_LABELS,
  CATEGORY_COLOR_SWATCHES,
  INSTITUTION_PRESETS,
  type Account,
  type AccountType,
} from '../shared/types.ts';
import { InstitutionMonogram } from '../components/ui/Icons.tsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  FormError,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusText,
  Surface,
  Textarea,
} from '../components/ui/Primitives.tsx';

export function AccountsPage() {
  const { data, createAccount, updateAccount, deleteAccount } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();

  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [presetId, setPresetId] = useState<string>('BPI');
  const [customInstitution, setCustomInstitution] = useState('');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('bank');
  const [openingBalance, setOpeningBalance] = useState('0.00');
  const [color, setColor] = useState('#0F6A4B');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [historyAccount, setHistoryAccount] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const balances = useMemo(() => {
    if (!data) return new Map<string, number>();
    return computeAccountBalances(data.accounts, data.transactions, data.transfers);
  }, [data]);

  const historyRows = useMemo(() => {
    if (!data || !historyAccount) return [];
    const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));
    const items: Array<{ id: string; date: string; label: string; sub: string; delta: number; status?: string }> = [];
    for (const tx of data.transactions) {
      if (tx.accountId !== historyAccount.id) continue;
      items.push({
        id: `tx-${tx.id}`,
        date: tx.transactionDate,
        label: tx.title,
        sub: tx.kind === 'income' ? 'Income' : tx.paymentStatus === 'paid' ? 'Expense' : 'Unpaid expense (pending)',
        delta: tx.paymentStatus === 'paid' ? (tx.kind === 'income' ? tx.amountCentavos : -tx.amountCentavos) : 0,
        status: tx.paymentStatus,
      });
    }
    for (const tr of data.transfers) {
      if (tr.fromAccountId === historyAccount.id) {
        items.push({
          id: `tro-${tr.id}`,
          date: tr.transferDate,
          label: `Transfer to ${accMap.get(tr.toAccountId) ?? 'account'}`,
          sub: 'Transfer out',
          delta: -tr.amountCentavos,
        });
      } else if (tr.toAccountId === historyAccount.id) {
        items.push({
          id: `tri-${tr.id}`,
          date: tr.transferDate,
          label: `Transfer from ${accMap.get(tr.fromAccountId) ?? 'account'}`,
          sub: 'Transfer in',
          delta: tr.amountCentavos,
        });
      }
    }
    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [data, historyAccount]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const symbol = getCurrencySymbol(currency);
  const dateFmt = data.user.dateFormat;

  const visibleAccounts = data.accounts.filter((a) => (showArchived ? true : !a.isArchived));
  const archivedCount = data.accounts.filter((a) => a.isArchived).length;
  const totalBalance = data.accounts.reduce((sum, a) => {
    const bal = balances.get(a.id) ?? 0;
    return !a.isArchived || bal !== 0 ? sum + bal : sum;
  }, 0);

  const selectPreset = (id: string) => {
    setPresetId(id);
    const preset = INSTITUTION_PRESETS.find((p) => p.id === id);
    if (preset && id !== 'Custom') {
      setAccountType(preset.defaultType);
      setColor(preset.bgColor);
      if (!editing) {
        const previousPreset = INSTITUTION_PRESETS.find((p) => p.name === name);
        if (!name || previousPreset) setName(preset.name);
      }
    } else if (id === 'Custom') {
      setAccountType('other');
    }
    resetKey();
  };

  const openCreate = () => {
    resetKey();
    setEditing(null);
    setPresetId('BPI');
    setCustomInstitution('');
    setName('BPI');
    setAccountType('bank');
    setOpeningBalance('0.00');
    setColor('#9E1B22');
    setNotes('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (acc: Account) => {
    resetKey();
    setEditing(acc);
    const matched = INSTITUTION_PRESETS.find(
      (p) => p.id !== 'Custom' && p.id.toLowerCase() === acc.institution.toLowerCase(),
    );
    setPresetId(matched ? matched.id : 'Custom');
    setCustomInstitution(matched ? '' : acc.institution);
    setName(acc.name);
    setAccountType(acc.accountType);
    setOpeningBalance(centavosToInputString(acc.openingBalanceCentavos));
    setColor(acc.color);
    setNotes(acc.notes);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Enter an account name.');
      return;
    }
    const institution = presetId === 'Custom' ? customInstitution.trim() || 'Custom' : presetId;
    const openingBalanceCentavos = parseAmountToCentavos(openingBalance, {
      allowZero: true,
      allowNegative: accountType === 'credit',
    });
    if (openingBalanceCentavos === null) {
      setError(
        accountType === 'credit'
          ? 'Enter a valid opening balance (up to 2 decimal places).'
          : 'Enter a valid non-negative opening balance (up to 2 decimal places).',
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        accountType,
        institution,
        openingBalanceCentavos,
        color,
        notes: notes.trim(),
      };
      if (editing) {
        await updateAccount(editing.id, { ...payload, expectedVersion: editing.version });
        pushToast('success', 'Account updated.');
      } else {
        await createAccount(payload, idempotencyKeyRef.current);
        pushToast('success', `${trimmedName} added.`);
      }
      resetKey();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleArchive = async (acc: Account) => {
    try {
      await updateAccount(acc.id, { isArchived: !acc.isArchived, expectedVersion: acc.version });
      pushToast('success', acc.isArchived ? `${acc.name} restored.` : `${acc.name} archived.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to update account.');
    }
  };

  const handleDelete = async (archiveInstead = false) => {
    if (!deleting) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await deleteAccount(deleting.id, archiveInstead);
      pushToast('success', archiveInstead ? `${deleting.name} archived to preserve history.` : `${deleting.name} deleted.`);
      setDeleting(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDeleteError(
          err.message ||
            'This account is referenced by saved records. Archive it instead to keep your financial history intact.',
        );
      } else {
        pushToast('error', err instanceof Error ? err.message : 'Unable to delete account.');
        setDeleting(null);
      }
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts"
        subtitle="Manage banks, e-wallets, cash, and credit lines. Balances update automatically from your ledger."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add account
          </Button>
        }
      />

      <Surface padding="md" className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Combined available balance</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
            {formatCurrency(totalBalance, currency)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {archivedCount > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#5C6660] dark:text-[#9DA6A1]">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-4 w-4 rounded border-[#CFC9BA] accent-[#0F6A4B]"
              />
              Show archived ({archivedCount})
            </label>
          )}
        </div>
      </Surface>

      {visibleAccounts.length === 0 ? (
        <Surface padding="md">
          <EmptyState
            title="No accounts yet"
            description="Choose from BPI, GCash, GoTyme Bank, BDO, MariBank, or add a custom account with its opening balance."
            actionLabel="Add account"
            onAction={openCreate}
          />
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleAccounts.map((acc) => {
            const currentBalance = balances.get(acc.id) ?? acc.openingBalanceCentavos;
            return (
              <Surface
                key={acc.id}
                padding="md"
                className={`flex flex-col justify-between gap-4 ${acc.isArchived ? 'opacity-70' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setHistoryAccount(acc)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <InstitutionMonogram institution={acc.institution} name={acc.name} color={acc.color} size="lg" />
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">{acc.name}</h2>
                      <p className="truncate text-xs text-[#6B7570] dark:text-[#8B948F]">
                        {acc.institution} · {ACCOUNT_TYPE_LABELS[acc.accountType]}
                        {acc.isArchived ? ' · Archived' : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(acc)}
                      aria-label={`Edit ${acc.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleArchive(acc)}
                      aria-label={acc.isArchived ? `Restore ${acc.name}` : `Archive ${acc.name}`}
                      title={acc.isArchived ? 'Restore account' : 'Archive account'}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                    >
                      {acc.isArchived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleting(acc);
                        setDeleteError(null);
                      }}
                      aria-label={`Delete ${acc.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#FCEAEA] hover:text-[#B91C1C] dark:text-[#9DA6A1] dark:hover:bg-[#3A1E1E] dark:hover:text-[#F87171]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="flex items-end justify-between gap-3 border-t border-[#ECE8DE] pt-3.5 dark:border-[#29302C]">
                  <div>
                    <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">Current balance</p>
                    <p
                      className={`text-xl font-semibold tabular-nums ${
                        currentBalance < 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#161A18] dark:text-[#F2F0EA]'
                      }`}
                    >
                      {formatCurrency(currentBalance, currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHistoryAccount(acc)}
                    className="text-xs font-medium text-[#0F6A4B] hover:underline dark:text-[#3ECF9B]"
                  >
                    View history
                  </button>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit account' : 'Add account'}
        description="Institution badges are typographic identifiers, not official trademark logos."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={() => void handleSubmit()} loading={submitting}>
              {editing ? 'Save changes' : 'Add account'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <FormError message={error} onRetry={error ? () => void handleSubmit() : undefined} />

          <div className="space-y-1.5">
            <span className="block text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Institution preset</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {INSTITUTION_PRESETS.map((preset) => {
                const selected = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectPreset(preset.id)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#0F6A4B] bg-[#EAF5F0] text-[#0A4F37] dark:border-[#3ECF9B] dark:bg-[#173228] dark:text-[#6EE7B7]'
                        : 'border-[#E4E0D5] bg-white text-[#2E3632] hover:bg-[#FAF9F5] dark:border-[#2E3531] dark:bg-[#171B19] dark:text-[#D5DBD7]'
                    }`}
                  >
                    <InstitutionMonogram institution={preset.id} color={preset.bgColor} size="sm" />
                    <span className="truncate">{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {presetId === 'Custom' && (
            <Field label="Custom institution name" htmlFor={`${baseId}-inst`}>
              <Input
                id={`${baseId}-inst`}
                maxLength={80}
                placeholder="e.g. Maya, UnionBank, Cash wallet"
                value={customInstitution}
                onChange={(e) => {
                  setCustomInstitution(e.target.value);
                  resetKey();
                }}
              />
            </Field>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Account name" htmlFor={`${baseId}-name`} required>
              <Input
                id={`${baseId}-name`}
                maxLength={80}
                placeholder="e.g. BPI Payroll, GCash Personal"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  resetKey();
                }}
              />
            </Field>
            <Field label="Account type" htmlFor={`${baseId}-type`} required>
              <Select
                id={`${baseId}-type`}
                value={accountType}
                onChange={(e) => {
                  setAccountType(e.target.value as AccountType);
                  resetKey();
                }}
              >
                {(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).map((t) => (
                  <option key={t} value={t}>
                    {ACCOUNT_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={`Opening balance (${symbol})`}
              htmlFor={`${baseId}-open`}
              required
              hint={accountType === 'credit' ? 'Negative values represent an owed balance.' : 'Starting balance before logged entries.'}
              className="sm:col-span-2"
            >
              <Input
                id={`${baseId}-open`}
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                value={openingBalance}
                onChange={(e) => {
                  setOpeningBalance(e.target.value);
                  resetKey();
                }}
              />
            </Field>
          </div>

          {presetId === 'Custom' && (
            <div className="space-y-1.5">
              <span className="block text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Badge color</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORY_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Select color ${swatch}`}
                    onClick={() => setColor(swatch)}
                    className={`h-7 w-7 rounded-full transition-transform ${
                      color === swatch ? 'scale-110 ring-2 ring-[#161A18] ring-offset-2 dark:ring-[#F2F0EA] dark:ring-offset-[#1D211F]' : ''
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>
          )}

          <Field label="Notes (optional)" htmlFor={`${baseId}-notes`}>
            <Textarea
              id={`${baseId}-notes`}
              rows={2}
              maxLength={400}
              placeholder="Do not store PINs, passwords, or full card numbers"
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                resetKey();
              }}
            />
          </Field>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </Modal>

      {/* Account History Modal */}
      <Modal
        open={Boolean(historyAccount)}
        onClose={() => setHistoryAccount(null)}
        title={historyAccount ? `${historyAccount.name} history` : 'Account history'}
        description={
          historyAccount
            ? `Opening balance ${formatCurrency(historyAccount.openingBalanceCentavos, currency)} · Current ${formatCurrency(
                balances.get(historyAccount.id) ?? historyAccount.openingBalanceCentavos,
                currency,
              )}`
            : undefined
        }
        size="md"
        footer={<Button onClick={() => setHistoryAccount(null)}>Close</Button>}
      >
        {historyRows.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#6B7570] dark:text-[#8B948F]">
            No transactions or transfers linked to this account yet.
          </p>
        ) : (
          <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
            {historyRows.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[#161A18] dark:text-[#F2F0EA]">{row.label}</p>
                  <p className="text-xs text-[#6B7570] dark:text-[#8B948F] tabular-nums">
                    {formatDisplayDate(row.date, dateFmt)} ·{' '}
                    {row.status === 'unpaid' ? <StatusText tone="warning">{row.sub}</StatusText> : row.sub}
                  </p>
                </div>
                <p
                  className={`shrink-0 font-semibold tabular-nums ${
                    row.delta > 0
                      ? 'text-[#0F6A4B] dark:text-[#3ECF9B]'
                      : row.delta < 0
                        ? 'text-[#161A18] dark:text-[#F2F0EA]'
                        : 'text-[#6B7570]'
                  }`}
                >
                  {row.delta === 0 ? 'Pending' : formatCurrency(row.delta, currency, { showSign: true })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      {/* Delete / Archive Dialog */}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
        onConfirm={() => handleDelete(false)}
        loading={deleteLoading}
        title={`Delete ${deleting?.name ?? 'account'}?`}
        message={
          deleteError ??
          `Permanently remove "${deleting?.name ?? ''}"? If transactions, transfers, or bills reference this account, KwartaKo will prompt you to archive it instead so no history is lost.`
        }
        confirmLabel={deleteError ? 'Try delete again' : 'Delete'}
        extraAction={
          deleteError ? (
            <Button variant="primary" loading={deleteLoading} onClick={() => void handleDelete(true)}>
              Archive instead
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
