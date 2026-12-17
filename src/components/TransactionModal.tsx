import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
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
import type { AttachmentMeta, PaymentStatus, Transaction, TransactionKind } from '../shared/types.ts';
import { AttachmentField } from './ui/AttachmentField.tsx';
import { CategoryIcon, InstitutionMonogram } from './ui/Icons.tsx';
import {
  Button,
  Field,
  FormError,
  Input,
  Modal,
  SegmentedControl,
  Select,
  StatusText,
  Textarea,
} from './ui/Primitives.tsx';

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  initialTransaction?: Transaction | null;
  defaultKind?: TransactionKind;
  lockKind?: boolean;
  onPreviewAttachment: (meta: AttachmentMeta) => void;
}

export function TransactionModal({
  open,
  onClose,
  initialTransaction = null,
  defaultKind = 'expense',
  lockKind = false,
  onPreviewAttachment,
}: TransactionModalProps) {
  const { data, createTransaction, updateTransaction } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const isEditing = Boolean(initialTransaction);

  const [kind, setKind] = useState<TransactionKind>(defaultKind);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [transactionDate, setTransactionDate] = useState(getTodayDateString());
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const wasOpenRef = useRef<boolean>(false);
  const loadedTxIdRef = useRef<string | null>(null);
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      loadedTxIdRef.current = null;
      return;
    }
    const nextTxId = initialTransaction?.id ?? null;
    if (wasOpenRef.current && loadedTxIdRef.current === nextTxId) {
      return;
    }
    wasOpenRef.current = true;
    loadedTxIdRef.current = nextTxId;
    resetKey();
    setError(null);
    if (initialTransaction) {
      setKind(initialTransaction.kind);
      setTitle(initialTransaction.title);
      setAmount(centavosToInputString(initialTransaction.amountCentavos));
      setCategoryId(initialTransaction.categoryId ?? '');
      setAccountId(initialTransaction.accountId ?? '');
      setTransactionDate(initialTransaction.transactionDate);
      setPaymentStatus(initialTransaction.kind === 'income' ? 'paid' : initialTransaction.paymentStatus);
      setNotes(initialTransaction.notes);
      setAttachment(initialTransaction.attachment);
    } else {
      setKind(defaultKind);
      setTitle('');
      setAmount('');
      setCategoryId('');
      const firstActiveAccount = data?.accounts.find((a) => !a.isArchived);
      setAccountId(firstActiveAccount?.id ?? '');
      setTransactionDate(getTodayDateString());
      setPaymentStatus('paid');
      setNotes('');
      setAttachment(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTransaction?.id, defaultKind]);

  const currency = data?.user.currencyCode ?? 'PHP';
  const symbol = getCurrencySymbol(currency);

  const availableCategories = useMemo(() => {
    if (!data) return [];
    return data.categories
      .filter((c) => c.kind === kind && (!c.isArchived || c.id === categoryId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data, kind, categoryId]);

  const availableAccounts = useMemo(() => {
    if (!data) return [];
    return data.accounts.filter((a) => !a.isArchived || a.id === accountId);
  }, [data, accountId]);

  const balances = useMemo(() => {
    if (!data) return new Map<string, number>();
    return computeAccountBalances(data.accounts, data.transactions, data.transfers);
  }, [data]);

  const handleKindChange = (nextKind: TransactionKind) => {
    setKind(nextKind);
    setCategoryId('');
    if (nextKind === 'income') {
      setPaymentStatus('paid');
    }
    resetKey();
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Enter a short title or description for this entry.');
      return;
    }

    const amountCentavos = parseAmountToCentavos(amount);
    if (amountCentavos === null || amountCentavos <= 0) {
      setError('Enter a valid amount greater than zero (up to 2 decimal places).');
      return;
    }

    if (!isValidIsoDate(transactionDate)) {
      setError('Select a valid date.');
      return;
    }

    const effectiveStatus: PaymentStatus = kind === 'income' ? 'paid' : paymentStatus;
    if (effectiveStatus === 'paid' && !accountId) {
      setError('Select an account for a paid transaction so balances stay accurate.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        kind,
        title: trimmedTitle,
        amountCentavos,
        categoryId: categoryId || null,
        accountId: accountId || null,
        transactionDate,
        paymentStatus: effectiveStatus,
        notes: notes.trim(),
        attachmentId: attachment?.id ?? null,
      };

      if (initialTransaction) {
        await updateTransaction(initialTransaction.id, {
          ...payload,
          expectedVersion: initialTransaction.version,
        });
        pushToast('success', `${kind === 'income' ? 'Income' : 'Expense'} updated.`);
      } else {
        await createTransaction(payload, idempotencyKeyRef.current);
        pushToast('success', `${kind === 'income' ? 'Income' : 'Expense'} saved.`);
      }
      resetKey();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save transaction. Your input is preserved.');
    } finally {
      setSubmitting(false);
    }
  };

  const noAccounts = availableAccounts.length === 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? `Edit ${kind === 'income' ? 'income' : 'expense'}` : 'Add transaction'}
      description={
        kind === 'income'
          ? 'Paid income adds directly to the selected account balance.'
          : 'Unpaid expenses are tracked in obligations and do not reduce balances until marked paid.'
      }
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={() => void handleSubmit()} loading={submitting}>
            {isEditing ? 'Save changes' : `Save ${kind}`}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <FormError message={error} onRetry={error ? () => void handleSubmit() : undefined} />

        {!lockKind && !isEditing && (
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Entry type</span>
            <SegmentedControl<TransactionKind>
              ariaLabel="Transaction type"
              value={kind}
              onChange={handleKindChange}
              options={[
                { value: 'expense', label: 'Expense' },
                { value: 'income', label: 'Income' },
              ]}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={kind === 'income' ? 'Source or title' : 'Description'} htmlFor={`${baseId}-title`} required className="sm:col-span-2">
            <Input
              id={`${baseId}-title`}
              type="text"
              maxLength={140}
              placeholder={kind === 'income' ? 'e.g. Monthly salary, Client invoice' : 'e.g. Grocery run, Electric bill'}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                resetKey();
              }}
              autoFocus
            />
          </Field>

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
              value={transactionDate}
              onChange={(e) => {
                setTransactionDate(e.target.value);
                resetKey();
              }}
            />
          </Field>

          <Field
            label="Category"
            htmlFor={`${baseId}-category`}
            hint={availableCategories.length === 0 ? 'Add categories in Settings.' : undefined}
          >
            <Select
              id={`${baseId}-category`}
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                resetKey();
              }}
            >
              <option value="">Uncategorized</option>
              {availableCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.isArchived ? ' (archived)' : ''}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label={kind === 'income' ? 'Receiving account' : 'Paying account'}
            htmlFor={`${baseId}-account`}
            required={kind === 'income' || paymentStatus === 'paid'}
            hint={noAccounts ? 'Create an account first in the Accounts section.' : undefined}
          >
            <Select
              id={`${baseId}-account`}
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                resetKey();
              }}
            >
              <option value="">{kind === 'expense' && paymentStatus === 'unpaid' ? 'Assign later' : 'Select account'}</option>
              {availableAccounts.map((acc) => {
                const bal = balances.get(acc.id) ?? acc.openingBalanceCentavos;
                return (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatCurrency(bal, currency)}){acc.isArchived ? ' · archived' : ''}
                  </option>
                );
              })}
            </Select>
          </Field>
        </div>

        {kind === 'expense' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF9F5] px-3.5 py-2.5 dark:bg-[#171B19]">
            <div>
              <p className="text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Payment status</p>
              <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">
                {paymentStatus === 'paid'
                  ? 'Deducts from the selected account right away.'
                  : 'Counted in unpaid obligations until you mark it paid.'}
              </p>
            </div>
            <SegmentedControl<PaymentStatus>
              ariaLabel="Payment status"
              value={paymentStatus}
              onChange={(v) => {
                setPaymentStatus(v);
                resetKey();
              }}
              options={[
                { value: 'paid', label: 'Paid' },
                { value: 'unpaid', label: 'Unpaid' },
              ]}
            />
          </div>
        )}

        <Field label="Notes (optional)" htmlFor={`${baseId}-notes`}>
          <Textarea
            id={`${baseId}-notes`}
            rows={2}
            maxLength={1000}
            placeholder="Reference number, merchant detail, or reminder"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              resetKey();
            }}
          />
        </Field>

        <AttachmentField
          value={attachment}
          onChange={(next) => {
            setAttachment(next);
            resetKey();
          }}
          onPreview={onPreviewAttachment}
          disabled={submitting}
        />

        <button type="submit" className="hidden" aria-hidden="true" />
      </form>
    </Modal>
  );
}

