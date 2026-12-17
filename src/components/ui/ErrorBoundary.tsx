import React from 'react';
import {
  FIREBASE_PROJECT_ID,
  firebaseAuth,
  FIRESTORE_DATABASE_ID,
  isFirestoreQuotaError,
  parseFirestoreErrorInfo,
  signOutFirebase,
} from '../../lib/firebase.ts';
import { Button } from './Primitives.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  title: string;
  description: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, title: '', description: '', isQuota: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected rendering error occurred.';
    const info = parseFirestoreErrorInfo(raw);
    const inner = info ? info.error : raw;

    if (isFirestoreQuotaError(inner)) {
      return {
        hasError: true,
        title: 'Daily database limit reached',
        description:
          'This Firebase project has hit its free-tier daily Firestore quota. Your saved records remain intact, and the quota resets at midnight Pacific time.',
        isQuota: true,
      };
    }

    if (info && (inner.toLowerCase().includes('permission') || inner.toLowerCase().includes('insufficient'))) {
      return {
        hasError: true,
        title: 'Access blocked by security rules',
        description:
          'Cloud Firestore rejected this request. Make sure you are signed into a verified Google account and try reloading KwartaKo.',
        isQuota: false,
      };
    }

    return {
      hasError: true,
      title: 'Something went wrong',
      description: 'Your saved records remain safe in Cloud Firestore. Reload KwartaKo to continue.',
      isQuota: false,
    };
  }

  componentDidCatch(error: Error) {
    console.error('KwartaKo UI boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;
      const isSignedIn = Boolean(firebaseAuth.currentUser);

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F4EE] p-6 text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E0D5] bg-white p-7 text-center dark:border-[#2B312E] dark:bg-[#1D211F]">
            <h1 className="text-xl font-semibold tracking-tight">{this.state.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5C6660] dark:text-[#9DA6A1]">
              {this.state.description}
            </p>
            {this.state.isQuota && (
              <p className="mt-3 text-xs leading-relaxed text-[#6B7570] dark:text-[#8B948F]">
                Project owners can review Spark/Enterprise limits or upgrade in the{' '}
                <a
                  href={upgradeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-[#0F6A4B] underline dark:text-[#3ECF9B]"
                >
                  Firebase Console
                </a>
                .
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-2.5">
              <Button onClick={() => window.location.reload()}>Reload KwartaKo</Button>
              {isSignedIn && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    void signOutFirebase().finally(() => {
                      window.location.href = '/auth';
                    });
                  }}
                >
                  Sign out
                </Button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
