// A signed-out launch of the INSTALLED app goes straight to the account host's sign-in page
// (account.fawxzzy.com/login?app=finance), instead of opening on an empty device-only dashboard.
//
// Why: iOS gives a home-screen web app its own storage, separate from Safari. The first launch from the home screen is
// therefore always signed out with no device data, so without this the installed app opened on "Nothing here yet" and
// the sign-in screen never appeared (Zac, 2026-12-30: "the app is blank. No account/sign-in screen appears").
//
// Port of Mazer's decision (MAZER-ACCT-040, src/legacy-runtime/legacySignedOutHandoff.ts in the mazer repo): this
// module only decides WHEN a boot may start the sign-in on its own; the hand-off itself is the shared account kit's
// `account.signIn()` (@fawxzzy/app-kit/auth: PKCE pending record in sessionStorage, same-window location.assign), the
// very call the Settings "Sign in" button makes. Two small records keep it from becoming a loop or a trap:
//  - an attempt record (sessionStorage, one per app session): after one automatic redirect, a return without a
//    session (back button, cancelled login, host error) stays in the app instead of redirecting again;
//  - an explicit sign-out flag (localStorage): after Sign out in Settings, launches stay in the app until the person
//    signs in again. A launch must never silently send someone back to sign-in right after they chose to sign out.
// Everything here is pure or storage-injected (no window), so every branch has a unit test.
import type { ReturnNotice } from './returnNotice';

/** sessionStorage: `{ at: <epoch ms> }`, written just before leaving for the account host. */
export const AUTO_SIGN_IN_ATTEMPT_KEY = 'fawxzzy.finance.auth.auto-sign-in-attempt.v1';
/** localStorage: `{ at: <epoch ms> }`, written by Sign out in Settings, cleared once signed in again. */
export const EXPLICIT_SIGN_OUT_KEY = 'fawxzzy.finance.auth.explicit-sign-out.v1';
/** One automatic redirect per 15 minutes per app session (Mazer's window). */
export const AUTO_SIGN_IN_ATTEMPT_WINDOW_MS = 900_000;
/** If the navigation has not taken the page away after this long, the app opens instead of sitting on the splash. */
export const AUTO_SIGN_IN_NAVIGATION_TIMEOUT_MS = 10_000;

export type SignedOutLaunchStayReason =
  | 'signed-in'
  | 'oauth-callback'
  | 'return-notice'
  | 'sign-in-problem'
  | 'not-installed'
  | 'redirect-elsewhere'
  | 'explicit-sign-out'
  | 'attempt-in-flight';

export interface SignedOutLaunchInput {
  /** A stored account session exists. */
  hasSession: boolean;
  /** The launch URL carried a sign-in return (`?code&state` or `?error&state`). */
  oauthCallback: boolean;
  /**
   * The account host sent the person back with `?notice=expired|unavailable` (src/account/returnNotice.ts, Mazer's
   * `return-notice`): the host already stopped this sign-in, so leaving again could loop (no back button when installed).
   */
  returnNotice: boolean;
  /** The boot already has a sign-in problem to show (a failed return); leaving again would hide it or loop. */
  signInProblem: boolean;
  /** Running as the installed app (kit `isStandalone`): the install gate is lifted. A browser tab gets /install. */
  standalone: boolean;
  /** The registered redirect is another origin (a production build served from localhost): leaving would not return here. */
  redirectElsewhere: boolean;
  /** Sign out in Settings was chosen and nobody has signed in since. */
  explicitSignOut: boolean;
  /** An automatic redirect already left inside the attempt window. */
  attemptInFlight: boolean;
}

export type SignedOutLaunchDecision = { action: 'redirect' } | { action: 'stay'; reason: SignedOutLaunchStayReason };

/** First matching reason wins; the order is the contract (pinned by tests): a signed-in launch never redirects. */
export function decideSignedOutLaunch(input: SignedOutLaunchInput): SignedOutLaunchDecision {
  if (input.hasSession) return { action: 'stay', reason: 'signed-in' };
  if (input.oauthCallback) return { action: 'stay', reason: 'oauth-callback' };
  if (input.returnNotice) return { action: 'stay', reason: 'return-notice' };
  if (input.signInProblem) return { action: 'stay', reason: 'sign-in-problem' };
  if (!input.standalone) return { action: 'stay', reason: 'not-installed' };
  if (input.redirectElsewhere) return { action: 'stay', reason: 'redirect-elsewhere' };
  if (input.explicitSignOut) return { action: 'stay', reason: 'explicit-sign-out' };
  if (input.attemptInFlight) return { action: 'stay', reason: 'attempt-in-flight' };
  return { action: 'redirect' };
}

// ---------------------------------------------------------------------------
// Storage records (every access is guarded: blocked storage reads as "nothing")