interface TransactionDetailModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
  onPreviewAttachment: (meta: AttachmentMeta) => void;
}

export function TransactionDetailModal({
  transaction,
  onClose,
  onEdit,
  onDelete,
  onPreviewAttachment,
}: TransactionDetailModalProps) {
  const { data } = useAuthData();
  if (!transaction || !data) return null;

  const currency = data.user.currencyCode;
  const dateFmt = data.user.dateFormat;
  const category = data.categories.find((c) => c.id === transaction.categoryId);
  const account = data.accounts.find((a) => a.id === transaction.accountId);
  const isIncome = transaction.kind === 'income';

  return (
    <Modal
      open={Boolean(transaction)}
      onClose={onClose}
      title={transaction.title}
      description={`${isIncome ? 'Income' : 'Expense'} · ${formatDisplayDate(transaction.transactionDate, dateFmt)}`}
      size="sm"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onClose();
              onDelete(transaction);
            }}
          >
            <Trash2 className="h-4 w-4 text-[#B91C1C] dark:text-[#F87171]" aria-hidden="true" />
            Delete
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              onEdit(transaction);
            }}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit
          </Button>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-[#FAF9F5] px-4 py-4 dark:bg-[#171B19]">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Amount</p>
          <p
            className={`mt-1 text-3xl font-semibold tracking-tight tabular-nums ${
              isIncome
                ? 'text-[#0F6A4B] dark:text-[#3ECF9B]'
                : 'text-[#161A18] dark:text-[#F2F0EA]'
            }`}
          >
            {isIncome ? '+' : '-'}
            {formatCurrency(transaction.amountCentavos, currency)}
          </p>
          <div className="mt-1.5">
            <StatusText tone={transaction.paymentStatus === 'paid' ? 'positive' : 'warning'}>
              {transaction.paymentStatus === 'paid' ? 'Paid' : 'Unpaid obligation'}
            </StatusText>
            {transaction.upcomingExpenseId && (
              <span className="ml-2 text-xs text-[#6B7570] dark:text-[#8B948F]">
                · Posted from upcoming expense
              </span>
            )}
          </div>
        </div>

        <dl className="divide-y divide-[#ECE8DE] text-sm dark:divide-[#29302C]">
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[#6B7570] dark:text-[#8B948F]">Category</dt>
            <dd className="flex items-center gap-2 font-medium text-[#161A18] dark:text-[#F2F0EA]">
              <CategoryIcon name={category?.icon} className="h-4 w-4 text-[#5C6660] dark:text-[#9DA6A1]" />
              {category?.name ?? 'Uncategorized'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[#6B7570] dark:text-[#8B948F]">{isIncome ? 'Account credited' : 'Account debited'}</dt>
            <dd className="flex items-center gap-2 font-medium text-[#161A18] dark:text-[#F2F0EA]">
              {account ? (
                <>
                  <InstitutionMonogram institution={account.institution} name={account.name} color={account.color} size="sm" />
                  {account.name}
                </>
              ) : (
                'Unassigned'
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[#6B7570] dark:text-[#8B948F]">Date</dt>
            <dd className="font-medium tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
              {formatDisplayDate(transaction.transactionDate, dateFmt)}
            </dd>
          </div>
          {transaction.notes && (
            <div className="py-2.5">
              <dt className="text-[#6B7570] dark:text-[#8B948F]">Notes</dt>
              <dd className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#161A18] dark:text-[#F2F0EA]">
                {transaction.notes}
              </dd>
            </div>
          )}
          {transaction.attachment && (
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-[#6B7570] dark:text-[#8B948F]">Attachment</dt>
              <dd>
                <Button variant="secondary" size="sm" onClick={() => onPreviewAttachment(transaction.attachment!)}>
                  View {transaction.attachment.fileName}
                </Button>
              </dd>
            </div>
          )}
        </dl>
      </div>
    </Modal>
  );
}
