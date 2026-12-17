import React, { useId, useMemo, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { createIdempotencyKey } from '../lib/api.ts';
import {
  centavosToInputString,
  formatCurrency,
  formatDisplayDate,
  getCurrencySymbol,
  getDeliveryActiveSummary,
  getTodayDateString,
  isValidIsoDate,
  parseAmountToCentavos,
} from '../shared/finance.ts';
import {
  DELIVERY_STATUS_META,
  DELIVERY_STATUS_ORDER,
  type AttachmentMeta,
  type Delivery,
  type DeliveryPlatform,
  type DeliveryStatus,
} from '../shared/types.ts';
import { AttachmentField } from '../components/ui/AttachmentField.tsx';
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
  type StatusTone,
} from '../components/ui/Primitives.tsx';

function mapDeliveryTone(tone: (typeof DELIVERY_STATUS_META)[DeliveryStatus]['tone']): StatusTone {
  return tone === 'success' ? 'positive' : tone;
}

export function DeliveriesPage({ onPreviewAttachment }: { onPreviewAttachment: (meta: AttachmentMeta) => void }) {
  const { data, createDelivery, updateDelivery, deleteDelivery } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();
  const today = getTodayDateString();

  const [platformFilter, setPlatformFilter] = useState<'all' | DeliveryPlatform>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DeliveryStatus>('all');
  const [query, setQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Delivery | null>(null);
  const [platform, setPlatform] = useState<DeliveryPlatform>('Shopee');
  const [productName, setProductName] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [orderDate, setOrderDate] = useState(today);
  const [expectedArrivalDate, setExpectedArrivalDate] = useState('');
  const [actualArrivalDate, setActualArrivalDate] = useState('');
  const [amount, setAmount] = useState('');
  const [status, setStatus] = useState<DeliveryStatus>('ordered');
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<AttachmentMeta | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<Delivery | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const resetKey = () => {
    idempotencyKeyRef.current = createIdempotencyKey();
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.deliveries
      .filter((d) => {
        if (platformFilter !== 'all' && d.platform !== platformFilter) return false;
        if (statusFilter !== 'all' && d.status !== statusFilter) return false;
        if (q) {
          return (
            d.productName.toLowerCase().includes(q) ||
            d.orderRef.toLowerCase().includes(q) ||
            d.notes.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.createdAt.localeCompare(a.createdAt));
  }, [data, platformFilter, statusFilter, query]);

  if (!data) return null;

  const currency = data.user.currencyCode;
  const symbol = getCurrencySymbol(currency);
  const dateFmt = data.user.dateFormat;
  const counts = getDeliveryActiveSummary(data.deliveries);
  const inTransitCount = counts.ordered + counts.to_ship + counts.shipped;
  const activeValue = data.deliveries
    .filter((d) => d.status !== 'delivered' && d.status !== 'cancelled' && d.status !== 'returned')
    .reduce((s, d) => s + d.amountCentavos, 0);

  const openCreate = () => {
    resetKey();
    setEditing(null);
    setPlatform('Shopee');
    setProductName('');
    setOrderRef('');
    setOrderDate(today);
    setExpectedArrivalDate('');
    setActualArrivalDate('');
    setAmount('');
    setStatus('ordered');
    setNotes('');
    setAttachment(null);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (d: Delivery) => {
    resetKey();
    setEditing(d);
    setPlatform(d.platform);
    setProductName(d.productName);
    setOrderRef(d.orderRef);
    setOrderDate(d.orderDate);
    setExpectedArrivalDate(d.expectedArrivalDate ?? '');
    setActualArrivalDate(d.actualArrivalDate ?? '');
    setAmount(centavosToInputString(d.amountCentavos));
    setStatus(d.status);
    setNotes(d.notes);
    setAttachment(d.attachment);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setError(null);

    const name = productName.trim();
    if (!name) {
      setError('Enter the product name or order item.');
      return;
    }
    const amountCentavos = parseAmountToCentavos(amount, { allowZero: true });
    if (amountCentavos === null || amountCentavos < 0) {
      setError('Enter a valid non-negative order amount (or 0.00).');
      return;
    }
    if (!isValidIsoDate(orderDate)) {
      setError('Select a valid order date.');
      return;
    }
    if (expectedArrivalDate && !isValidIsoDate(expectedArrivalDate)) {
      setError('Enter a valid expected arrival date.');
      return;
    }
    if (actualArrivalDate && !isValidIsoDate(actualArrivalDate)) {
      setError('Enter a valid actual arrival date.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        platform,
        productName: name,
        orderRef: orderRef.trim(),
        orderDate,
        expectedArrivalDate: expectedArrivalDate || null,
        actualArrivalDate: status === 'delivered' ? actualArrivalDate || today : actualArrivalDate || null,
        amountCentavos,
        status,
        notes: notes.trim(),
        attachmentId: attachment?.id ?? null,
      };
      if (editing) {
        await updateDelivery(editing.id, { ...payload, expectedVersion: editing.version });
        pushToast('success', 'Delivery updated.');
      } else {
        await createDelivery(payload, idempotencyKeyRef.current);
        pushToast('success', 'Delivery saved.');
      }
      resetKey();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save delivery.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatus = async (d: Delivery, nextStatus: DeliveryStatus) => {
    if (d.status === nextStatus) return;
    setUpdatingId(d.id);
    try {
      await updateDelivery(d.id, {
        status: nextStatus,
        actualArrivalDate: nextStatus === 'delivered' ? d.actualArrivalDate ?? today : d.actualArrivalDate,
        expectedVersion: d.version,
      });
      pushToast('success', `Updated "${d.productName}" to ${DELIVERY_STATUS_META[nextStatus].label.toLowerCase()}.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to update delivery status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await deleteDelivery(deleting.id);
      pushToast('success', 'Delivery removed.');
      setDeleting(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to delete delivery.');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery tracker"
        subtitle="Manual order tracking for Shopee and TikTok Shop. Order amounts are tracked separately from posted expenses and do not connect automatically to courier APIs."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add delivery
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Surface padding="sm">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Preparing / shipped</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">{inTransitCount}</p>
        </Surface>
        <Surface padding="sm">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Out for delivery</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#A15007] dark:text-[#FBBF24]">
            {counts.out_for_delivery}
          </p>
        </Surface>
        <Surface padding="sm">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Delivered</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#0F6A4B] dark:text-[#3ECF9B]">{counts.delivered}</p>
        </Surface>
        <Surface padding="sm">
          <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">Active order value</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
            {formatCurrency(activeValue, currency)}
          </p>
        </Surface>
      </div>

      <Surface padding="sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8580]" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search deliveries"
              placeholder="Search item, order ref, or notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="!h-10 pl-9"
            />
          </div>
          <Select
            aria-label="Filter by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as 'all' | DeliveryPlatform)}
            className="!h-10"
          >
            <option value="all">All platforms</option>
            <option value="Shopee">Shopee</option>
            <option value="TikTok Shop">TikTok Shop</option>
          </Select>
          <Select
            aria-label="Filter by delivery status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DeliveryStatus)}
            className="!h-10"
          >
            <option value="all">All statuses</option>
            {DELIVERY_STATUS_ORDER.map((st) => (
              <option key={st} value={st}>
                {DELIVERY_STATUS_META[st].label}
              </option>
            ))}
          </Select>
        </div>
      </Surface>

      <Surface padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            title={data.deliveries.length === 0 ? 'No deliveries tracked yet' : 'No matching deliveries'}
            description={
              data.deliveries.length === 0
                ? 'Log your Shopee or TikTok Shop orders manually with order dates, expected arrivals, and optional product screenshots.'
                : 'Try adjusting your platform, status, or search filter.'
            }
            actionLabel={data.deliveries.length === 0 ? 'Add delivery' : 'Clear filters'}
            onAction={
              data.deliveries.length === 0
                ? openCreate
                : () => {
                    setPlatformFilter('all');
                    setStatusFilter('all');
                    setQuery('');
                  }
            }
          />
        ) : (
          <ul className="divide-y divide-[#ECE8DE] dark:divide-[#29302C]">
            {filtered.map((d) => {
              const meta = DELIVERY_STATUS_META[d.status];
              return (
                <li
                  key={d.id}
                  className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-6"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`text-xs font-semibold ${
                          d.platform === 'Shopee'
                            ? 'text-[#C2410C] dark:text-[#FB923C]'
                            : 'text-[#161A18] dark:text-[#E5E7EB]'
                        }`}
                      >
                        {d.platform}
                      </span>
                      <span className="text-[#C7C1B4] dark:text-[#3A423E]" aria-hidden="true">·</span>
                      <p className="text-sm font-semibold text-[#161A18] dark:text-[#F2F0EA]">{d.productName}</p>
                      {d.attachment && (
                        <button
                          type="button"
                          onClick={() => onPreviewAttachment(d.attachment!)}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-[#0F6A4B] hover:bg-[#EAF5F0] dark:text-[#3ECF9B] dark:hover:bg-[#183329]"
                        >
                          <ImageIcon className="h-3 w-3" aria-hidden="true" />
                          Photo
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7570] dark:text-[#8B948F] tabular-nums">
                      Ordered {formatDisplayDate(d.orderDate, dateFmt)}
                      {d.orderRef ? ` · Ref ${d.orderRef}` : ''}
                      {d.expectedArrivalDate ? ` · ETA ${formatDisplayDate(d.expectedArrivalDate, dateFmt)}` : ''}
                      {d.actualArrivalDate ? ` · Received ${formatDisplayDate(d.actualArrivalDate, dateFmt)}` : ''}
                      {' · '}
                      <StatusText tone={mapDeliveryTone(meta.tone)}>{meta.label}</StatusText>
                    </p>
                    {d.notes && <p className="text-xs text-[#7B8580] dark:text-[#86908B]">{d.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
                    <p className="mr-1 text-sm font-semibold tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
                      {formatCurrency(d.amountCentavos, currency)}
                    </p>
                    <Select
                      aria-label={`Status for ${d.productName}`}
                      value={d.status}
                      disabled={updatingId === d.id}
                      onChange={(e) => void handleQuickStatus(d, e.target.value as DeliveryStatus)}
                      className="!h-9 !w-auto !py-0 !text-xs"
                    >
                      {DELIVERY_STATUS_ORDER.map((st) => (
                        <option key={st} value={st}>
                          {DELIVERY_STATUS_META[st].label}
                        </option>
                      ))}
                    </Select>
                    {d.status !== 'delivered' && d.status !== 'cancelled' && d.status !== 'returned' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={updatingId === d.id}
                        onClick={() => void handleQuickStatus(d, 'delivered')}
                      >
                        <Check className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
                        Mark received
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(d)}
                      aria-label={`Edit ${d.productName}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(d)}
                      aria-label={`Delete ${d.productName}`}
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit delivery' : 'Add delivery'}
        description="Status updates are entered manually. Record a matching expense separately if you want it deducted from an account."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={() => void handleSubmit()} loading={submitting}>
              {editing ? 'Save changes' : 'Save delivery'}
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <FormError message={error} onRetry={error ? () => void handleSubmit() : undefined} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Platform" htmlFor={`${baseId}-platform`} required>
              <Select
                id={`${baseId}-platform`}
                value={platform}
                onChange={(e) => {
                  setPlatform(e.target.value as DeliveryPlatform);
                  resetKey();
                }}
              >
                <option value="Shopee">Shopee</option>
                <option value="TikTok Shop">TikTok Shop</option>
              </Select>
            </Field>
            <Field label="Status" htmlFor={`${baseId}-status`} required>
              <Select
                id={`${baseId}-status`}
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as DeliveryStatus);
                  resetKey();
                }}
              >
                {DELIVERY_STATUS_ORDER.map((st) => (
                  <option key={st} value={st}>
                    {DELIVERY_STATUS_META[st].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Product name" htmlFor={`${baseId}-name`} required className="sm:col-span-2">
              <Input
                id={`${baseId}-name`}
                maxLength={160}
                placeholder="e.g. USB-C braided cable, Desk lamp"
                value={productName}
                onChange={(e) => {
                  setProductName(e.target.value);
                  resetKey();
                }}
                autoFocus
              />
            </Field>
            <Field label="Order / tracking ref (optional)" htmlFor={`${baseId}-ref`}>
              <Input
                id={`${baseId}-ref`}
                maxLength={80}
                placeholder="e.g. 261216AB9X"
                value={orderRef}
                onChange={(e) => {
                  setOrderRef(e.target.value);
                  resetKey();
                }}
              />
            </Field>
            <Field label={`Order amount (${symbol})`} htmlFor={`${baseId}-amt`} required>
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
            <Field label="Order date" htmlFor={`${baseId}-odate`} required>
              <Input
                id={`${baseId}-odate`}
                type="date"
                value={orderDate}
                onChange={(e) => {
                  setOrderDate(e.target.value);
                  resetKey();
                }}
              />
            </Field>
            <Field label="Expected arrival (optional)" htmlFor={`${baseId}-eta`}>
              <Input
                id={`${baseId}-eta`}
                type="date"
                value={expectedArrivalDate}
                onChange={(e) => {
                  setExpectedArrivalDate(e.target.value);
                  resetKey();
                }}
              />
            </Field>
            {status === 'delivered' && (
              <Field label="Actual arrival date" htmlFor={`${baseId}-actual`} className="sm:col-span-2">
                <Input
                  id={`${baseId}-actual`}
                  type="date"
                  value={actualArrivalDate || today}
                  onChange={(e) => {
                    setActualArrivalDate(e.target.value);
                    resetKey();
                  }}
                />
              </Field>
            )}
          </div>
          <Field label="Notes (optional)" htmlFor={`${baseId}-notes`}>
            <Textarea
              id={`${baseId}-notes`}
              rows={2}
              maxLength={600}
              placeholder="Seller name, courier note, or COD reminder"
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                resetKey();
              }}
            />
          </Field>
          <AttachmentField
            label="Product photo or order screenshot (optional)"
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

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
        loading={deleteLoading}
        title="Delete delivery?"
        message={`Remove "${deleting?.productName ?? ''}" from your delivery tracker?`}
      />
    </div>
  );
}
