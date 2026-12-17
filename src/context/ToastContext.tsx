import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastContextValue {
  pushToast: (tone: ToastTone, message: string, opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number }) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastTone, message: string, opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message, actionLabel: opts?.actionLabel, onAction: opts?.onAction }]);
      const duration = opts?.durationMs ?? (tone === 'error' ? 7000 : 3800);
      if (duration > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, duration);
      }
    },
    [],
  );

  const value = useMemo(() => ({ pushToast, dismissToast }), [pushToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-20 right-4 z-[70] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 lg:top-auto lg:bottom-6 lg:right-20"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className="kk-enter pointer-events-auto flex items-start gap-3 rounded-2xl border border-[#E4E0D5] bg-white px-4 py-3 text-sm text-[#161A18] shadow-lg shadow-black/5 dark:border-[#2E3531] dark:bg-[#1E2220] dark:text-[#F2F0EA]"
          >
            {toast.tone === 'success' && (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
            )}
            {toast.tone === 'error' && (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#F87171]" aria-hidden="true" />
            )}
            {toast.tone === 'info' && (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#335C67] dark:text-[#7FB3C0]" aria-hidden="true" />
            )}
            <div className="min-w-0 flex-1">
              <p className="leading-snug">{toast.message}</p>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                  className="mt-1.5 text-xs font-semibold text-[#0F6A4B] underline underline-offset-2 hover:text-[#0B543B] dark:text-[#3ECF9B]"
                >
                  {toast.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-lg p-1 text-[#6B7570] hover:bg-[#EFECE4] hover:text-[#161A18] dark:text-[#8B948F] dark:hover:bg-[#292F2C] dark:hover:text-[#F2F0EA]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
