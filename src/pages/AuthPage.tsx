import { useEffect, useState } from 'react';
import { ArrowLeft, Cloud, Lock, RefreshCw } from 'lucide-react';
import { useAuthData } from '../context/AuthDataContext.tsx';
import type { AppRoute } from '../shared/types.ts';
import { BrandMark } from '../components/ui/BrandMark.tsx';
import { Button, FormError, Surface } from '../components/ui/Primitives.tsx';

const HERO_LIGHT = '/src/assets/images/hero_contour_light_1797485732179.jpg';
const HERO_DARK = '/src/assets/images/hero_contour_dark_1797485734537.jpg';

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 shrink-0" aria-hidden="true">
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
  const { user, loginWithGoogle } = useAuthData();
  const isRegister = new URLSearchParams(search).get('mode') === 'register';
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      onNavigate('/dashboard', { replace: true });
    }
  }, [onNavigate, user]);

  const handleGoogle = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in could not be completed.';
      if (msg.includes('auth/popup-closed-by-user')) {
        setError('Sign-in popup was closed before finishing.');
      } else if (msg.includes('auth/cancelled-popup-request')) {
        setError(null);
      } else if (msg.includes('auth/popup-blocked')) {
        setError('Your browser blocked the sign-in popup. Allow popups for this site and try again.');
      } else if (msg.includes('auth/unauthorized-domain')) {
        setError(
          'This domain is not yet authorized for Firebase Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
        );
      } else if (msg.includes('auth/network-request-failed')) {
        setError('Network error while contacting Google Sign-In. Check your connection and try again.');
      } else {
        setError(msg);
      }
    } finally {
      setGoogleLoading(false);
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
            {isRegister ? 'Create your workspace' : 'Sign in to KwartaKo'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">
            {isRegister
              ? 'Continue with Google to set up your private ledger and default categories automatically.'
              : 'Continue with Google to access your synced accounts, ledger, budgets, and deliveries.'}
          </p>

          <div className="mt-6 space-y-4">
            <FormError message={error} />

            <Button
              variant="secondary"
              fullWidth
              size="lg"
              loading={googleLoading}
              onClick={() => void handleGoogle()}
              className="border-[#D5CFC2] bg-white text-[#161A18] shadow-sm hover:bg-[#FAF9F5] dark:border-[#363E39] dark:bg-[#232825] dark:text-[#F2F0EA] dark:hover:bg-[#2A302C]"
            >
              <GoogleGlyph />
              Continue with Google
            </Button>

            <p className="text-center text-xs leading-relaxed text-[#6B7570] dark:text-[#8B948F]">
              Google handles account creation, sign-in, and password recovery. First-time sign-in creates your private KwartaKo workspace automatically.
            </p>
          </div>

          <ul className="mt-6 space-y-3 border-t border-[#ECE8DE] pt-5 text-xs text-[#4F5954] dark:border-[#29302C] dark:text-[#A5AEA9]">
            <li className="flex items-start gap-2.5">
              <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              <span>Stored in Firebase Cloud Firestore — never relying on browser-only storage.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              <span>Real-time cross-device sync whenever you sign into the same Google account.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
              <span>Strictly scoped per authenticated account with default-deny Firestore security rules.</span>
            </li>
          </ul>
        </Surface>
      </div>
    </div>
  );
}
