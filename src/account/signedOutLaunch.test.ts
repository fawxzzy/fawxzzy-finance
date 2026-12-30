// The signed-out installed-launch decision (port of Mazer MAZER-ACCT-040). The order of reasons is the contract.
import { describe, expect, it, vi } from 'vitest';
import {
  AUTO_SIGN_IN_ATTEMPT_KEY,
  AUTO_SIGN_IN_ATTEMPT_WINDOW_MS,
  EXPLICIT_SIGN_OUT_KEY,
  decideSignedOutLaunch,
  isAttemptInFlight,
  isExplicitSignOut,
  recordExplicitSignOut,
  runSignedOutLaunch,
  type LaunchContext,
  type LaunchStorage,
  type SignedOutLaunchInput,
} from './signedOutLaunch';

const REDIRECT = 'https://finance.fawxzzy.com/';
const NOW = 1_800_000_000_000;

const base: SignedOutLaunchInput = {
  hasSession: false,
  oauthCallback: false,
  returnNotice: false,
  signInProblem: false,
  standalone: true,
  redirectElsewhere: false,
  explicitSignOut: false,
  attemptInFlight: false,
};

function memoryStorage(): LaunchStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const blockedStorage: LaunchStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

function launch(overrides: Partial<LaunchContext> = {}): LaunchContext {
  return { standalone: true, search: '', returnNotice: null, origin: 'https://finance.fawxzzy.com', path: '/', local: memoryStorage(), session: memoryStorage(), now: () => NOW, ...overrides };
}

describe('decideSignedOutLaunch', () => {
  it('redirects only when installed, signed out, no callback, no problem, same origin, no sign-out choice, no attempt in flight', () => {
    expect(decideSignedOutLaunch(base)).toEqual({ action: 'redirect' });
  });

  it.each([
    ['hasSession', 'signed-in'],
    ['oauthCallback', 'oauth-callback'],
    ['returnNotice', 'return-notice'],
    ['signInProblem', 'sign-in-problem'],
    ['redirectElsewhere', 'redirect-elsewhere'],
    ['explicitSignOut', 'explicit-sign-out'],
    ['attemptInFlight', 'attempt-in-flight'],
  ] as const)('%s keeps the app (%s)', (key, reason) => {
    expect(decideSignedOutLaunch({ ...base, [key]: true })).toEqual({ action: 'stay', reason });
  });

  it('a browser tab (not installed) never redirects: the install gate owns it', () => {
    expect(decideSignedOutLaunch({ ...base, standalone: false })).toEqual({ action: 'stay', reason: 'not-installed' });
  });

  it('first matching reason wins: a signed-in launch never redirects whatever else holds', () => {
    const all = { hasSession: true, oauthCallback: true, returnNotice: true, signInProblem: true, standalone: false, redirectElsewhere: true, explicitSignOut: true, attemptInFlight: true };
    expect(decideSignedOutLaunch(all)).toEqual({ action: 'stay', reason: 'signed-in' });
    expect(decideSignedOutLaunch({ ...all, hasSession: false })).toEqual({ action: 'stay', reason: 'oauth-callback' });
    expect(decideSignedOutLaunch({ ...all, hasSession: false, oauthCallback: false })).toEqual({ action: 'stay', reason: 'return-notice' });
    expect(decideSignedOutLaunch({ ...all, hasSession: false, oauthCallback: false, returnNotice: false })).toEqual({ action: 'stay', reason: 'sign-in-problem' });
    expect(decideSignedOutLaunch({ ...all, hasSession: false, oauthCallback: false, returnNotice: false, signInProblem: false })).toEqual({ action: 'stay', reason: 'not-installed' });
  });

  it('return-notice sits right after oauth-callback, as in Mazer (a notice alone never redirects, even with no attempt record)', () => {
    expect(decideSignedOutLaunch({ ...base, returnNotice: true })).toEqual({ action: 'stay', reason: 'return-notice' });
    expect(decideSignedOutLaunch({ ...base, returnNotice: true, oauthCallback: true })).toEqual({ action: 'stay', reason: 'oauth-callback' });
  });
});

