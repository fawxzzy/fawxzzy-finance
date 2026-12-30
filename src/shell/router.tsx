// A tiny path router (History API). Vercel rewrites every path to index.html, so deep links work.
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';

const LOCATION_EVENT = 'finance:navigate';

export interface RouteMatch {
  params: Record<string, string>;
}

/** Match `/bills/:id` style patterns against a path. Null when it does not match. */
export function matchPath(pattern: string, path: string): RouteMatch | null {
  const want = pattern.split('/').filter(Boolean);
  const have = path.split('/').filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i += 1) {
    const w = want[i] ?? '';
    const h = have[i] ?? '';
    if (w.startsWith(':')) params[w.slice(1)] = decodeURIComponent(h);
    else if (w !== h) return null;
  }
  return { params };
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener);
  window.addEventListener(LOCATION_EVENT, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(LOCATION_EVENT, listener);
  };
}

const getPath = (): string => window.location.pathname;

export function usePath(): string {
  return useSyncExternalStore(subscribe, getPath, () => '/');
}

/** Go to `to` (a same-origin path, optionally with a query). Keeps the query string of the test-mode flag. */
export function navigate(to: string): void {
  if (to === window.location.pathname + window.location.search) return;
  window.history.pushState(null, '', to);
  window.dispatchEvent(new Event(LOCATION_EVENT));
}

/** Like navigate, but swaps the current history entry (the install gate uses it so Back never returns to a gated page). */
export function replace(to: string): void {
  window.history.replaceState(null, '', to);
  window.dispatchEvent(new Event(LOCATION_EVENT));
}

/** Carries `?test=1` (and its other test params) along when the app moves between screens. */
export function keepSearch(to: string, search: string = window.location.search): string {
  return to.includes('?') ? to : `${to}${search}`;
}

export function Link({
  to,
  children,
  onClick,
  ...rest
}: { to: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const href = keepSearch(to);
  return (
    <a
      {...rest}
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}
