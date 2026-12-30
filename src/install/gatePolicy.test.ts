import { describe, expect, it } from 'vitest';
import { hasPendingSignIn, installGateExempt, installGateExemptAtBoot, PENDING_SIGN_IN_KEY } from './bypass';
import { decideGate, isAuthCallback } from './gatePolicy';

const base = { standalone: false, exempt: false };

describe('decideGate', () => {
  it('not installed: any app path goes to /install?returnTo=<path+search>', () => {
    expect(decideGate({ ...base, path: '/bills', search: '' })).toEqual({ kind: 'redirect', to: '/install?returnTo=%2Fbills' });
    expect(decideGate({ ...base, path: '/', search: '' })).toEqual({ kind: 'redirect', to: '/install?returnTo=%2F' });
    expect(decideGate({ ...base, path: '/bills/abc', search: '?x=1' })).toEqual({ kind: 'redirect', to: '/install?returnTo=%2Fbills%2Fabc%3Fx%3D1' });
  });

  it('/install is always the install screen (never redirects to itself)', () => {
    expect(decideGate({ ...base, path: '/install', search: '?returnTo=%2Fbills' })).toEqual({ kind: 'install' });
    expect(decideGate({ ...base, standalone: true, path: '/install', search: '' })).toEqual({ kind: 'install' });
    expect(decideGate({ ...base, exempt: true, path: '/install', search: '' })).toEqual({ kind: 'install' });
  });

  it('standalone goes straight to the app', () => {
    expect(decideGate({ ...base, standalone: true, path: '/bills', search: '' })).toEqual({ kind: 'app' });
  });

  it('exempt (test mode or installBypass in a dev/test build) goes straight to the app', () => {
    expect(decideGate({ ...base, exempt: true, path: '/bills', search: '?test=1' })).toEqual({ kind: 'app' });
  });

  it('a sign-in return is never redirected away', () => {
    expect(decideGate({ ...base, path: '/', search: '?code=abc&state=xyz' })).toEqual({ kind: 'app' });
    expect(decideGate({ ...base, path: '/', search: '?error=access_denied&state=xyz' })).toEqual({ kind: 'app' });
  });

  it('a code or error without state is not a sign-in return', () => {
    expect(isAuthCallback('?code=abc')).toBe(false);
    expect(isAuthCallback('?state=xyz')).toBe(false);
    expect(decideGate({ ...base, path: '/', search: '?code=abc' }).kind).toBe('redirect');
  });

  it('the sign-out return (/) is a plain app path: gated like any other, so a browser tab lands on /install and the app opens it', () => {
    expect(decideGate({ ...base, path: '/', search: '' }).kind).toBe('redirect');
    expect(decideGate({ ...base, standalone: true, path: '/', search: '' }).kind).toBe('app');
  });

  it('returnTo is built from path and search only, so an unsafe-looking path cannot become another origin', () => {
    const d = decideGate({ ...base, path: '//evil.example/x', search: '' });
    expect(d).toEqual({ kind: 'redirect', to: '/install?returnTo=%2F' });
  });
});

describe('installGateExempt', () => {
  const dev = { dev: true, buildFlag: undefined };
  const prod = { dev: false, buildFlag: undefined };
  const testBuild = { dev: false, buildFlag: '1' };

  it('dev server: ?test=1 and ?installBypass=1 exempt; nothing else does', () => {
    expect(installGateExempt({ ...dev, search: '?test=1' })).toBe(true);
    expect(installGateExempt({ ...dev, search: '?installBypass=1' })).toBe(true);
    expect(installGateExempt({ ...dev, search: '?installBypass=0' })).toBe(false);
    expect(installGateExempt({ ...dev, search: '' })).toBe(false);
  });

  it('test build (VITE_TEST_MODE=1): same as dev', () => {
    expect(installGateExempt({ ...testBuild, search: '?test=1' })).toBe(true);
    expect(installGateExempt({ ...testBuild, search: '?installBypass=1' })).toBe(true);
  });

  it('PRODUCTION build: neither ?test=1 nor ?installBypass=1 does anything', () => {
    for (const search of ['?test=1', '?testmode', '?installBypass=1', '?test=1&installBypass=1', '?installBypass=true']) {
      expect(installGateExempt({ ...prod, search })).toBe(false);
      expect(installGateExemptAtBoot({ ...prod, search })).toBe(false);
    }
  });

  it('the first load of a sign-in return passes in production (the boot scrubs the URL before the gate renders); the next load does not', () => {
    const pending = { ...prod, pendingSignIn: true };
    expect(installGateExemptAtBoot({ ...pending, search: '?code=abc&state=xyz' })).toBe(true);
    expect(installGateExemptAtBoot({ ...pending, search: '?error=access_denied&state=xyz' })).toBe(true);
    expect(installGateExemptAtBoot({ ...pending, search: '?code=abc' })).toBe(false);
    expect(installGateExemptAtBoot({ ...pending, search: '' })).toBe(false);
  });

  it('a typed or forged ?code&state with no sign-in started in this tab does not lift the gate', () => {
    expect(installGateExemptAtBoot({ ...prod, search: '?code=abc&state=xyz' })).toBe(false);
    expect(installGateExemptAtBoot({ ...prod, pendingSignIn: false, search: '?code=abc&state=xyz' })).toBe(false);
    expect(installGateExemptAtBoot({ ...prod, pendingSignIn: false, search: '?error=x&state=y' })).toBe(false);
  });

  it('hasPendingSignIn reads the kit pending key and treats a missing or throwing store as none', () => {
    expect(hasPendingSignIn({ getItem: (k: string) => (k === PENDING_SIGN_IN_KEY ? '{"s":1}' : null) })).toBe(true);
    expect(hasPendingSignIn({ getItem: () => null })).toBe(false);
    expect(hasPendingSignIn({ getItem: () => { throw new Error('blocked'); } })).toBe(false);
    expect(hasPendingSignIn(undefined)).toBe(false);
  });
});
