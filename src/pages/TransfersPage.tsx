import React, { useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { createIdempotencyKey } from '../lib/api.ts';
import {
  centavosToInputString,
  computeAccountBalances,
  formatCurrency,
  formatDisplayDate,
  getCurrencySymbol,
  getTodayDateString,
  isValidIsoDate,
  parseAmountToCentavos,
} from '../shared/finance.ts';
import type { Transfer } from '../shared/types.ts';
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
  Surface,
  Textarea,
} from '../components/ui/Primitives.tsx';

export function TransfersPage() {
  const { data, createTransfer, updateTransfer, deleteTransfer } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Transfer | null>(null);
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [transferDate, setTransferDate] = useState(getTodayDateString());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<Transfer | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const balances = useMemo(() => {
    if (!data) return new Map<string, number>();
    return computeAccountBalances(data.accounts, data.transactions, data.transfers);
  }, [data]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const symbol = getCurrencySymbol(currency);
  const dateFmt = data.user.dateFormat;
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const activeAccounts = data.accounts.filter((a) => !a.isArchived);

  const totalTransferred = data.transfers.reduce((sum, t) => sum + t.amountCentavos, 0);

  const openCreate = () => {
    resetKey();
    setEditing(null);
    setFromAccountId(activeAccounts[0]?.id ?? '');
    setToAccountId(activeAccounts[1]?.id ?? '');
    setAmount('');
    setTransferDate(getTodayDateString());
    setNotes('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (tr: Transfer) => {
    resetKey();
    setEditing(tr);
    setFromAccountId(tr.fromAccountId);
    setToAccountId(tr.toAccountId);
    setAmount(centavosToInputString(tr.amountCentavos));
    setTransferDate(tr.transferDate);
    setNotes(tr.notes);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setError(null);

    if (!fromAccountId || !toAccountId) {
      setError('Select both source and destination accounts.');
      return;
    }
    if (fromAccountId === toAccountId) {
      setError('Source and destination accounts must be different.');
      return;
    }
    const amountCentavos = parseAmountToCentavos(amount);
    if (amountCentavos === null || amountCentavos <= 0) {
      setError('Enter a valid transfer amount greater than zero.');
      return;
    }
    if (!isValidIsoDate(transferDate)) {
      setError('Select a valid transfer date.');
      return;
    }

    const sourceAccount = accMap.get(fromAccountId);
    if (sourceAccount && sourceAccount.accountType !== 'credit') {
      let available = balances.get(fromAccountId) ?? 0;
      if (editing && editing.fromAccountId === fromAccountId) {
        available += editing.amountCentavos;
      }
      if (amountCentavos > available) {
        setError(
          `Insufficient balance in ${sourceAccount.name}. Available: ${formatCurrency(available, currency)}.`,
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = { fromAccountId, toAccountId, amountCentavos, transferDate, notes: notes.trim() };
      if (editing) {
        await updateTransfer(editing.id, { ...payload, expectedVersion: editing.version });
        pushToast('success', 'Transfer updated.');
      } else {
        await createTransfer(payload, idempotencyKeyRef.current);
        pushToast('success', 'Transfer recorded.');
      }
      resetKey();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await deleteTransfer(deleting.id);
      pushToast('success', 'Transfer deleted.');
      setDeleting(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to delete transfer.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const selectableAccounts = data.accounts.filter(
    (a) => !a.isArchived || a.id === fromAccountId || a.id === toAccountId,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transfers"
        subtitle="Move funds between your own accounts. Transfers never count as income or expenses."
        actions={
          <Button size="sm" onClick={openCreate} disabled={activeAccounts.length < 2}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New transfer
          </Button>
        }
      />

      <Surface padding="md" className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Total moved across recorded transfers</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
            {formatCurrency(totalTransferred, currency)}
          </p>
        </div>
        <p className="max-w-md text-xs leading-relaxed text-[#6B7570] dark:text-[#8B948F]">
          Each transfer deducts from the source account and credits the destination account equally, keeping your total combined balance unchanged.
        </p>
      </Surface>

      <Surface padding="none" className="overflow-hidden">
        {data.transfers.length === 0 ? (
          <EmptyState
            title={activeAccounts.length < 2 ? 'Add at least two accounts first' : 'No transfers recorded yet'}
            description={
              activeAccounts.length < 2
                ? 'Transfers move balances between two different accounts, such as BPI to GCash.'
                : 'Record an internal transfer whenever you move money between wallets or bank accounts.'
            }
            actionLabel={activeAccounts.length >= 2 ? 'Record transfer' : undefined}
            onAction={activeAccounts.length >= 2 ? openCreate : undefined}
          />
        ) : (
          <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
            {data.transfers.map((tr) => {
              const fromAcc = accMap.get(tr.fromAccountId);
              const toAcc = accMap.get(tr.toAccountId);
              return (
                <li
                  key={tr.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <InstitutionMonogram
                        institution={fromAcc?.institution ?? 'Custom'}
                        name={fromAcc?.name}
                        color={fromAcc?.color}
                        size="sm"
                      />
                      <ArrowRight className="h-3.5 w-3.5 text-[#7B8580]" aria-hidden="true" />
                      <InstitutionMonogram
                        institution={toAcc?.institution ?? 'Custom'}
                        name={toAcc?.name}
                        color={toAcc?.color}
                        size="sm"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">
                        {fromAcc?.name ?? 'Account'} to {toAcc?.name ?? 'Account'}
                      </p>
                      <p className="truncate text-xs text-[#6B7570] dark:text-[#8B948F]">
                        {formatDisplayDate(tr.transferDate, dateFmt)}
                        {tr.notes ? ` · ${tr.notes}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <p className="text-sm font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                      {formatCurrency(tr.amountCentavos, currency)}
                    </p>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(tr)}
                        aria-label="Edit transfer"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(tr)}
                        aria-label="Delete transfer"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#FCEAEA] hover:text-[#B91C1C] dark:text-[#9DA6A1] dark:hover:bg-[#3A1E1E] dark:hover:text-[#F87171]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Surface>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit transfer' : 'Record transfer'}
        description="Same-account transfers and overdrafts on non-credit accounts are blocked."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={() => void handleSubmit()} loading={submitting}>
              {editing ? 'Save changes' : 'Save transfer'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <FormError message={error} onRetry={error ? () => void handleSubmit() : undefined} />

          <Field label="From account" htmlFor={`${baseId}-from`} required>
            <Select
              id={`${baseId}-from`}
              value={fromAccountId}
              onChange={(e) => {
                setFromAccountId(e.target.value);
                resetKey();
              }}
            >
              <option value="">Select source account</option>
              {selectableAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatCurrency(balances.get(acc.id) ?? acc.openingBalanceCentavos, currency)})
                </option>
              ))}
            </Select>
          </Field>

          <Field label="To account" htmlFor={`${baseId}-to`} required>
            <Select
              id={`${baseId}-to`}
              value={toAccountId}
              onChange={(e) => {
                setToAccountId(e.target.value);
                resetKey();
              }}
            >
              <option value="">Select destination account</option>
              {selectableAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatCurrency(balances.get(acc.id) ?? acc.openingBalanceCentavos, currency)})
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Amount (${symbol})`} htmlFor={`${baseId}-amount`} required>
              <Input
                id={`${baseId}-amount`}
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                className="tabular-nums"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  resetKey();
                }}
              />
            </Field>
            <Field label="Date" htmlFor={`${baseId}-date`} required>
              <Input
                id={`${baseId}-date`}
                type="date"
                value={transferDate}
                onChange={(e) => {
                  setTransferDate(e.target.value);
                  resetKey();
                }}
              />
            </Field>
          </div>

          <Field label="Notes (optional)" htmlFor={`${baseId}-notes`}>
            <Textarea
              id={`${baseId}-notes`}
              rows={2}
              maxLength={500}
              placeholder="e.g. InstaPay cash-in for bills"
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

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
        loading={deleteLoading}
        title="Delete transfer?"
        message="Both account balances will immediately recalculate without this transfer."
      />
    </div>
  );
}
