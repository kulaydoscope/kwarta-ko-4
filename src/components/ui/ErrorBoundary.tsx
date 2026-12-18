import React from 'react';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  isFirestoreQuotaError,
  parseFirestoreErrorInfo,
} from '../../lib/firebase.ts';
import {
  getActiveWorkspaceId,
  getLocalWorkspaces,
  setActiveWorkspaceId,
} from '../../shared/workspace.ts';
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
          'Cloud Firestore rejected this request. Try reloading KwartaKo or switching workspaces.',
        isQuota: false,
      };
    }

    return {
      hasError: true,
      title: 'Something went wrong',
      description: 'Your saved records remain intact. Reload KwartaKo to continue.',
      isQuota: false,
    };
  }

  componentDidCatch(error: Error) {
    console.error('KwartaKo UI boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;
      const hasWorkspace = Boolean(getActiveWorkspaceId()) || getLocalWorkspaces().length > 0;

      return (
        <div className="flex min-h-screen items-center justify-center bg-kk-bg p-6 text-kk-ink">
          <div className="w-full max-w-md rounded-[24px] border border-kk-border bg-kk-surface p-7 text-center kk-shadow-md">
            <h1 className="font-display text-xl font-medium tracking-tight">{this.state.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-kk-muted">
              {this.state.description}
            </p>
            {this.state.isQuota && (
              <p className="mt-3 text-xs leading-relaxed text-kk-muted">
                Project owners can review limits or upgrade in the{' '}
                <a
                  href={upgradeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-kk-accent-ink underline"
                >
                  Firebase Console
                </a>
                .
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-2.5">
              <Button onClick={() => window.location.reload()}>Reload KwartaKo</Button>
              {hasWorkspace && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    // Detach active workspace only; never delete the local workspace registry or cloud data.
                    setActiveWorkspaceId(null);
                    window.location.href = '/welcome';
                  }}
                >
                  Switch workspace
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
