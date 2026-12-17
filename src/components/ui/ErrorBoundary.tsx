import React from 'react';
import { Button } from './Primitives.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('KwartaKo UI boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F4EE] p-6 text-[#161A18] dark:bg-[#161918] dark:text-[#F2F0EA]">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E0D5] bg-white p-7 text-center dark:border-[#2B312E] dark:bg-[#1D211F]">
            <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#5C6660] dark:text-[#9DA6A1]">
              Your saved records remain safe in the database. Reload KwartaKo to continue.
            </p>
            <div className="mt-6 flex justify-center">
              <Button onClick={() => window.location.reload()}>Reload KwartaKo</Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