export type LaunchStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function readRecordTime(storage: Pick<Storage, 'getItem'> | null | undefined, key: string): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (typeof raw !== 'string' || raw.length === 0) return null;
    const parsed = JSON.parse(raw) as { at?: unknown } | null;
    return typeof parsed?.at === 'number' && Number.isFinite(parsed.at) ? parsed.at : null;
  } catch {
    return null;
  }
}

function writeRecord(storage: LaunchStorage | null | undefined, key: string, nowMs: number): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify({ at: nowMs }));
    return readRecordTime(storage, key) === nowMs;
  } catch {
    return false;
  }
}

function clearRecord(storage: Pick<Storage, 'removeItem'> | null | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Blocked storage: nothing to clear.
  }
}

/** True while an automatic redirect left less than the window ago. A record dated in the future counts as in flight (fails toward staying, never toward a loop). */
export function isAttemptInFlight(session: Pick<Storage, 'getItem'> | null | undefined, nowMs: number): boolean {
  const at = readRecordTime(session, AUTO_SIGN_IN_ATTEMPT_KEY);
  return at !== null && !(nowMs - at >= AUTO_SIGN_IN_ATTEMPT_WINDOW_MS);
}

export const recordAttempt = (session: LaunchStorage | null | undefined, nowMs: number): boolean => writeRecord(session, AUTO_SIGN_IN_ATTEMPT_KEY, nowMs);
export const clearAttempt = (session: LaunchStorage | null | undefined): void => clearRecord(session, AUTO_SIGN_IN_ATTEMPT_KEY);
export const isExplicitSignOut = (local: Pick<Storage, 'getItem'> | null | undefined): boolean => readRecordTime(local, EXPLICIT_SIGN_OUT_KEY) !== null;
export const recordExplicitSignOut = (local: LaunchStorage | null | undefined, nowMs: number): boolean => writeRecord(local, EXPLICIT_SIGN_OUT_KEY, nowMs);
export const clearExplicitSignOut = (local: LaunchStorage | null | undefined): void => clearRecord(local, EXPLICIT_SIGN_OUT_KEY);

// ---------------------------------------------------------------------------
// Orchestration (dependencies injected; src/account/boot.ts supplies the real ones)

/** What the boot knows about this launch; built once in src/shell/bootstrap.tsx from the first URL and the kit. */
export interface LaunchContext {
  standalone: boolean;
  /** `location.search` at boot, read BEFORE the account client consumes a sign-in return. */
  search: string;
  /** The account host's `?notice=` on the first URL (read and stripped once at boot), or null. */
  returnNotice: ReturnNotice | null;
  /** `location.origin` at boot. */
  origin: string;
  /** `location.pathname` at boot: where the account host sends the person back to. */
  path: string;
  local: LaunchStorage | null;
  session: LaunchStorage | null;
  now(): number;
}

export interface SignedOutLaunchDeps {
  launch: LaunchContext;
  hasSession: boolean;
  oauthCallback: boolean;
  signInProblem: boolean;
  redirectUri: string;
  /** Starts the shared hand-off: the kit's `account.signIn(returnPath)`. Rejects when nothing left the page. */
  begin(returnPath: string): Promise<void>;
}

export type SignedOutLaunchResult =
  | { status: 'navigating' }
  | { status: 'stay'; reason: SignedOutLaunchStayReason }
  /** The hand-off could not start (storage blocked, crypto missing); nothing left the page. */
  | { status: 'failed'; error: unknown };

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export async function runSignedOutLaunch(deps: SignedOutLaunchDeps): Promise<SignedOutLaunchResult> {
  const { launch } = deps;
  if (deps.hasSession) {
    // Signed in: any earlier sign-out choice or attempt is settled.
    clearExplicitSignOut(launch.local);
    clearAttempt(launch.session);
  }
  const nowMs = launch.now();
  const decision = decideSignedOutLaunch({
    hasSession: deps.hasSession,
    oauthCallback: deps.oauthCallback,
    returnNotice: launch.returnNotice !== null,
    signInProblem: deps.signInProblem,
    standalone: launch.standalone,
    redirectElsewhere: originOf(deps.redirectUri) !== launch.origin,
    explicitSignOut: isExplicitSignOut(launch.local),
    attemptInFlight: isAttemptInFlight(launch.session, nowMs),
  });
  if (decision.action === 'stay') return { status: 'stay', reason: decision.reason };

  // Written BEFORE leaving: once the page is gone nothing else can write it. Without the record the guard could not
  // stop a loop, so blocked storage means no automatic redirect at all.
  if (!recordAttempt(launch.session, nowMs)) return { status: 'stay', reason: 'attempt-in-flight' };
  try {
    await deps.begin(launch.path || '/');
  } catch (error) {
    // Nothing left the page, so nothing is in flight: the next launch tries again.
    clearAttempt(launch.session);
    return { status: 'failed', error };
  }
  return { status: 'navigating' };
}
