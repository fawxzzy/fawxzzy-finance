// The install gate decision, as a pure function so every branch has a test. Same policy as Fitness's
// ProtectedAppInstallGate: only a standalone (installed) app opens the app; every other load goes to
// /install?returnTo=<where it was going>. Differences are written in the PR gate-policy table.
import { INSTALL_ROUTE, getInstallRouteHrefForReturnTo } from './config';

export type GateDecision = { kind: 'app' } | { kind: 'install' } | { kind: 'redirect'; to: string };

export interface GateInput {
  path: string;
  search: string;
  /** From the kit controller: the page runs as an installed app. */
  standalone: boolean;
  /** Decided once at boot (see main.tsx / bypass.ts); never re-evaluated per render, so in-app links cannot lift or set it. */
  exempt: boolean;
}

/**
 * A sign-in return (`?code=..&state=..`, or `?error=..&state=..` when the account host refused). The app boot exchanges
 * it before the first render and scrubs the URL, so the gate normally never sees one; if one is still present the gate
 * stays out of the way rather than move the user off the URL that carries it.
 */
export function isAuthCallback(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has('state') && (params.has('code') || params.has('error'));
}

export function decideGate({ path, search, standalone, exempt }: GateInput): GateDecision {
  if (path === INSTALL_ROUTE) return { kind: 'install' };
  if (exempt || standalone) return { kind: 'app' };
  if (isAuthCallback(search)) return { kind: 'app' };
  return { kind: 'redirect', to: getInstallRouteHrefForReturnTo(`${path}${search}`) };
}
