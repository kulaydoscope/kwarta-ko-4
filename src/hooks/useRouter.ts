import { useCallback, useEffect, useState } from 'react';
import type { AppRoute } from '../shared/types.ts';

const VALID_ROUTES = new Set<AppRoute>([
  '/',
  '/welcome',
  '/auth',
  '/dashboard',
  '/transactions',
  '/income',
  '/expenses',
  '/transfers',
  '/upcoming',
  '/budgets',
  '/reports',
  '/deliveries',
  '/accounts',
  '/loans',
  '/settings',
]);

export function isProtectedRoute(route: AppRoute): boolean {
  return route !== '/' && route !== '/welcome' && route !== '/auth';
}

function normalizePath(pathname: string): AppRoute {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  return VALID_ROUTES.has(trimmed as AppRoute) ? (trimmed as AppRoute) : '/';
}

export function useRouter() {
  const [route, setRoute] = useState<AppRoute>(() => normalizePath(window.location.pathname));
  const [search, setSearch] = useState<string>(() => window.location.search);

  useEffect(() => {
    const onPop = () => {
      setRoute(normalizePath(window.location.pathname));
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((nextPath: AppRoute, opts?: { query?: string; replace?: boolean; hash?: string }) => {
    const queryStr = opts?.query ? (opts.query.startsWith('?') ? opts.query : `?${opts.query}`) : '';
    const hashStr = opts?.hash ? (opts.hash.startsWith('#') ? opts.hash : `#${opts.hash}`) : '';
    const fullUrl = `${nextPath}${queryStr}${hashStr}`;
    if (opts?.replace) {
      window.history.replaceState(null, '', fullUrl);
    } else if (window.location.pathname + window.location.search + window.location.hash !== fullUrl) {
      window.history.pushState(null, '', fullUrl);
    }
    setRoute(nextPath);
    setSearch(queryStr);
    if (!hashStr) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  return { route, search, navigate };
}
