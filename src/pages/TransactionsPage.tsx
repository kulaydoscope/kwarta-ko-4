import { useMemo, useState } from 'react';
import { Check, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { triggerBlobDownload } from '../lib/api.ts';
import {
  buildSafeCsv,
  centavosToInputString,
  formatCurrency,
  formatDisplayDate,
  getTodayDateString,
  isDateInRange,
} from '../shared/finance.ts';
import type { AttachmentMeta, Transaction, TransactionKind } from '../shared/types.ts';
import { TransactionDetailModal } from '../components/TransactionModal.tsx';
import { AttachmentTriggerButton } from '../components/ui/AttachmentField.tsx';
import { CategoryIcon } from '../components/ui/Icons.tsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  PageHeader,
  Select,
  StatusText,
  Surface,
} from '../components/ui/Primitives.tsx';

type SortKey = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

interface TransactionsPageProps {
  mode: 'all' | 'income' | 'expenses';
  onAddTransaction: (kind: TransactionKind, lockKind?: boolean) => void;
  onEditTransaction: (tx: Transaction) => void;
  onPreviewAttachment: (meta: AttachmentMeta) => void;
}

export function TransactionsPage({
  mode,
  onAddTransaction,
  onEditTransaction,
  onPreviewAttachment,
}: TransactionsPageProps) {
  const { data, updateTransaction, deleteTransaction } = useAuthData();
  const { pushToast } = useToast();

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | TransactionKind>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('date_desc');

  const [detailTx, setDetailTx] = useState<Transaction | null>(null);
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const effectiveKind = mode === 'income' ? 'income' : mode === 'expenses' ? 'expense' : kindFilter;

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const catMap = new Map(data.categories.map((c) => [c.id, c.name.toLowerCase()]));
    const accMap = new Map(data.accounts.map((a) => [a.id, a.name.toLowerCase()]));

    const list = data.transactions.filter((tx) => {
      if (effectiveKind !== 'all' && tx.kind !== effectiveKind) return false;
      if (categoryFilter === 'uncategorized' && tx.categoryId !== null) return false;
      if (categoryFilter !== 'all' && categoryFilter !== 'uncategorized' && tx.categoryId !== categoryFilter) {
        return false;
      }
      if (accountFilter === 'unassigned' && tx.accountId !== null) return false;
      if (accountFilter !== 'all' && accountFilter !== 'unassigned' && tx.accountId !== accountFilter) {
        return false;
      }
      if (statusFilter !== 'all' && tx.paymentStatus !== statusFilter) return false;
      if (startDate || endDate) {
        const s = startDate || '0000-01-01';
        const e = endDate || '9999-12-31';
        if (!isDateInRange(tx.transactionDate, { startDate: s <= e ? s : e, endDate: s <= e ? e : s })) {
          return false;
        }
      }
      if (q) {
        const catName = tx.categoryId ? catMap.get(tx.categoryId) ?? '' : '';
        const accName = tx.accountId ? accMap.get(tx.accountId) ?? '' : '';
        return (
          tx.title.toLowerCase().includes(q) ||
          tx.notes.toLowerCase().includes(q) ||
          catName.includes(q) ||
          accName.includes(q)
        );
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'date_asc':
          return a.transactionDate.localeCompare(b.transactionDate) || a.createdAt.localeCompare(b.createdAt);
        case 'amount_desc':
          return b.amountCentavos - a.amountCentavos;
        case 'amount_asc':
          return a.amountCentavos - b.amountCentavos;
        case 'date_desc':
        default:
          return b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt);
      }
    });
    return list;
  }, [data, effectiveKind, categoryFilter, accountFilter, statusFilter, startDate, endDate, query, sortBy]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const dateFmt = data.user.dateFormat;
  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));

  const totals = filtered.reduce(
    (acc, tx) => {
      if (tx.kind === 'income') acc.income += tx.amountCentavos;
      else if (tx.paymentStatus === 'paid') acc.paidExpense += tx.amountCentavos;
      else acc.unpaidExpense += tx.amountCentavos;
      return acc;
    },
    { income: 0, paidExpense: 0, unpaidExpense: 0 },
  );

  const hasFilters =
    Boolean(query.trim()) ||
    (mode === 'all' && kindFilter !== 'all') ||
    categoryFilter !== 'all' ||
    accountFilter !== 'all' ||
    statusFilter !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const clearFilters = () => {
    setQuery('');
    setKindFilter('all');
    setCategoryFilter('all');
    setAccountFilter('all');
    setStatusFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const handleMarkPaid = async (tx: Transaction) => {
    if (!tx.accountId) {
      onEditTransaction(tx);
      pushToast('info', 'Select a paying account before marking this expense paid.');
      return;
    }
    setMarkingId(tx.id);
    try {
      await updateTransaction(tx.id, {
        paymentStatus: 'paid',
        expectedVersion: tx.version,
      });
      pushToast('success', `Marked "${tx.title}" as paid.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to mark expense paid.');
    } finally {
      setMarkingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTx) return;
    setDeleteLoading(true);
    try {
      await deleteTransaction(deletingTx.id);
      pushToast('success', 'Transaction deleted.');
      setDeletingTx(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to delete transaction.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Date', 'Type', 'Title', 'Category', 'Account', 'Status', 'Amount', 'Currency', 'Notes'];
    const rows = filtered.map((tx) => [
      tx.transactionDate,
      tx.kind,
      tx.title,
      tx.categoryId ? catMap.get(tx.categoryId)?.name ?? 'Uncategorized' : 'Uncategorized',
      tx.accountId ? accMap.get(tx.accountId)?.name ?? 'Unassigned' : 'Unassigned',
      tx.paymentStatus,
      centavosToInputString(tx.amountCentavos),
      currency,
      tx.notes,
    ]);
    const csv = buildSafeCsv(headers, rows);
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `kwartako-${mode}-${getTodayDateString()}.csv`);
  };

  const title = mode === 'income' ? 'Income' : mode === 'expenses' ? 'Expenses' : 'Transactions';
  const subtitle =
    mode === 'income'
      ? 'All recorded income inflows. Transfers and borrowed loans are managed separately.'
      : mode === 'expenses'
        ? 'Paid and unpaid expense entries. Unpaid expenses remain out of balances until settled.'
        : 'Complete ledger of recorded income and expenses.';

  const addKind: TransactionKind = mode === 'income' ? 'income' : 'expense';
  const categoryOptions = data.categories
    .filter((c) => (effectiveKind === 'all' ? true : c.kind === effectiveKind))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {filtered.length > 0 && (
              <Button variant="secondary" size="sm" onClick={handleExportCsv}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Export CSV
              </Button>
            )}
            <Button size="sm" onClick={() => onAddTransaction(addKind, mode !== 'all')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {mode === 'income' ? 'Add income' : mode === 'expenses' ? 'Add expense' : 'Add entry'}
            </Button>
          </>
        }
      />

      {/* Filter bar */}
      <Surface padding="sm" className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative sm:col-span-2 lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8580]" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search transactions"
              placeholder="Search title, category, account, or notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="!h-10 pl-9"
            />
          </div>

          {mode === 'all' && (
            <Select
              aria-label="Filter by type"
              value={kindFilter}
              onChange={(e) => {
                setKindFilter(e.target.value as 'all' | TransactionKind);
                setCategoryFilter('all');
              }}
              className="!h-10 lg:col-span-2"
            >
              <option value="all">All types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </Select>
          )}

          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={`!h-10 ${mode === 'all' ? 'lg:col-span-2' : 'lg:col-span-3'}`}
          >
            <option value="all">All categories</option>
            <option value="uncategorized">Uncategorized</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by account"
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className={`!h-10 ${mode === 'all' ? 'lg:col-span-2' : 'lg:col-span-3'}`}
          >
            <option value="all">All accounts</option>
            <option value="unassigned">Unassigned</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Sort transactions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="!h-10 lg:col-span-2"
          >
            <option value="date_desc">Newest first</option>
            <option value="date_asc">Oldest first</option>
            <option value="amount_desc">Highest amount</option>
            <option value="amount_asc">Lowest amount</option>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="From date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-9 rounded-lg border border-[#DDD8CB] bg-white px-2.5 text-xs text-[#161A18] focus:border-[#0F6A4B] focus:outline-none dark:border-[#323A36] dark:bg-[#171B19] dark:text-[#F2F0EA]"
            />
            <span className="text-xs text-[#6B7570]" aria-hidden="true">to</span>
            <input
              type="date"
              aria-label="To date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-9 rounded-lg border border-[#DDD8CB] bg-white px-2.5 text-xs text-[#161A18] focus:border-[#0F6A4B] focus:outline-none dark:border-[#323A36] dark:bg-[#171B19] dark:text-[#F2F0EA]"
            />
            {mode !== 'income' && (
              <Select
                aria-label="Filter by payment status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'paid' | 'unpaid')}
                className="!h-9 !w-auto !py-0 !text-xs"
              >
                <option value="all">All statuses</option>
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
              </Select>
            )}
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Reset
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-[#5C6660] dark:text-[#9DA6A1]">
            <span>{filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}</span>
            {mode !== 'expenses' && (
              <span>
                Income:{' '}
                <strong className="font-semibold text-[#0F6A4B] dark:text-[#3ECF9B]">
                  {formatCurrency(totals.income, currency)}
                </strong>
              </span>
            )}
            {mode !== 'income' && (
              <>
                <span>
                  Paid:{' '}
                  <strong className="font-semibold text-[#161A18] dark:text-[#F2F0EA]">
                    {formatCurrency(totals.paidExpense, currency)}
                  </strong>
                </span>
                <span>
                  Unpaid:{' '}
                  <strong className="font-semibold text-[#A15007] dark:text-[#FBBF24]">
                    {formatCurrency(totals.unpaidExpense, currency)}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>
      </Surface>

      {/* Ledger list */}
      <Surface padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            title={hasFilters ? 'No matching transactions' : `No ${mode === 'all' ? 'transactions' : mode} recorded yet`}
            description={
              hasFilters
                ? 'Try widening your date range or clearing active filters.'
                : 'Add your first entry to keep your balances and reports up to date.'
            }
            actionLabel={hasFilters ? 'Clear filters' : mode === 'income' ? 'Add income' : 'Add expense'}
            onAction={hasFilters ? clearFilters : () => onAddTransaction(addKind, mode !== 'all')}
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#ECE8DE] bg-[#FAF9F5] text-xs font-medium text-[#5C6660] dark:border-[#29302C] dark:bg-[#171B19] dark:text-[#9DA6A1]">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
                  {filtered.map((tx) => {
                    const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                    const acc = tx.accountId ? accMap.get(tx.accountId) : undefined;
                    const isIncome = tx.kind === 'income';
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => setDetailTx(tx)}
                        className="cursor-pointer transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#222725]"
                      >
                        <td className="whitespace-nowrap px-5 py-3.5 text-xs tabular-nums text-[#5C6660] dark:text-[#9DA6A1]">
                          {formatDisplayDate(tx.transactionDate, dateFmt)}
                        </td>
                        <td className="max-w-[260px] px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-[#161A18] dark:text-[#F2F0EA]">{tx.title}</span>
                            <AttachmentTriggerButton attachment={tx.attachment} onClick={onPreviewAttachment} />
                          </div>
                          {tx.notes && (
                            <p className="truncate text-xs text-[#6B7570] dark:text-[#8B948F]">{tx.notes}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[#454E49] dark:text-[#C2C9C5]">
                          <span className="inline-flex items-center gap-1.5">
                            <CategoryIcon name={cat?.icon} className="h-3.5 w-3.5 text-[#6B7570]" />
                            {cat?.name ?? 'Uncategorized'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[#454E49] dark:text-[#C2C9C5]">
                          {acc?.name ?? 'Unassigned'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusText tone={tx.paymentStatus === 'paid' ? 'positive' : 'warning'}>
                            {tx.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                          </StatusText>
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums ${
                            isIncome
                              ? 'text-[#0F6A4B] dark:text-[#3ECF9B]'
                              : 'text-[#161A18] dark:text-[#F2F0EA]'
                          }`}
                        >
                          {isIncome ? '+' : '-'}
                          {formatCurrency(tx.amountCentavos, currency)}
                        </td>
                        <td
                          className="whitespace-nowrap px-5 py-3.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            {tx.kind === 'expense' && tx.paymentStatus === 'unpaid' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                loading={markingId === tx.id}
                                onClick={() => void handleMarkPaid(tx)}
                                aria-label={`Mark ${tx.title} paid`}
                              >
                                <Check className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
                                Mark paid
                              </Button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`Edit ${tx.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C] dark:hover:text-[#F2F0EA]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTx(tx)}
                              aria-label={`Delete ${tx.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#FCEAEA] hover:text-[#B91C1C] dark:text-[#9DA6A1] dark:hover:bg-[#3A1E1E] dark:hover:text-[#F87171]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked rows */}
            <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C] md:hidden">
              {filtered.map((tx) => {
                const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
                const acc = tx.accountId ? accMap.get(tx.accountId) : undefined;
                const isIncome = tx.kind === 'income';
                return (
                  <li key={tx.id} className="flex items-start justify-between gap-2 px-4 py-3.5 active:bg-[#FAF9F5] dark:active:bg-[#222725]">
                    <button
                      type="button"
                      onClick={() => setDetailTx(tx)}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F2EFE8] text-[#454E49] dark:bg-[#252B28] dark:text-[#C2C9C5]">
                        <CategoryIcon name={cat?.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#161A18] dark:text-[#F2F0EA]">{tx.title}</p>
                        <p className="truncate text-xs text-[#6B7570] dark:text-[#8B948F]">
                          {cat?.name ?? 'Uncategorized'} · {acc?.name ?? 'Unassigned'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#7B8580] dark:text-[#86908B] tabular-nums">
                          {formatDisplayDate(tx.transactionDate, dateFmt)}
                          {tx.paymentStatus === 'unpaid' ? ' · Unpaid' : ''}
                        </p>
                      </div>
                    </button>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <button
                        type="button"
                        onClick={() => setDetailTx(tx)}
                        className={`text-sm font-semibold tabular-nums ${
                          isIncome ? 'text-[#0F6A4B] dark:text-[#3ECF9B]' : 'text-[#161A18] dark:text-[#F2F0EA]'
                        }`}
                      >
                        {isIncome ? '+' : '-'}
                        {formatCurrency(tx.amountCentavos, currency)}
                      </button>
                      <AttachmentTriggerButton attachment={tx.attachment} onClick={onPreviewAttachment} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Surface>

      <TransactionDetailModal
        transaction={detailTx}
        onClose={() => setDetailTx(null)}
        onEdit={onEditTransaction}
        onDelete={setDeletingTx}
        onPreviewAttachment={onPreviewAttachment}
      />

      <ConfirmDialog
        open={Boolean(deletingTx)}
        onClose={() => setDeletingTx(null)}
        onConfirm={handleConfirmDelete}
        loading={deleteLoading}
        title="Delete transaction?"
        message={
          deletingTx?.upcomingExpenseId
            ? `Delete "${deletingTx.title}"? The linked upcoming expense will automatically reopen so no obligation is lost.`
            : `Delete "${deletingTx?.title ?? ''}"? Account balances and reports will recalculate immediately.`
        }
      />
    </div>
  );
}
