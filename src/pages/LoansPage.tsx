import React, { useId, useMemo, useRef, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { createIdempotencyKey } from '../lib/api.ts';
import {
  centavosToInputString,
  computeLoanSummary,
  formatCurrency,
  formatDisplayDate,
  getCurrencySymbol,
  getTodayDateString,
  isValidIsoDate,
  parseAmountToCentavos,
} from '../shared/finance.ts';
import type { Loan, LoanDirection, LoanRepayment, RepaymentStatus } from '../shared/types.ts';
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

type LoanFilter = 'all' | 'borrowed' | 'lent' | 'settled';

export function LoansPage() {
  const {
    data,
    createLoan,
    updateLoan,
    deleteLoan,
    createRepayment,
    updateRepayment,
    deleteRepayment,
  } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const today = getTodayDateString();

  const [filter, setFilter] = useState<LoanFilter>('all');
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);

  // Loan modal
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
  const [direction, setDirection] = useState<LoanDirection>('borrowed');
  const [counterparty, setCounterparty] = useState('');
  const [principal, setPrincipal] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [submittingLoan, setSubmittingLoan] = useState(false);
  const [loanError, setLoanError] = useState<string | null>(null);

  // Repayment modal
  const [repayLoan, setRepayLoan] = useState<Loan | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(today);
  const [repayStatus, setRepayStatus] = useState<RepaymentStatus>('completed');
  const [repayAccountId, setRepayAccountId] = useState('');
  const [repayNotes, setRepayNotes] = useState('');
  const [submittingRepay, setSubmittingRepay] = useState(false);
  const [repayError, setRepayError] = useState<string | null>(null);

  // Delete states
  const [deletingLoan, setDeletingLoan] = useState<Loan | null>(null);
  const [deletingRepayment, setDeletingRepayment] = useState<LoanRepayment | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [togglingRepayId, setTogglingRepayId] = useState<string | null>(null);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const enrichedLoans = useMemo(() => {
    if (!data) return [];
    return data.loans.map((loan) => ({
      loan,
      summary: computeLoanSummary(loan, data.loanRepayments),
      repayments: data.loanRepayments
        .filter((r) => r.loanId === loan.id)
        .sort((a, b) => b.repaymentDate.localeCompare(a.repaymentDate)),
    }));
  }, [data]);

  const filtered = useMemo(() => {
    return enrichedLoans.filter(({ loan, summary }) => {
      if (filter === 'settled') return summary.isSettled;
      if (filter === 'borrowed') return loan.direction === 'borrowed' && !summary.isSettled;
      if (filter === 'lent') return loan.direction === 'lent' && !summary.isSettled;
      return true;
    });
  }, [enrichedLoans, filter]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const symbol = getCurrencySymbol(currency);
  const dateFmt = data.user.dateFormat;
  const accMap = new Map(data.accounts.map((a) => [a.id, a.name]));
  const activeAccounts = data.accounts.filter((a) => !a.isArchived);

  const borrowedOutstanding = enrichedLoans
    .filter((x) => x.loan.direction === 'borrowed' && !x.summary.isSettled)
    .reduce((s, x) => s + x.summary.outstandingCentavos, 0);
  const lentOutstanding = enrichedLoans
    .filter((x) => x.loan.direction === 'lent' && !x.summary.isSettled)
    .reduce((s, x) => s + x.summary.outstandingCentavos, 0);
  const activeCount = enrichedLoans.filter((x) => !x.summary.isSettled).length;

  const openCreateLoan = () => {
    resetKey();
    setEditingLoan(null);
    setDirection('borrowed');
    setCounterparty('');
    setPrincipal('');
    setStartDate(today);
    setDueDate('');
    setNotes('');
    setLoanError(null);
    setLoanModalOpen(true);
  };

  const openEditLoan = (loan: Loan) => {
    resetKey();
    setEditingLoan(loan);
    setDirection(loan.direction);
    setCounterparty(loan.counterparty);
    setPrincipal(centavosToInputString(loan.principalCentavos));
    setStartDate(loan.startDate);
    setDueDate(loan.dueDate ?? '');
    setNotes(loan.notes);
    setLoanError(null);
    setLoanModalOpen(true);
  };

  const openAddRepayment = (loan: Loan, remainingCentavos: number) => {
    setRepayLoan(loan);
    setRepayAmount(remainingCentavos > 0 ? centavosToInputString(remainingCentavos) : '');
    setRepayDate(today);
    setRepayStatus('completed');
    setRepayAccountId(activeAccounts[0]?.id ?? '');
    setRepayNotes('');
    setRepayError(null);
  };

  const handleSaveLoan = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submittingLoan) return;
    setLoanError(null);

    const cp = counterparty.trim();
    if (!cp) {
      setLoanError('Enter the lender or borrower name.');
      return;
    }
    const principalCentavos = parseAmountToCentavos(principal);
    if (principalCentavos === null || principalCentavos <= 0) {
      setLoanError('Enter a valid principal amount greater than zero.');
      return;
    }
    if (!isValidIsoDate(startDate)) {
      setLoanError('Select a valid start date.');
      return;
    }
    if (dueDate && !isValidIsoDate(dueDate)) {
      setLoanError('Select a valid due date.');
      return;
    }

    setSubmittingLoan(true);
    try {
      const payload = {
        direction,
        counterparty: cp,
        principalCentavos,
        startDate,
        dueDate: dueDate || null,
        notes: notes.trim(),
      };
      if (editingLoan) {
        await updateLoan(editingLoan.id, { ...payload, expectedVersion: editingLoan.version });
        pushToast('success', 'Loan updated.');
      } else {
        const created = await createLoan(payload, idempotencyKeyRef.current);
        setSelectedLoanId(created.id);
        pushToast('success', 'Loan recorded.');
      }
      resetKey();
      setLoanModalOpen(false);
    } catch (err) {
      setLoanError(err instanceof Error ? err.message : 'Unable to save loan.');
    } finally {
      setSubmittingLoan(false);
    }
  };

  const handleSaveRepayment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!repayLoan || submittingRepay) return;
    setRepayError(null);

    const amountCentavos = parseAmountToCentavos(repayAmount);
    if (amountCentavos === null || amountCentavos <= 0) {
      setRepayError('Enter a valid repayment amount greater than zero.');
      return;
    }
    if (!isValidIsoDate(repayDate)) {
      setRepayError('Select a valid repayment date.');
      return;
    }

    setSubmittingRepay(true);
    try {
      await createRepayment(repayLoan.id, {
        amountCentavos,
        repaymentDate: repayDate,
        status: repayStatus,
        accountId: repayAccountId || null,
        notes: repayNotes.trim(),
      });
      pushToast('success', 'Repayment recorded.');
      setRepayLoan(null);
    } catch (err) {
      setRepayError(err instanceof Error ? err.message : 'Unable to save repayment.');
    } finally {
      setSubmittingRepay(false);
    }
  };

  const handleMarkRepaymentCompleted = async (r: LoanRepayment) => {
    setTogglingRepayId(r.id);
    try {
      await updateRepayment(r.id, { status: 'completed', repaymentDate: r.repaymentDate });
      pushToast('success', 'Repayment marked completed.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to update repayment.');
    } finally {
      setTogglingRepayId(null);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleteLoading(true);
    try {
      if (deletingLoan) {
        await deleteLoan(deletingLoan.id);
        if (selectedLoanId === deletingLoan.id) setSelectedLoanId(null);
        pushToast('success', 'Loan and its repayments deleted.');
        setDeletingLoan(null);
      } else if (deletingRepayment) {
        await deleteRepayment(deletingRepayment.id);
        pushToast('success', 'Repayment removed.');
        setDeletingRepayment(null);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loans"
        subtitle="Track borrowed and lent funds separately from ordinary income and expenses. Repayments never double-count into your cash-flow totals."
        actions={
          <Button size="sm" onClick={openCreateLoan}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add loan
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Surface padding="md">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Borrowed outstanding</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
            {formatCurrency(borrowedOutstanding, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7570] dark:text-[#8B948F]">Remaining amount you owe</p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Lent outstanding</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#0F6A4B] dark:text-[#3ECF9B]">
            {formatCurrency(lentOutstanding, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7570] dark:text-[#8B948F]">Remaining owed to you</p>
        </Surface>
        <Surface padding="md">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Active loans</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">{activeCount}</p>
          <p className="mt-1 text-xs text-[#6B7570] dark:text-[#8B948F]">
            {enrichedLoans.length - activeCount} settled
          </p>
        </Surface>
      </div>

      <SegmentedControl<LoanFilter>
        ariaLabel="Filter loans"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'borrowed', label: 'Borrowed' },
          { value: 'lent', label: 'Lent' },
          { value: 'settled', label: 'Settled' },
        ]}
      />

      {filtered.length === 0 ? (
        <Surface padding="md">
          <EmptyState
            title={enrichedLoans.length === 0 ? 'No loans recorded yet' : 'No loans in this filter'}
            description="Record money borrowed or lent, then log partial or full repayments to track remaining balances."
            actionLabel={enrichedLoans.length === 0 ? 'Add loan' : undefined}
            onAction={enrichedLoans.length === 0 ? openCreateLoan : undefined}
          />
        </Surface>
      ) : (
        <div className="space-y-4">
          {filtered.map(({ loan, summary, repayments }) => {
            const expanded = selectedLoanId === loan.id || filtered.length === 1;
            return (
              <Surface key={loan.id} padding="md" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <button
                    type="button"
                    onClick={() => setSelectedLoanId(expanded && filtered.length > 1 ? null : loan.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">
                        {loan.counterparty}
                      </h2>
                      <StatusText tone={summary.isSettled ? 'positive' : loan.direction === 'borrowed' ? 'warning' : 'info'}>
                        {summary.isSettled ? 'Settled' : loan.direction === 'borrowed' ? 'Borrowed' : 'Lent'}
                      </StatusText>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6B7570] dark:text-[#8B948F] tabular-nums">
                      Principal {formatCurrency(loan.principalCentavos, currency)} · Started{' '}
                      {formatDisplayDate(loan.startDate, dateFmt)}
                      {loan.dueDate ? ` · Due ${formatDisplayDate(loan.dueDate, dateFmt)}` : ''}
                    </p>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="mr-2 text-right">
                      <p className="text-[11px] text-[#6B7570] dark:text-[#8B948F]">Outstanding</p>
                      <p className="text-base font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                        {formatCurrency(summary.outstandingCentavos, currency)}
                      </p>
                    </div>
                    {!summary.isSettled && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openAddRepayment(loan, summary.outstandingCentavos)}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Add repayment
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditLoan(loan)}
                      aria-label={`Edit loan with ${loan.counterparty}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingLoan(loan)}
                      aria-label={`Delete loan with ${loan.counterparty}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#FCEAEA] hover:text-[#B91C1C] dark:text-[#9DA6A1] dark:hover:bg-[#3A1E1E] dark:hover:text-[#F87171]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE4] dark:bg-[#272D2A]">
                    <div
                      className="h-full rounded-full bg-[#0F6A4B] transition-all duration-300 dark:bg-[#2FB584]"
                      style={{ width: `${summary.percentRepaid}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums text-[#6B7570] dark:text-[#8B948F]">
                    <span>
                      Repaid {formatCurrency(summary.repaidCentavos, currency)} ({summary.percentRepaid}%)
                      {summary.scheduledCentavos > 0
                        ? ` · ${formatCurrency(summary.scheduledCentavos, currency)} scheduled`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedLoanId(expanded ? null : loan.id)}
                      className="font-medium text-[#0F6A4B] hover:underline dark:text-[#3ECF9B]"
                    >
                      {repayments.length} {repayments.length === 1 ? 'repayment' : 'repayments'}
                      {filtered.length > 1 ? (expanded ? ' · Hide' : ' · Show') : ''}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-[#ECE8DE] pt-3 dark:border-[#29302C]">
                    {loan.notes && (
                      <p className="mb-3 text-xs leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">{loan.notes}</p>
                    )}
                    {repayments.length === 0 ? (
                      <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">No repayments recorded yet.</p>
                    ) : (
                      <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
                        {repayments.map((r) => (
                          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                            <div className="min-w-0">
                              <span className="font-medium tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                                {formatDisplayDate(r.repaymentDate, dateFmt)}
                              </span>
                              <span className="mx-1.5 text-[#C7C1B4]" aria-hidden="true">·</span>
                              <StatusText tone={r.status === 'completed' ? 'positive' : 'warning'}>
                                {r.status === 'completed' ? 'Completed' : 'Scheduled'}
                              </StatusText>
                              {r.accountId && (
                                <span className="ml-1.5 text-[#6B7570] dark:text-[#8B948F]">
                                  · Ref: {accMap.get(r.accountId) ?? 'Account'}
                                </span>
                              )}
                              {r.notes && (
                                <span className="ml-1.5 text-[#6B7570] dark:text-[#8B948F]">· {r.notes}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                                {formatCurrency(r.amountCentavos, currency)}
                              </span>
                              {r.status === 'scheduled' && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  loading={togglingRepayId === r.id}
                                  onClick={() => void handleMarkRepaymentCompleted(r)}
                                >
                                  <Check className="h-3.5 w-3.5 text-[#0F6A4B]" aria-hidden="true" />
                                  Complete
                                </Button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeletingRepayment(r)}
                                aria-label="Delete repayment"
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#6B7570] hover:bg-[#FCEAEA] hover:text-[#B91C1C]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </Surface>
            );
          })}
        </div>
      )}

      {/* Loan Modal */}
      <Modal
        open={loanModalOpen}
        onClose={() => setLoanModalOpen(false)}
        title={editingLoan ? 'Edit loan' : 'Add loan'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLoanModalOpen(false)} disabled={submittingLoan}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveLoan()} loading={submittingLoan}>
              {editingLoan ? 'Save changes' : 'Save loan'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSaveLoan(e)} className="space-y-4">
          <FormError message={loanError} onRetry={loanError ? () => void handleSaveLoan() : undefined} />
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]">Loan type</span>
            <SegmentedControl<LoanDirection>
              ariaLabel="Loan direction"
              value={direction}
              onChange={(v) => {
                setDirection(v);
                resetKey();
              }}
              options={[
                { value: 'borrowed', label: 'Borrowed' },
                { value: 'lent', label: 'Lent' },
              ]}
            />
          </div>
          <Field label={direction === 'borrowed' ? 'Lender' : 'Borrower'} htmlFor={`${baseId}-cp`} required>
            <Input
              id={`${baseId}-cp`}
              maxLength={120}
              placeholder={direction === 'borrowed' ? 'e.g. Juan Dela Cruz, Bank' : 'e.g. Maria Santos'}
              value={counterparty}
              onChange={(e) => {
                setCounterparty(e.target.value);
                resetKey();
              }}
              autoFocus
            />
          </Field>
          <Field label={`Principal amount (${symbol})`} htmlFor={`${baseId}-principal`} required>
            <Input
              id={`${baseId}-principal`}
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              className="tabular-nums"
              value={principal}
              onChange={(e) => {
                setPrincipal(e.target.value);
                resetKey();
              }}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor={`${baseId}-start`} required>
              <Input
                id={`${baseId}-start`}
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  resetKey();
                }}
              />
            </Field>
            <Field label="Due date (optional)" htmlFor={`${baseId}-due`}>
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

      {/* Repayment Modal */}
      <Modal
        open={Boolean(repayLoan)}
        onClose={() => !submittingRepay && setRepayLoan(null)}
        title="Add repayment"
        description={
          repayLoan
            ? `Record a payment for ${repayLoan.counterparty}. Once completed repayments reach the principal, the loan settles automatically.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRepayLoan(null)} disabled={submittingRepay}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveRepayment()} loading={submittingRepay}>
              Save repayment
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSaveRepayment(e)} className="space-y-4">
          <FormError message={repayError} onRetry={repayError ? () => void handleSaveRepayment() : undefined} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Amount (${symbol})`} htmlFor={`${baseId}-ramt`} required>
              <Input
                id={`${baseId}-ramt`}
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                value={repayAmount}
                onChange={(e) => setRepayAmount(e.target.value)}
                autoFocus
              />
            </Field>
            <Field label="Date" htmlFor={`${baseId}-rdate`} required>
              <Input id={`${baseId}-rdate`} type="date" value={repayDate} onChange={(e) => setRepayDate(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Status" htmlFor={`${baseId}-rstatus`} required>
              <Select
                id={`${baseId}-rstatus`}
                value={repayStatus}
                onChange={(e) => setRepayStatus(e.target.value as RepaymentStatus)}
              >
                <option value="completed">Completed</option>
                <option value="scheduled">Scheduled</option>
              </Select>
            </Field>
            <Field label="Account reference (optional)" htmlFor={`${baseId}-racc`}>
              <Select id={`${baseId}-racc`} value={repayAccountId} onChange={(e) => setRepayAccountId(e.target.value)}>
                <option value="">None</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Notes (optional)" htmlFor={`${baseId}-rnotes`}>
            <Textarea id={`${baseId}-rnotes`} rows={2} value={repayNotes} onChange={(e) => setRepayNotes(e.target.value)} />
          </Field>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingLoan || deletingRepayment)}
        onClose={() => {
          setDeletingLoan(null);
          setDeletingRepayment(null);
        }}
        onConfirm={handleConfirmDelete}
        loading={deleteLoading}
        title={deletingLoan ? 'Delete loan?' : 'Delete repayment?'}
        message={
          deletingLoan
            ? `Delete the loan record with "${deletingLoan.counterparty}" and all linked repayments?`
            : 'Remove this repayment? The loan outstanding balance and settled status will recalculate.'
        }
      />
    </div>
  );
}