describe('records', () => {
  it('the attempt is in flight for 15 minutes, then not; a future-dated record counts as in flight', () => {
    const session = memoryStorage();
    session.setItem(AUTO_SIGN_IN_ATTEMPT_KEY, JSON.stringify({ at: NOW }));
    expect(isAttemptInFlight(session, NOW + AUTO_SIGN_IN_ATTEMPT_WINDOW_MS - 1)).toBe(true);
    expect(isAttemptInFlight(session, NOW + AUTO_SIGN_IN_ATTEMPT_WINDOW_MS)).toBe(false);
    expect(isAttemptInFlight(session, NOW - 60_000)).toBe(true);
  });

  it('garbage or blocked storage reads as no record', () => {
    const session = memoryStorage();
    session.setItem(AUTO_SIGN_IN_ATTEMPT_KEY, 'not json');
    expect(isAttemptInFlight(session, NOW)).toBe(false);
    expect(isAttemptInFlight(blockedStorage, NOW)).toBe(false);
    expect(isExplicitSignOut(blockedStorage)).toBe(false);
    expect(recordExplicitSignOut(blockedStorage, NOW)).toBe(false);
    expect(isExplicitSignOut(null)).toBe(false);
  });
});

describe('runSignedOutLaunch', () => {
  it('records the attempt BEFORE starting the shared hand-off, passes the launch path, reports navigating', async () => {
    const ctx = launch({ path: '/bills' });
    const seen: string[] = [];
    const begin = vi.fn(async (returnPath: string) => {
      seen.push(ctx.session?.getItem(AUTO_SIGN_IN_ATTEMPT_KEY) ?? 'none', returnPath);
    });
    const result = await runSignedOutLaunch({ launch: ctx, hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin });
    expect(result).toEqual({ status: 'navigating' });
    expect(seen).toEqual([JSON.stringify({ at: NOW }), '/bills']);
  });

  it('a second launch inside the window stays (no loop after a cancelled or refused login)', async () => {
    const ctx = launch();
    const begin = vi.fn(async () => undefined);
    await runSignedOutLaunch({ launch: ctx, hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin });
    const again = await runSignedOutLaunch({ launch: ctx, hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin });
    expect(again).toEqual({ status: 'stay', reason: 'attempt-in-flight' });
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it('blocked sessionStorage: no automatic redirect at all (the loop guard could not be written)', async () => {
    const begin = vi.fn(async () => undefined);
    const result = await runSignedOutLaunch({ launch: launch({ session: blockedStorage }), hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin });
    expect(result).toEqual({ status: 'stay', reason: 'attempt-in-flight' });
    expect(begin).not.toHaveBeenCalled();
  });

  it('a hand-off that fails before leaving clears the attempt so the next launch tries again', async () => {
    const ctx = launch();
    const error = new Error('storage_unavailable');
    const result = await runSignedOutLaunch({ launch: ctx, hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin: async () => Promise.reject(error) });
    expect(result).toEqual({ status: 'failed', error });
    expect(ctx.session?.getItem(AUTO_SIGN_IN_ATTEMPT_KEY)).toBeNull();
  });

  it('after Sign out in Settings, launches stay in the app; signing in again clears the choice and the attempt', async () => {
    const ctx = launch();
    recordExplicitSignOut(ctx.local, NOW);
    const begin = vi.fn(async () => undefined);
    expect(await runSignedOutLaunch({ launch: ctx, hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin })).toEqual({ status: 'stay', reason: 'explicit-sign-out' });
    ctx.session?.setItem(AUTO_SIGN_IN_ATTEMPT_KEY, JSON.stringify({ at: NOW }));
    expect(await runSignedOutLaunch({ launch: ctx, hasSession: true, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin })).toEqual({ status: 'stay', reason: 'signed-in' });
    expect(ctx.local?.getItem(EXPLICIT_SIGN_OUT_KEY)).toBeNull();
    expect(ctx.session?.getItem(AUTO_SIGN_IN_ATTEMPT_KEY)).toBeNull();
    expect(begin).not.toHaveBeenCalled();
  });

  it('a ?notice return with NO attempt record (iOS lost sessionStorage on the hop) stays: no second trip, no loop', async () => {
    const begin = vi.fn(async () => undefined);
    for (const notice of ['expired', 'unavailable'] as const) {
      const result = await runSignedOutLaunch({ launch: launch({ returnNotice: notice }), hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin });
      expect(result).toEqual({ status: 'stay', reason: 'return-notice' });
    }
    expect(begin).not.toHaveBeenCalled();
  });

  it('a production build served from another origin (localhost) never leaves: the return would not come back here', async () => {
    const begin = vi.fn(async () => undefined);
    const result = await runSignedOutLaunch({ launch: launch({ origin: 'http://127.0.0.1:5191' }), hasSession: false, oauthCallback: false, signInProblem: false, redirectUri: REDIRECT, begin });
    expect(result).toEqual({ status: 'stay', reason: 'redirect-elsewhere' });
    expect(begin).not.toHaveBeenCalled();
  });
});
