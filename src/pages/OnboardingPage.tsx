import React, { useId, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, KeyRound } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { AVATAR_STYLES, type AppRoute, type AvatarStyle } from '../shared/types.ts';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import {
  Button,
  Field,
  FormError,
  Input,
  Modal,
  SegmentedControl,
  Surface,
  ThemePickerCompact,
} from '../components/ui/Primitives.tsx';
import { UserAvatar } from '../components/ui/UserAvatar.tsx';

interface OnboardingPageProps {
  onNavigate: (route: AppRoute, opts?: { query?: string; replace?: boolean }) => void;
}

export function OnboardingPage({ onNavigate }: OnboardingPageProps) {
  const {
    localWorkspaces,
    resolvedTheme,
    setThemePreference,
    createNewWorkspace,
    selectLocalWorkspace,
    restoreWorkspaceByKey,
  } = useAuthData();
  const { pushToast } = useToast();
  const baseId = useId();

  const [name, setName] = useState('');
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>('obsidian');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  // Restore modal (recovery key or legacy sync name)
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'key' | 'legacy-name'>('key');
  const [restoreInput, setRestoreInput] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await createNewWorkspace(name, avatarStyle);
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenExisting = async (workspaceId: string) => {
    if (openingId) return;
    setOpeningId(workspaceId);
    try {
      await selectLocalWorkspace(workspaceId);
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not open that workspace.');
    } finally {
      setOpeningId(null);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (restoring) return;
    setRestoreError(null);
    setRestoring(true);
    try {
      await restoreWorkspaceByKey(restoreInput, restoreMode);
      setRestoreOpen(false);
      pushToast('success', 'Workspace restored on this device.');
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Unable to restore that workspace.');
    } finally {
      setRestoring(false);
    }
  };

  const formatShortDate = (iso: string) => {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime()) || dt.getTime() === 0) return 'Saved locally';
    return `Opened ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  };

  return (
    <div className="kk-hero-field relative flex min-h-screen flex-col text-kk-ink">
      <div className="kk-hero-grain pointer-events-none absolute inset-0" aria-hidden="true" />

      <header className="relative mx-auto flex h-14 w-full max-w-[960px] items-center justify-between gap-3 px-5 sm:px-8">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-kk-muted transition-colors hover:text-kk-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Home
        </button>

        <div className="inline-flex items-center gap-2 font-display text-sm font-medium tracking-tight text-kk-ink">
          <BrandMark size="sm" className="h-6 w-6" />
          KwartaKo
        </div>

        <ThemePickerCompact
          resolvedTheme={resolvedTheme}
          onChange={(next) => void setThemePreference(next)}
          className="hidden sm:inline-flex"
        />
      </header>

      <main className="relative mx-auto flex w-full max-w-[460px] flex-1 flex-col justify-center px-5 py-10">
        <div className="text-center">
          <p className="font-mono text-xs text-kk-muted">Welcome to KwartaKo.</p>
          <h1 className="mt-2 font-display text-[30px] font-medium leading-[1.1] tracking-[-0.03em] text-kk-ink sm:text-[36px]">
            Your money, your way.
          </h1>
          <p className="mt-2 text-sm text-kk-muted">
            Let&apos;s make managing your finances simpler.
          </p>
        </div>

        <Surface padding="lg" className="mt-8">
          <form onSubmit={(e) => void handleContinue(e)} className="space-y-6" noValidate>
            <div className="flex flex-col items-center text-center">
              <UserAvatar name={name || 'K'} styleId={avatarStyle} size="xl" />
              <h2 className="mt-4 font-display text-lg font-medium tracking-tight text-kk-ink">
                What should we call you?
              </h2>
            </div>

            <FormError message={error} />

            <Field label="Your name" htmlFor={`${baseId}-name`} required>
              <Input
                id={`${baseId}-name`}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Nicole"
                autoComplete="given-name"
                autoFocus
                maxLength={80}
              />
            </Field>

            <div>
              <p className="mb-2 text-[13px] font-medium text-kk-ink-2">Avatar style</p>
              <div className="flex flex-wrap items-center justify-between gap-2" role="group" aria-label="Avatar style">
                {AVATAR_STYLES.map((swatch) => {
                  const selected = swatch.id === avatarStyle;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      aria-label={`Avatar style: ${swatch.label}`}
                      aria-pressed={selected}
                      onClick={() => setAvatarStyle(swatch.id)}
                      className={`h-8 w-8 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kk-accent focus-visible:ring-offset-2 focus-visible:ring-offset-kk-surface ${
                        selected ? 'scale-110 ring-2 ring-kk-accent ring-offset-2 ring-offset-kk-surface' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.bg }}
                    />
                  );
                })}
              </div>
            </div>

            <Button type="submit" size="lg" fullWidth loading={submitting}>
              Continue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>

            <p className="text-center text-xs leading-relaxed text-kk-muted">
              Creates a private workspace saved on this device and synced to the cloud. No password or email needed.
            </p>
          </form>
        </Surface>

        {localWorkspaces.length > 0 && (
          <section className="mt-6" aria-label="Saved workspaces on this device">
            <p className="mb-2 px-1 text-xs font-medium text-kk-muted">
              Your workspaces on this device
            </p>
            <Surface padding="none" className="divide-y divide-kk-divider overflow-hidden">
              {localWorkspaces.map((entry) => (
                <button
                  key={entry.workspaceId}
                  type="button"
                  disabled={Boolean(openingId)}
                  onClick={() => void handleOpenExisting(entry.workspaceId)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-kk-surface-hover disabled:opacity-60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar name={entry.displayName} styleId={entry.avatarStyle} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-kk-ink">{entry.displayName}</p>
                      <p className="truncate text-xs text-kk-muted">
                        {formatShortDate(entry.lastOpenedAt)}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-kk-muted-2" aria-hidden="true" />
                </button>
              ))}
            </Surface>
            <p className="mt-2 px-1 text-center text-[11px] text-kk-muted">
              Switching workspaces never deletes your saved records.
            </p>
          </section>
        )}

        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => {
              setRestoreError(null);
              setRestoreInput('');
              setRestoreMode('key');
              setRestoreOpen(true);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-kk-accent-ink transition-opacity hover:opacity-80"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Restore on this device
          </button>
        </div>

        <div className="mt-5 flex justify-center sm:hidden">
          <ThemePickerCompact
            resolvedTheme={resolvedTheme}
            onChange={(next) => void setThemePreference(next)}
          />
        </div>
      </main>

      <Modal
        open={restoreOpen}
        onClose={() => !restoring && setRestoreOpen(false)}
        title="Restore a workspace"
        description="Open an existing KwartaKo workspace from another device without replacing the ones already saved here."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRestoreOpen(false)} disabled={restoring}>
              Cancel
            </Button>
            <Button onClick={(e) => void handleRestore(e)} loading={restoring}>
              Restore workspace
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleRestore(e)} className="space-y-4">
          <SegmentedControl<'key' | 'legacy-name'>
            ariaLabel="Restore method"
            value={restoreMode}
            onChange={(next) => {
              setRestoreMode(next);
              setRestoreInput('');
              setRestoreError(null);
            }}
            className="w-full [&>button]:flex-1"
            options={[
              { value: 'key', label: 'Recovery key' },
              { value: 'legacy-name', label: 'Earlier sync name' },
            ]}
          />

          <FormError message={restoreError} />

          {restoreMode === 'key' ? (
            <Field
              label="Recovery key"
              htmlFor={`${baseId}-recovery-key`}
              required
              hint="Find this under Settings → Workspaces & storage on your original device."
            >
              <Input
                id={`${baseId}-recovery-key`}
                value={restoreInput}
                onChange={(e) => setRestoreInput(e.target.value)}
                placeholder="KK-XXXX-XXXX-..."
                className="font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          ) : (
            <Field
              label="Earlier sync name"
              htmlFor={`${baseId}-legacy-name`}
              required
              hint="Only for workspaces created before unique recovery keys were introduced."
            >
              <Input
                id={`${baseId}-legacy-name`}
                value={restoreInput}
                onChange={(e) => setRestoreInput(e.target.value)}
                placeholder="Enter your earlier sync name"
                autoComplete="off"
              />
            </Field>
          )}
        </form>
      </Modal>
    </div>
  );
}
