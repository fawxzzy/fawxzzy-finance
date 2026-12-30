// Start-up order for main.tsx, as an injectable function so every way it can end has a test:
//  - the boot resolves: render the app, then fade the splash after the first paint;
//  - the boot started the automatic sign-in (installed app, signed out): keep the splash up while the page leaves for
//    the account host, and open the app anyway if the navigation never happens (Mazer's 10 s rule);
//  - the boot rejects, or has not resolved after BOOT_TIMEOUT_MS: render the recovery screen (Try again, Continue
//    without an account). The root is never left empty behind a dismissed splash, which is what a rejected boot did
//    before (the old .catch only removed the splash, so the page went blank).
import type { BootRecoveryReason } from './BootRecovery';
import { AUTO_SIGN_IN_NAVIGATION_TIMEOUT_MS } from '../account/signedOutLaunch';
import { isAuthCallback } from '../install/gatePolicy';

/** Longest the splash may wait for the boot (IndexedDB open, account chunk) before recovery shows. */
export const BOOT_TIMEOUT_MS = 10_000;
/**
 * The same limit for a launch that carries a sign-in return (`?code&state` / `?error&state`). That boot also waits on
 * the network code exchange, which the account kit bounds by itself (TOKEN_TIMEOUT_MS, 10 s, then an exchange_failed
 * notice with Sign in). With the plain 10 s limit a slow but valid exchange could lose the race to the watchdog and
 * show the "slow" recovery screen over a sign-in that was about to finish; this limit is the kit's bound plus the
 * plain boot limit, so the kit's own outcome (signed in, or its notice) normally arrives first. Not always: the kit's
 * timeout covers only the token response headers, and the body read after them is unbounded, so a stalled body can
 * still outlast this limit; then this watchdog shows the recovery screen (the page is never left empty). Pinned
 * against the kit's constant in start.test.ts (not imported here: that would pull the auth client into the main chunk).
 */
export const BOOT_TIMEOUT_SIGN_IN_RETURN_MS = 20_000;

/** The watchdog limit for this launch's first URL. */
export function bootTimeoutFor(search: string): number {
  return isAuthCallback(search) ? BOOT_TIMEOUT_SIGN_IN_RETURN_MS : BOOT_TIMEOUT_MS;
}

export interface StartDeps<B extends { leaving?: boolean }> {
  boot(): Promise<B>;
  /** The device-only boot behind "Continue without an account". */
  localBoot(): B;
  renderApp(boot: B): void;
  renderRecovery(reason: BootRecoveryReason, actions: { retry(): void; continueLocal(): void }): void;
  /** Fades the splash after the first paint (normal path). */
  afterFirstPaint(): void;
  /** Removes the splash now (recovery path: never leave the splash over the recovery screen). */
  dismissSplash(): void;
  reload(): void;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  bootTimeoutMs?: number;
  navigationTimeoutMs?: number;
  /** Reports a boot failure (main.tsx: console.error), so it is never swallowed silently. */
  report?(error: unknown): void;
}

export type StartOutcome = 'app' | 'leaving-then-app' | 'recovery-slow' | 'recovery-failed';

export function startApp<B extends { leaving?: boolean }>(deps: StartDeps<B>): Promise<StartOutcome> {
  return new Promise((resolve) => {
    let settled = false;

    const openApp = (boot: B) => {
      deps.renderApp(boot);
      deps.afterFirstPaint();
    };

    const recover = (reason: BootRecoveryReason) => {
      deps.dismissSplash();
      deps.renderRecovery(reason, {
        retry: () => deps.reload(),
        continueLocal: () => openApp(deps.localBoot()),
      });
      resolve(reason === 'slow' ? 'recovery-slow' : 'recovery-failed');
    };

    const watchdog = deps.setTimeout(() => {
      if (settled) return;
      settled = true;
      recover('slow');
    }, deps.bootTimeoutMs ?? BOOT_TIMEOUT_MS);

    deps.boot().then(
      (boot) => {
        if (settled) return; // recovery already on screen; a late boot does not swap the page under the person
        settled = true;
        deps.clearTimeout(watchdog);
        if (boot.leaving) {
          // Normally the page is gone long before this fires.
          deps.setTimeout(() => {
            openApp(boot);
            resolve('leaving-then-app');
          }, deps.navigationTimeoutMs ?? AUTO_SIGN_IN_NAVIGATION_TIMEOUT_MS);
          return;
        }
        openApp(boot);
        resolve('app');
      },
      (error: unknown) => {
        deps.report?.(error);
        if (settled) return;
        settled = true;
        deps.clearTimeout(watchdog);
        recover('failed');
      },
    );
  });
}
