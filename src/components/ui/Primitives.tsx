import React, { useEffect, useId } from 'react';
import { Loader2, X } from 'lucide-react';
import type { DateRange, DateRangePreset } from '../../shared/types.ts';

// --- Button ---
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#0F6A4B] text-white hover:bg-[#0B543B] active:bg-[#08422E] dark:bg-[#127854] dark:hover:bg-[#0F6647] dark:text-white',
  secondary:
    'bg-white text-[#161A18] border border-[#DDD8CB] hover:bg-[#FAF9F5] active:bg-[#EFECE4] dark:bg-[#222725] dark:text-[#F2F0EA] dark:border-[#343C38] dark:hover:bg-[#292F2C]',
  ghost:
    'bg-transparent text-[#3E4742] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#C2C9C5] dark:hover:bg-[#252B28] dark:hover:text-[#F2F0EA]',
  danger:
    'bg-[#B91C1C] text-white hover:bg-[#991B1B] active:bg-[#7F1D1D] dark:bg-[#B91C1C] dark:hover:bg-[#991B1B]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-11 px-5 text-sm gap-2 rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6A4B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F4EE] dark:focus-visible:ring-[#3ECF9B] dark:focus-visible:ring-offset-[#161918] disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

// --- Surface (Single-elevation container, never nested inside another Surface) ---
interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD_CLASSES = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Surface({ padding = 'md', className = '', children, ...props }: SurfaceProps) {
  return (
    <div
      className={`rounded-2xl border border-[#E4E0D5] bg-white dark:border-[#2B312E] dark:bg-[#1D211F] ${PAD_CLASSES[padding]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

// --- Form Field Primitives ---
const INPUT_BASE =
  'w-full rounded-xl border border-[#DDD8CB] bg-white px-3.5 text-sm text-[#161A18] placeholder:text-[#86908A] transition-colors duration-150 focus:border-[#0F6A4B] focus:outline-none focus:ring-2 focus:ring-[#0F6A4B]/18 disabled:opacity-60 disabled:bg-[#F3F1EB] dark:border-[#323A36] dark:bg-[#171B19] dark:text-[#F2F0EA] dark:placeholder:text-[#6E7772] dark:focus:border-[#3ECF9B] dark:focus:ring-[#3ECF9B]/20 dark:disabled:bg-[#1B1F1D]';

interface FieldProps {
  label: string;
  htmlFor?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, error, hint, required, children, className = '' }: FieldProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label
        htmlFor={htmlFor}
        className="block text-[13px] font-medium text-[#2E3632] dark:text-[#D5DBD7]"
      >
        {label}
        {required && <span className="ml-0.5 text-[#B91C1C] dark:text-[#F87171]">*</span>}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-[#B91C1C] dark:text-[#F87171]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${INPUT_BASE} h-11 ${className}`} {...props} />;
}

export function Select({ className = '', children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`${INPUT_BASE} h-11 pr-8 ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = '', rows = 3, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={rows} className={`${INPUT_BASE} py-2.5 leading-relaxed ${className}`} {...props} />;
}

// --- Modal Dialog ---
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const MODAL_SIZE = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
};

export function Modal({ open, onClose, title, description, size = 'md', footer, children }: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`kk-enter flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-[#E4E0D5] bg-white text-[#161A18] shadow-2xl dark:border-[#2C332F] dark:bg-[#1D211F] dark:text-[#F2F0EA] sm:rounded-2xl ${MODAL_SIZE[size]}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#ECE8DE] px-5 py-4 dark:border-[#29302C] sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold tracking-tight">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-sm text-[#5C6660] dark:text-[#9DA6A1]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="-mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#5C6660] transition-colors hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:bg-[#292F2C] dark:hover:text-[#F2F0EA]"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>

        {footer && (
          <div className="safe-bottom flex flex-wrap items-center justify-end gap-2.5 border-t border-[#ECE8DE] px-5 py-3.5 dark:border-[#29302C] sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// --- Confirm Dialog ---
interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  message: string;
  confirmLabel?: string;
  confirmVariant?: 'danger' | 'primary';
  loading?: boolean;
  extraAction?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Delete',
  confirmVariant = 'danger',
  loading = false,
  extraAction,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          {extraAction}
          <Button variant={confirmVariant} onClick={() => void onConfirm()} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-[#454E49] dark:text-[#C0C7C3]">{message}</p>
    </Modal>
  );
}

// --- Segmented Control (Interactive filter tabs) ---
interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 rounded-xl bg-[#ECE8DF] p-1 dark:bg-[#252B28] ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`whitespace-nowrap shrink-0 rounded-lg font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6A4B] dark:focus-visible:ring-[#3ECF9B] ${
              size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
            } ${
              active
                ? 'bg-white text-[#161A18] shadow-xs dark:bg-[#171B19] dark:text-[#F2F0EA]'
                : 'text-[#525B56] hover:text-[#161A18] dark:text-[#9DA6A1] dark:hover:text-[#F2F0EA]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// --- Zero-Pill Status Text ---
export type StatusTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'text-[#5C6660] dark:text-[#9DA6A1]',
  positive: 'text-[#0F6A4B] dark:text-[#3ECF9B]',
  warning: 'text-[#A15007] dark:text-[#FBBF24]',
  danger: 'text-[#B91C1C] dark:text-[#F87171]',
  info: 'text-[#255A6B] dark:text-[#7EC4D4]',
};

export function StatusText({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: StatusTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}>
      {children}
    </span>
  );
}

// --- Empty State ---
interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryAction?: React.ReactNode;
}

export function EmptyState({ title, description, actionLabel, onAction, secondaryAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-[#161A18] dark:text-[#F2F0EA]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">
        {description}
      </p>
      {(actionLabel || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {actionLabel && onAction && <Button onClick={onAction}>{actionLabel}</Button>}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}

// --- Date Range Bar ---
interface DateRangeBarProps {
  preset: DateRangePreset;
  onPresetChange: (preset: DateRangePreset) => void;
  customStart: string;
  customEnd: string;
  onCustomChange: (start: string, end: string) => void;
  range: DateRange;
}

export function DateRangeBar({
  preset,
  onPresetChange,
  customStart,
  customEnd,
  onCustomChange,
  range,
}: DateRangeBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SegmentedControl<DateRangePreset>
        ariaLabel="Filter period"
        value={preset}
        onChange={onPresetChange}
        options={[
          { value: 'daily', label: 'Daily' },
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
          { value: 'custom', label: 'Custom' },
        ]}
      />
      {preset === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Start date"
            value={customStart}
            onChange={(e) => onCustomChange(e.target.value, customEnd)}
            className="h-9 rounded-lg border border-[#DDD8CB] bg-white px-2.5 text-xs text-[#161A18] focus:border-[#0F6A4B] focus:outline-none dark:border-[#323A36] dark:bg-[#171B19] dark:text-[#F2F0EA]"
          />
          <span className="text-xs text-[#6B7570]" aria-hidden="true">to</span>
          <input
            type="date"
            aria-label="End date"
            value={customEnd}
            onChange={(e) => onCustomChange(customStart, e.target.value)}
            className="h-9 rounded-lg border border-[#DDD8CB] bg-white px-2.5 text-xs text-[#161A18] focus:border-[#0F6A4B] focus:outline-none dark:border-[#323A36] dark:bg-[#171B19] dark:text-[#F2F0EA]"
          />
        </div>
      ) : (
        <span className="text-xs font-medium text-[#5C6660] dark:text-[#9DA6A1]">{range.label}</span>
      )}
    </div>
  );
}

// --- Inline Form Error Alert ---
export function FormError({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-xl border border-[#F2C6C6] bg-[#FDF4F4] px-3.5 py-2.5 text-xs leading-relaxed text-[#991B1B] dark:border-[#5C2626] dark:bg-[#2A1717] dark:text-[#FCA5A5]"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 font-semibold underline underline-offset-2"
        >
          Retry
        </button>
      )}
    </div>
  );
}

// --- Page Header ---
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[#161A18] dark:text-[#F2F0EA] sm:text-[28px]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-[#5C6660] dark:text-[#9DA6A1]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-[#EAE6DC] dark:bg-[#252B28] ${className}`} />;
}
