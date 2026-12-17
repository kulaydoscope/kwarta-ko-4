import React, { useId, useMemo, useRef, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ApiError, createIdempotencyKey } from '../lib/api.ts';
import {
  centavosToInputString,
  computeAccountBalances,
  formatCurrency,
  formatDisplayDate,
  getCurrencySymbol,
  getTodayDateString,
  getUpcomingDerivedStatus,
  isValidIsoDate,
  parseAmountToCentavos,
} from '../shared/finance.ts';
import type { Transaction, UpcomingExpense } from '../shared/types.ts';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  FormError,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  StatusText,
  Surface,
  Textarea,
} from '../components/ui/Primitives.tsx';

type UpcomingTab = 'open' | 'overdue' | 'paid' | 'unpaid_tx';

interface UpcomingPageProps {
  onEditTransaction: (tx: Transaction) => void;
}

export function UpcomingPage({ onEditTransaction }: UpcomingPageProps) {
  const {
    data,
    createUpcoming,
    updateUpcoming,
    markUpcomingPaid,
    deleteUpcoming,
    updateTransaction,
    refreshAll,
  } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const today = getTodayDateString();

  const [tab, setTab] = useState<UpcomingTab>('open');

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UpcomingExpense | null>(null);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Pay modal (atomic conversion to paid expense)
  const [payingItem, setPayingItem] = useState<UpcomingExpense | null>(null);
  const [payAccountId, setPayAccountId] = useState('');
  const [payDate, setPayDate] = useState(today);
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Delete dialog
  const [deleting, setDeleting] = useState<UpcomingExpense | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [markingTxId, setMarkingTxId] = useState<string | null>(null);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const balances = useMemo(() => {
    if (!data) return new Map<string, number>();
    return computeAccountBalances(data.accounts, data.transactions, data.transfers);
  }, [data]);

  const unpaidExpenses = useMemo(() => {
    if (!data) return [];
    return data.transactions.filter((t) => t.kind === 'expense' && t.paymentStatus === 'unpaid');
  }, [data]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const symbol = getCurrencySymbol(currency);
  const dateFmt = data.user.dateFormat;
  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));
  const activeAccounts = data.accounts.filter((a) => !a.isArchived);
  const expenseCategories = data.categories
    .filter((c) => c.kind === 'expense' && (!c.isArchived || c.id === categoryId))
    .sort((a, b) => a.name.localeCompare(b.name));

  let overdueTotal = 0;
  let scheduledTotal = 0;
  let overdueCount = 0;
  let scheduledCount = 0;
  for (const item of data.upcomingExpenses) {
    if (item.status === 'paid') continue;
    if (item.dueDate < today) {
      overdueTotal += item.amountCentavos;
      overdueCount += 1;
    } else {
      scheduledTotal += item.amountCentavos;
      scheduledCount += 1;
    }
  }
  const unpaidTxTotal = unpaidExpenses.reduce((s, t) => s + t.amountCentavos, 0);

  const visibleUpcoming = data.upcomingExpenses
    .filter((item) => {
      const derived = getUpcomingDerivedStatus(item, today);
      if (tab === 'open') return derived !== 'paid';
      if (tab === 'overdue') return derived === 'overdue' || derived === 'due_today';
      if (tab === 'paid') return derived === 'paid';
      return false;
    })
    .sort((a, b) => (tab === 'paid' ? (b.paidAt ?? b.dueDate).localeCompare(a.paidAt ?? a.dueDate) : a.dueDate.localeCompare(b.dueDate)));

  const openCreate = () => {
    resetKey();
    setEditing(null);
    setDescription('');
    setAmount('');
    setCategoryId('');
    setAccountId(activeAccounts[0]?.id ?? '');
    setDueDate(today);
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (item: UpcomingExpense) => {
    resetKey();
    setEditing(item);
    setDescription(item.description);
    setAmount(centavosToInputString(item.amountCentavos));
    setCategoryId(item.categoryId ?? '');
    setAccountId(item.accountId ?? '');
    setDueDate(item.dueDate);
    setNotes(item.notes);
    setFormError(null);
    setFormOpen(true);
  };

  const openPay = (item: UpcomingExpense) => {
    setPayingItem(item);
    setPayAccountId(item.accountId ?? activeAccounts[0]?.id ?? '');
    setPayDate(today);
    setPayAmount(centavosToInputString(item.amountCentavos));
    setPayNotes(item.notes);
    setPayError(null);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setFormError(null);

    const desc = description.trim();
    if (!desc) {
      setFormError('Enter a description for this upcoming expense.');
      return;
    }
    const amountCentavos = parseAmountToCentavos(amount);
    if (amountCentavos === null || amountCentavos <= 0) {
      setFormError('Enter a valid amount greater than zero.');
      return;
    }
    if (!isValidIsoDate(dueDate)) {
      setFormError('Select a valid due date.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        description: desc,
        amountCentavos,
        categoryId: categoryId || null,
        accountId: accountId || null,
        dueDate,
        notes: notes.trim(),
      };
      if (editing) {
        await updateUpcoming(editing.id, { ...payload, expectedVersion: editing.version });
        pushToast('success', 'Upcoming expense updated.');
      } else {
        await createUpcoming(payload, idempotencyKeyRef.current);
        pushToast('success', 'Upcoming expense scheduled.');
      }
      resetKey();
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save upcoming expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPay = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!payingItem || payLoading) return;
    setPayError(null);

    if (!payAccountId) {
      setPayError('Select the paying account.');
      return;
    }
    if (!isValidIsoDate(payDate)) {
      setPayError('Select a valid payment date.');
      return;
    }
    const amountCentavos = parseAmountToCentavos(payAmount);
    if (amountCentavos === null || amountCentavos <= 0) {
      setPayError('Enter a valid payment amount greater than zero.');
      return;
    }

    setPayLoading(true);
    try {
      await markUpcomingPaid(payingItem.id, {
        accountId: payAccountId,
        paidDate: payDate,
        amountCentavos,
        notes: payNotes.trim(),
        expectedVersion: payingItem.version,
      });
      pushToast('success', `Marked "${payingItem.description}" paid and posted one expense.`);
      setPayingItem(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'ALREADY_PAID') {
        pushToast('info', 'This bill was already marked paid. Refreshing records.');
        setPayingItem(null);
        void refreshAll({ silent: true });
        return;
      }
      setPayError(err instanceof Error ? err.message : 'Unable to process payment.');
    } finally {
      setPayLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await deleteUpcoming(deleting.id);
      pushToast('success', 'Upcoming expense deleted.');
      setDeleting(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to delete upcoming expense.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleMarkUnpaidTxPaid = async (tx: Transaction) => {
    if (!tx.accountId) {
      onEditTransaction(tx);
      pushToast('info', 'Assign a paying account before marking this expense paid.');
      return;
    }
    setMarkingTxId(tx.id);
    try {
      await updateTransaction(tx.id, { paymentStatus: 'paid', expectedVersion: tx.version });
      pushToast('success', `Marked "${tx.title}" paid.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to mark expense paid.');
    } finally {
      setMarkingTxId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Upcoming & unpaid"
        subtitle="Track scheduled bills and open unpaid expenses separately from paid spending. Marking a bill paid posts a single expense atomically."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add upcoming bill
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Surface padding="md">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Scheduled</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
            {formatCurrency(scheduledTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7570] dark:text-[#8B948F]">{scheduledCount} pending</p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Overdue</p>
          <p
            className={`mt-1.5 text-2xl font-semibold tabular-nums ${
              overdueCount > 0 ? 'text-[#B91C1C] dark:text-[#F87171]' : 'text-[#161A18] dark:text-[#F2F0EA]'
            }`}
          >
            {formatCurrency(overdueTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7570] dark:text-[#8B948F]">{overdueCount} past due</p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Unpaid expenses</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#A15007] dark:text-[#FBBF24]">
            {formatCurrency(unpaidTxTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7570] dark:text-[#8B948F]">
            {unpaidExpenses.length} open ledger {unpaidExpenses.length === 1 ? 'entry' : 'entries'}
          </p>
        </Surface>
      </div>

      <div className="overflow-x-auto pb-1">
        <SegmentedControl<UpcomingTab>
          ariaLabel="Obligation filter"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'open', label: `Upcoming (${overdueCount + scheduledCount})` },
            { value: 'overdue', label: `Overdue & due (${overdueCount + data.upcomingExpenses.filter((u) => getUpcomingDerivedStatus(u, today) === 'due_today').length})` },
            { value: 'paid', label: 'Paid history' },
            { value: 'unpaid_tx', label: `Unpaid expenses (${unpaidExpenses.length})` },
          ]}
        />
      </div>

      <Surface padding="none" className="overflow-hidden">
        {tab === 'unpaid_tx' ? (
          unpaidExpenses.length === 0 ? (
            <EmptyState
              title="No unpaid expense transactions"
              description="Every expense recorded in your ledger is currently marked paid."
            />
          ) : (
            <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
              {unpaidExpenses.map((tx) => (
                <li
                  key={tx.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">{tx.title}</p>
                    <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">
                      {tx.categoryId ? catMap.get(tx.categoryId)?.name ?? 'Uncategorized' : 'Uncategorized'} ·{' '}
                      {tx.accountId ? accMap.get(tx.accountId)?.name ?? 'Unassigned' : 'No account assigned'} ·{' '}
                      {formatDisplayDate(tx.transactionDate, dateFmt)} ·{' '}
                      <StatusText tone="warning">Unpaid</StatusText>
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <p className="text-sm font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                      {formatCurrency(tx.amountCentavos, currency)}
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={markingTxId === tx.id}
                      onClick={() => void handleMarkUnpaidTxPaid(tx)}
                    >
                      <Check className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
                      Mark paid
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : visibleUpcoming.length === 0 ? (
          <EmptyState
            title={
              tab === 'paid'
                ? 'No paid upcoming bills yet'
                : tab === 'overdue'
                  ? 'Nothing overdue or due today'
                  : 'No upcoming bills scheduled'
            }
            description={
              tab === 'open'
                ? 'Add rent, utilities, subscriptions, or installments so your projected remaining balance reflects them.'
                : 'Items appear here automatically based on due date and payment status.'
            }
            actionLabel={tab === 'open' ? 'Add upcoming bill' : undefined}
            onAction={tab === 'open' ? openCreate : undefined}
          />
        ) : (
          <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
            {visibleUpcoming.map((item) => {
              const status = getUpcomingDerivedStatus(item, today);
              const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
              const acc = item.accountId ? accMap.get(item.accountId) : undefined;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">
                      {item.description}
                    </p>
                    <p className="mt-0.5 text-xs text-[#6B7570] dark:text-[#8B948F]">
                      {cat?.name ?? 'Uncategorized'} · {acc?.name ?? 'Any account'} · Due{' '}
                      {formatDisplayDate(item.dueDate, dateFmt)} ·{' '}
                      <StatusText
                        tone={
                          status === 'paid'
                            ? 'positive'
                            : status === 'overdue'
                              ? 'danger'
                              : status === 'due_today'
                                ? 'warning'
                                : 'neutral'
                        }
                      >
                        {status === 'paid'
                          ? 'Paid'
                          : status === 'overdue'
                            ? 'Overdue'
                            : status === 'due_today'
                              ? 'Due today'
                              : 'Scheduled'}
                      </StatusText>
                    </p>
                    {item.notes && (
                      <p className="mt-1 truncate text-xs text-[#7B8580] dark:text-[#86908B]">{item.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:justify-end">
                    <p className="text-sm font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                      {formatCurrency(item.amountCentavos, currency)}
                    </p>
                    {status !== 'paid' && (
                      <Button size="sm" variant="secondary" onClick={() => openPay(item)}>
                        <Check className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
                        Mark paid
                      </Button>
                    )}
                    {status !== 'paid' && (
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        aria-label={`Edit ${item.description}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleting(item)}
                      aria-label={`Delete ${item.description}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#FCEAEA] hover:text-[#B91C1C] dark:text-[#9DA6A1] dark:hover:bg-[#3A1E1E] dark:hover:text-[#F87171]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Surface>

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit upcoming bill' : 'Add upcoming bill'}
        description="Upcoming bills reduce your projected remaining balance without altering current account balances."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} loading={submitting}>
              {editing ? 'Save changes' : 'Schedule bill'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <FormError message={formError} onRetry={formError ? () => void handleSave() : undefined} />
          <Field label="Description" htmlFor={`${baseId}-desc`} required>
            <Input
              id={`${baseId}-desc`}
              maxLength={140}
              placeholder="e.g. Internet bill, Apartment rent"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                resetKey();
              }}
              autoFocus
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Amount (${symbol})`} htmlFor={`${baseId}-amt`} required>
              <Input
                id={`${baseId}-amt`}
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
            <Field label="Due date" htmlFor={`${baseId}-due`} required>
              <Input
                id={`${baseId}-due`}
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  resetKey();
                }}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor={`${baseId}-cat`}>
              <Select
                id={`${baseId}-cat`}
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  resetKey();
                }}
              >
                <option value="">Uncategorized</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Planned account" htmlFor={`${baseId}-acc`}>
              <Select
                id={`${baseId}-acc`}
                value={accountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  resetKey();
                }}
              >
                <option value="">Choose when paying</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Notes (optional)" htmlFor={`${baseId}-notes`}>
            <Textarea
              id={`${baseId}-notes`}
              rows={2}
              maxLength={500}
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

      {/* Mark as Paid Modal */}
      <Modal
        open={Boolean(payingItem)}
        onClose={() => !payLoading && setPayingItem(null)}
        title="Mark bill as paid"
        description={
          payingItem
            ? `Converts "${payingItem.description}" into one paid expense and deducts it from the selected account.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayingItem(null)} disabled={payLoading}>
              Cancel
            </Button>
            <Button onClick={() => void handleConfirmPay()} loading={payLoading} disabled={activeAccounts.length === 0}>
              Confirm payment
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleConfirmPay(e)} className="space-y-4">
          <FormError message={payError} onRetry={payError ? () => void handleConfirmPay() : undefined} />
          <Field
            label="Paying account"
            htmlFor={`${baseId}-pay-acc`}
            required
            hint={activeAccounts.length === 0 ? 'Add an account first in the Accounts section.' : undefined}
          >
            <Select id={`${baseId}-pay-acc`} value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
              <option value="">Select account</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCurrency(balances.get(a.id) ?? a.openingBalanceCentavos, currency)})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Amount paid (${symbol})`} htmlFor={`${baseId}-pay-amt`} required>
              <Input
                id={`${baseId}-pay-amt`}
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
              />
            </Field>
            <Field label="Payment date" htmlFor={`${baseId}-pay-date`} required>
              <Input id={`${baseId}-pay-date`} type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes (optional)" htmlFor={`${baseId}-pay-notes`}>
            <Textarea id={`${baseId}-pay-notes`} rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          </Field>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
        loading={deleteLoading}
        title="Delete upcoming bill?"
        message={
          deleting?.status === 'paid'
            ? `Remove "${deleting.description}" from the paid history list? Its posted expense transaction will remain in your ledger.`
            : `Delete "${deleting?.description ?? ''}"? It will no longer appear in your projected balance.`
        }
      />
    </div>
  );
}
