import React, { useId, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { createIdempotencyKey } from '../lib/api.ts';
import {
  centavosToInputString,
  computeBudgetProgress,
  formatCurrency,
  getCurrencySymbol,
  getTodayDateString,
  parseAmountToCentavos,
} from '../shared/finance.ts';
import type { Budget, BudgetPeriod } from '../shared/types.ts';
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

export function BudgetsPage() {
  const { data, createBudget, updateBudget, deleteBudget } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const today = getTodayDateString();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState<BudgetPeriod>('monthly');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<Budget | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const progressList = useMemo(() => {
    if (!data) return [];
    return computeBudgetProgress(data.budgets, data.transactions, data.categories, today).sort(
      (a, b) => b.percentUsed - a.percentUsed,
    );
  }, [data, today]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const symbol = getCurrencySymbol(currency);
  const expenseCategories = data.categories
    .filter((c) => c.kind === 'expense' && (!c.isArchived || c.id === categoryId))
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalBudgeted = progressList.reduce((s, b) => s + b.budget.amountCentavos, 0);
  const totalSpent = progressList.reduce((s, b) => s + b.spentCentavos, 0);
  const totalRemaining = totalBudgeted - totalSpent;

  const openCreate = () => {
    resetKey();
    setEditing(null);
    setCategoryId(expenseCategories[0]?.id ?? '');
    setAmount('');
    setPeriod('monthly');
    setNotes('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (b: Budget) => {
    resetKey();
    setEditing(b);
    setCategoryId(b.categoryId);
    setAmount(centavosToInputString(b.amountCentavos));
    setPeriod(b.period);
    setNotes(b.notes);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setError(null);

    if (!categoryId) {
      setError('Select an expense category.');
      return;
    }
    const amountCentavos = parseAmountToCentavos(amount);
    if (amountCentavos === null || amountCentavos <= 0) {
      setError('Enter a valid budget limit greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = { categoryId, amountCentavos, period, notes: notes.trim() };
      if (editing) {
        await updateBudget(editing.id, { ...payload, expectedVersion: editing.version });
        pushToast('success', 'Budget updated.');
      } else {
        await createBudget(payload, idempotencyKeyRef.current);
        pushToast('success', 'Budget created.');
      }
      resetKey();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save budget.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await deleteBudget(deleting.id);
      pushToast('success', 'Budget removed.');
      setDeleting(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to delete budget.');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Budgets"
        subtitle="Spending limits per expense category. Unpaid and upcoming expenses are excluded until marked paid."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add budget
          </Button>
        }
      />

      {progressList.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Surface padding="md">
            <p className="text-xs text-kk-muted">Total budgeted</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-kk-ink">
              {formatCurrency(totalBudgeted, currency)}
            </p>
            <p className="mt-1 text-xs text-kk-muted">
              Across {progressList.length} active {progressList.length === 1 ? 'limit' : 'limits'}
            </p>
          </Surface>
          <Surface padding="md">
            <p className="text-xs text-kk-muted">Spent (paid)</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-kk-ink">
              {formatCurrency(totalSpent, currency)}
            </p>
            <p className="mt-1 text-xs tabular-nums text-kk-muted">
              {totalBudgeted > 0 ? Math.round((totalSpent / totalBudgeted) * 100) : 0}% of combined limits
            </p>
          </Surface>
          <Surface padding="md">
            <p className="text-xs text-kk-muted">Remaining</p>
            <p
              className={`mt-1.5 text-2xl font-semibold tabular-nums ${
 totalRemaining < 0 ? 'text-kk-danger' : 'text-kk-positive'
 }`}
            >
              {formatCurrency(totalRemaining, currency)}
            </p>
            <p className="mt-1 text-xs text-kk-muted">
              {totalRemaining < 0 ? 'Over combined limit' : 'Within combined limit'}
            </p>
          </Surface>
        </div>
      )}

      {progressList.length === 0 ? (
        <Surface padding="md">
          <EmptyState
            title="No budgets configured yet"
            description="Create a weekly, monthly, or yearly spending limit for any expense category to monitor progress automatically."
            actionLabel="Create budget"
            onAction={openCreate}
          />
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {progressList.map((item) => (
            <Surface key={item.budget.id} padding="md" className="space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.categoryColor }}
                      aria-hidden="true"
                    />
                    <h2 className="truncate text-base font-semibold text-kk-ink">
                      {item.categoryName}
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-kk-muted capitalize">
                    {item.budget.period} · {item.periodLabel} ·{' '}
                    <StatusText
                      tone={item.status === 'exceeded' ? 'danger' : item.status === 'warning' ? 'warning' : 'positive'}
                    >
                      {item.status === 'exceeded'
                        ? 'Over budget'
                        : item.status === 'warning'
                          ? 'Approaching limit'
                          : 'On track'}
                    </StatusText>
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(item.budget)}
                    aria-label={`Edit ${item.categoryName} budget`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-kk-muted hover:bg-kk-surface-2 hover:text-kk-ink"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(item.budget)}
                    aria-label={`Delete ${item.categoryName} budget`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-kk-muted hover:bg-kk-danger-soft hover:text-kk-danger "
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-kk-track">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
 item.status === 'exceeded'
 ? 'bg-kk-danger'
 : item.status === 'warning'
 ? 'bg-kk-warning'
 : 'bg-kk-positive'
 }`}
                  style={{ width: `${Math.min(100, item.percentUsed)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-kk-ink-2 ">
                  Spent{' '}
                  <strong className="font-semibold text-kk-ink">
                    {formatCurrency(item.spentCentavos, currency)}
                  </strong>{' '}
                  of {formatCurrency(item.budget.amountCentavos, currency)} ({item.percentUsed}%)
                </span>
                <span
                  className={`font-medium ${
 item.remainingCentavos < 0
 ? 'text-kk-danger'
 : 'text-kk-positive'
 }`}
                >
                  {item.remainingCentavos < 0
                    ? `${formatCurrency(Math.abs(item.remainingCentavos), currency)} over`
                    : `${formatCurrency(item.remainingCentavos, currency)} left`}
                </span>
              </div>

              {item.budget.notes && (
                <p className="text-xs text-kk-muted">{item.budget.notes}</p>
              )}
            </Surface>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit budget' : 'Add budget'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={() => void handleSubmit()} loading={submitting}>
              {editing ? 'Save changes' : 'Save budget'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <FormError message={error} onRetry={error ? () => void handleSubmit() : undefined} />
          <Field label="Expense category" htmlFor={`${baseId}-cat`} required>
            <Select
              id={`${baseId}-cat`}
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                resetKey();
              }}
            >
              <option value="">Select category</option>
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Limit (${symbol})`} htmlFor={`${baseId}-amt`} required>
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
            <Field label="Period" htmlFor={`${baseId}-period`} required>
              <Select
                id={`${baseId}-period`}
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value as BudgetPeriod);
                  resetKey();
                }}
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </Field>
          </div>
          <Field label="Notes (optional)" htmlFor={`${baseId}-notes`}>
            <Textarea
              id={`${baseId}-notes`}
              rows={2}
              maxLength={400}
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
        title="Delete budget?"
        message="Removing this spending limit will not affect any of your saved transactions."
      />
    </div>
  );
}
