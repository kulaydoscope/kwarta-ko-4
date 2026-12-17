import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import { requestFirebasePasswordReset } from '../lib/firebase.ts';
import type { AppRoute } from '../shared/types.ts';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button, Field, FormError, Input, SegmentedControl, Surface } from '../components/ui/Primitives.tsx';

type AuthMode = 'login' | 'register' | 'reset';

const HERO_LIGHT = '/src/assets/images/hero_contour_light_1797485732179.jpg';
const HERO_DARK = '/src/assets/images/hero_contour_dark_1797485734537.jpg';

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function AuthPage({
  search,
  onNavigate,
}: {
  search: string;
  onNavigate: (route: AppRoute, opts?: { replace?: boolean }) => void;
}) {
  const { user, loginWithGoogle, loginWithEmail, registerWithEmail } = useAuthData();

  const initialMode: AuthMode = new URLSearchParams(search).get('mode') === 'register' ? 'register' : 'login';
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  useEffect(() => {
    const param = new URLSearchParams(search).get('mode');
    if (param === 'register') setMode('register');
    else if (param === 'login') setMode('login');
  }, [search]);

  useEffect(() => {
    if (user) {
      onNavigate('/dashboard', { replace: true });
    }
  }, [onNavigate, user]);

  const handleGoogle = async () => {
    setError(null);
    setResetNotice(null);
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in could not be completed.';
      if (msg.includes('auth/popup-closed-by-user')) {
        setError('Sign-in popup was closed before finishing.');
      } else if (msg.includes('auth/popup-blocked')) {
        setError('Your browser blocked the sign-in popup. Allow popups for this site and try again.');
      } else {
        setError(msg);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await requestFirebasePasswordReset(trimmedEmail);
        setResetNotice(
          'If this email is registered with Firebase Email/Password authentication, a reset message has been requested.',
        );
      } catch {
        setResetNotice(
          'Automated reset emails are not active for local email/password accounts because no outbound email server is configured. For Google accounts, recover your password through Google. To enable Firebase password reset emails, turn on Email/Password sign-in in the Firebase Console.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'register') {
      if (!displayName.trim()) {
        setError('Enter your name.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await registerWithEmail({ displayName: displayName.trim(), email: trimmedEmail, password });
      } else {
        await loginWithEmail({ email: trimmedEmail, password });
      }
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please retry.');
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
          <h1 className="text-2xl font-semibold tracking-tight">
            {mode === 'login' ? 'Sign in to KwartaKo' : mode === 'register' ? 'Create your account' : 'Password recovery'}
          </h1>
          <p className="mt-1.5 text-sm text-[#5C6660] dark:text-[#9DA6A1]">
            {mode === 'login'
              ? 'Access your synced accounts, ledger, and deliveries.'
              : mode === 'register'
                ? 'Your records are stored privately in PostgreSQL and synced across devices.'
                : 'Request a Firebase reset email or use Google account recovery.'}
          </p>

          {mode !== 'reset' && (
            <>
              <div className="mt-5">
                <SegmentedControl<'login' | 'register'>
                  ariaLabel="Authentication mode"
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setError(null);
                    setResetNotice(null);
                  }}
                  options={[
                    { value: 'login', label: 'Sign in' },
                    { value: 'register', label: 'Create account' },
                  ]}
                  size="md"
                  className="grid w-full grid-cols-2"
                />
              </div>

              <div className="mt-5">
                <Button
                  variant="secondary"
                  fullWidth
                  size="lg"
                  loading={googleLoading}
                  disabled={submitting}
                  onClick={() => void handleGoogle()}
                >
                  <GoogleGlyph />
                  Continue with Google
                </Button>
              </div>

              <div className="my-5 flex items-center gap-3 text-xs text-[#6B7570] dark:text-[#8B948F]">
                <span className="h-px flex-1 bg-[#E6E2D8] dark:bg-[#2B312E]" aria-hidden="true" />
                <span>or with email</span>
                <span className="h-px flex-1 bg-[#E6E2D8] dark:bg-[#2B312E]" aria-hidden="true" />
              </div>
            </>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4" noValidate>
            <FormError message={error} />
            {resetNotice && (
              <div
                role="status"
                className="rounded-xl border border-[#CBE2D8] bg-[#F1F8F5] px-3.5 py-3 text-xs leading-relaxed text-[#0B543B] dark:border-[#214738] dark:bg-[#172B23] dark:text-[#9EE6CB]"
              >
                {resetNotice}
              </div>
            )}

            {mode === 'register' && (
              <Field label="Full name" htmlFor="auth-name" required>
                <Input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Your name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={submitting}
                />
              </Field>
            )}

            <Field label="Email address" htmlFor="auth-email" required>
              <Input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
              />
            </Field>

            {mode !== 'reset' && (
              <Field
                label="Password"
                htmlFor="auth-password"
                required
                hint={mode === 'register' ? 'Minimum 8 characters.' : undefined}
              >
                <div className="relative">
                  <Input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#6B7570] hover:bg-[#EFECE4] dark:text-[#8B948F] dark:hover:bg-[#252B28]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </Field>
            )}

            {mode === 'register' && (
              <Field label="Confirm password" htmlFor="auth-confirm" required>
                <Input
                  id="auth-confirm"
                  name="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={submitting}
                />
              </Field>
            )}

            <Button type="submit" fullWidth size="lg" loading={submitting} disabled={googleLoading}>
              {mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Check recovery'}
            </Button>

            <div className="flex items-center justify-between pt-1 text-xs">
              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset');
                    setError(null);
                    setResetNotice(null);
                  }}
                  className="font-medium text-[#0F6A4B] hover:underline dark:text-[#3ECF9B]"
                >
                  Forgot password?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setResetNotice(null);
                  }}
                  className="font-medium text-[#0F6A4B] hover:underline dark:text-[#3ECF9B]"
                >
                  Back to sign in
                </button>
              )}
              <span className="text-[#6B7570] dark:text-[#8B948F]">Private per account</span>
            </div>
          </form>
        </Surface>
      </div>
    </div>
  );
}
