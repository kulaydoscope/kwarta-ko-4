import React, { useEffect, useId } from 'react';
import { Loader2, X } from 'lucide-react';
import type { DateRange, DateRangePreset, ResolvedTheme, ThemePreference } from '../../shared/types.ts';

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
    'bg-kk-btn-bg text-kk-btn-ink hover:bg-kk-btn-hover active:scale-[0.985] kk-shadow-sm',
  secondary:
    'bg-kk-surface text-kk-ink border border-kk-border hover:bg-kk-surface-hover active:bg-kk-surface-2 active:scale-[0.99]',
  ghost:
    'bg-transparent text-kk-ink-2 hover:bg-kk-surface-2 hover:text-kk-ink',
  danger:
    'bg-kk-danger text-white hover:opacity-92 active:scale-[0.985]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs gap-1.5 rounded-[10px]',
  md: 'h-10 px-4 text-sm gap-2 rounded-[12px]',
  lg: 'h-11 px-5 text-sm gap-2 rounded-[12px]',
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
      className={`inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kk-accent focus-visible:ring-offset-2 focus-visible:ring-offset-kk-bg disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

// --- Surface (Single-elevation iOS container, never nested inside another Surface) ---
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
      className={`rounded-[20px] border border-kk-border bg-kk-surface kk-shadow-sm ${PAD_CLASSES[padding]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

// --- Form Field Primitives ---
const INPUT_BASE =
  'w-full rounded-[12px] border border-kk-border bg-kk-surface px-3.5 text-sm text-kk-ink placeholder:text-kk-muted-2 transition-colors duration-150 focus:border-kk-accent focus:outline-none focus:ring-3 focus:ring-kk-accent/18 disabled:opacity-60 disabled:bg-kk-surface-2';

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
        className="block text-[13px] font-medium text-kk-ink-2"
      >
        {label}
        {required && <span className="ml-0.5 text-kk-danger">*</span>}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-kk-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-kk-muted">{hint}</p>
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

// --- Modal Dialog (iOS bottom sheet on mobile, centered sheet on desktop) ---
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
      className="animate-kk-fade fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`animate-kk-sheet sm:animate-kk-enter flex max-h-[92dvh] w-full flex-col rounded-t-[28px] border border-kk-border bg-kk-surface text-kk-ink kk-shadow-lg sm:rounded-[24px] ${MODAL_SIZE[size]}`}
      >
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-kk-border-strong" />
        </div>

        <div className="flex items-start justify-between gap-4 border-b border-kk-divider px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg font-medium tracking-[-0.015em] text-kk-ink">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-sm text-kk-muted">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="-mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-kk-surface-2 text-kk-muted transition-colors hover:bg-kk-surface-hover hover:text-kk-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>

        {footer && (
          <div className="safe-bottom flex flex-wrap items-center justify-end gap-2.5 border-t border-kk-divider px-5 py-3.5 sm:px-6">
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
      <p className="text-sm leading-relaxed text-kk-ink-2">{message}</p>
    </Modal>
  );
}

// --- Segmented Control (iOS interactive filter tabs) ---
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
      className={`inline-flex items-center gap-0.5 rounded-[12px] bg-kk-control p-1 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`whitespace-nowrap shrink-0 rounded-[8px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kk-accent ${
              size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
            } ${
              active
                ? 'bg-kk-control-active text-kk-ink kk-shadow-sm'
                : 'text-kk-muted hover:text-kk-ink'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// --- Compact 3-Theme Switcher (Light · Dark · Blue) ---
export function ThemePickerCompact({
  resolvedTheme,
  onChange,
  className = '',
}: {
  resolvedTheme: ResolvedTheme;
  onChange: (next: ThemePreference) => void;
  className?: string;
}) {
  return (
    <SegmentedControl<ResolvedTheme>
      ariaLabel="Color theme"
      size="sm"
      value={resolvedTheme}
      onChange={(next) => onChange(next)}
      className={className}
      options={[
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
        { value: 'blue-dark', label: 'Blue' },
      ]}
    />
  );
}

// --- Zero-Pill Status Text ---
export type StatusTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'text-kk-muted',
  positive: 'text-kk-positive',
  warning: 'text-kk-warning',
  danger: 'text-kk-danger',
  info: 'text-kk-info',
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
      <h3 className="font-display text-base font-medium text-kk-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-kk-muted">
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
            className="h-9 rounded-[10px] border border-kk-border bg-kk-surface px-2.5 text-xs text-kk-ink focus:border-kk-accent focus:outline-none"
          />
          <span className="text-xs text-kk-muted" aria-hidden="true">to</span>
          <input
            type="date"
            aria-label="End date"
            value={customEnd}
            onChange={(e) => onCustomChange(customStart, e.target.value)}
            className="h-9 rounded-[10px] border border-kk-border bg-kk-surface px-2.5 text-xs text-kk-ink focus:border-kk-accent focus:outline-none"
          />
        </div>
      ) : (
        <span className="text-xs font-medium text-kk-muted">{range.label}</span>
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
      className="flex items-start justify-between gap-3 rounded-[12px] border border-kk-danger/25 bg-kk-danger-soft px-3.5 py-2.5 text-xs leading-relaxed text-kk-danger"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 font-medium underline underline-offset-2"
        >
          Retry
        </button>
      )}
    </div>
  );
}

// --- Page Header (Apple Large Title restraint) ---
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
        <h1 className="font-display text-[26px] font-medium leading-[1.12] tracking-[-0.028em] text-kk-ink sm:text-[31px]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-kk-muted">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-[16px] bg-kk-surface-2 ${className}`} />;
}
