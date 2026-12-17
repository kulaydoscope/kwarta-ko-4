import React, { useEffect, useId, useState } from 'react';
import { ArrowLeft, ArrowRight, Cloud, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import type { AppRoute } from '../shared/types.ts';
import { MAX_WORKSPACE_NAME_LEN, validateWorkspaceName } from '../shared/workspace.ts';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button, Field, FormError, Input, Surface } from '../components/ui/Primitives.tsx';

const HERO_LIGHT = '/src/assets/images/hero_contour_light_1797485732179.jpg';
const HERO_DARK = '/src/assets/images/hero_contour_dark_1797485734537.jpg';

export function AuthPage({
  onNavigate,
}: {
  onNavigate: (route: AppRoute, opts?: { replace?: boolean }) => void;
}) {
  const { user, openByName } = useAuthData();
  const inputId = useId();
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      onNavigate('/dashboard', { replace: true });
    }
  }, [onNavigate, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const checked = validateWorkspaceName(name);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    setSubmitting(true);
    try {
      await openByName(checked.workspaceName);
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open your ledger. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F6F4EE] px-4 py-10 text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
      <div className="pointer-events-none fixed inset-0" aria-hidden="true">
        <img src={HERO_LIGHT} alt="" className="h-full w-full object-cover opacity-55 dark:hidden" />
        <img src={HERO_DARK} alt="" className="hidden h-full w-full object-cover opacity-65 dark:block" />
      </div>

      <div className="relative w-full max-w-[420px]">
        <div className="mb-6 flex items-center justify-between">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4A534E] hover:text-[#161A18] dark:text-[#AEB6B1] dark:hover:text-[#F2F0EA]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </a>
          <div className="inline-flex items-center gap-2 text-base font-semibold tracking-tight">
            <BrandMark size="sm" />
            KwartaKo
          </div>
        </div>

        <Surface padding="lg" className="shadow-xl shadow-black/[0.04] dark:shadow-black/30">
          <h1 className="text-2xl font-semibold tracking-tight">Open your KwartaKo ledger</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">
            Enter your name to start a new ledger or open your existing one from another device. No password required.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-6 space-y-4">
            <FormError message={error} />

            <Field label="Your name" htmlFor={inputId} required>
              <Input
                id={inputId}
                type="text"
                autoComplete="name"
                autoFocus
                maxLength={MAX_WORKSPACE_NAME_LEN}
                placeholder="e.g. Nicole De Veyra"
                value={name}
                disabled={submitting}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
              />
            </Field>

            <Button type="submit" fullWidth size="lg" loading={submitting}>
              Continue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          <ul className="mt-6 space-y-3 border-t border-[#ECE8DE] pt-5 text-xs text-[#4F5954] dark:border-[#29302C] dark:text-[#A5AEA9]">
            <li className="flex items-start gap-2.5">
              <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              <span>Saved in Firebase Cloud Firestore — your records stay safe even if you clear browser cache.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              <span>Enter the same name on any other phone, tablet, or computer to sync in real time. Upper/lowercase and extra spaces don&apos;t matter.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              <span>Pick a unique name or nickname. Anyone who opens this link and enters the exact same name can view and edit this ledger.</span>
            </li>
          </ul>
        </Surface>
      </div>
    </div>
  );
}
