import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FINANCE_INSTALL_CONFIG,
  getCanonicalInstallUrl,
  getInstallBypassHref,
  getInstalledAppHref,
  getInstallRouteHrefForReturnTo,
  getInstallUrlForContext,
  normalizeLocalPath,
} from './config';

// scripts/brand.mjs is plain JS with no types; read the pinned values from it as text.
const brandSource = readFileSync('scripts/brand.mjs', 'utf8');
const brand = (key: string): string => new RegExp(`${key}: (?:'([^']+)'|\\[([^\\]]+)\\])`).exec(brandSource)?.slice(1).find(Boolean) ?? '';
const rgb = (triplet: string) => triplet.split(' ').map(Number);

describe('FINANCE_INSTALL_CONFIG', () => {
  it('is the Finance brand: black base, lime accent, gold coin (the values the icon generator pins from icon v2)', () => {
    const { theme } = FINANCE_INSTALL_CONFIG;
    expect(theme.base).toBe(brand('bg'));
    expect(rgb(theme.accent)).toEqual(brand('limeRgb').split(',').map(Number));
    expect(theme.gold).toBe(brand('gold'));
    expect(brand('limeRgb')).not.toBe('');
    expect(brand('bg')).toBe('#101010');
  });

  it('points at a real, committed app icon and the canonical origin', () => {
    expect(FINANCE_INSTALL_CONFIG.logoPath).toBe('/icon-192.png');
    expect(() => readFileSync(`public${FINANCE_INSTALL_CONFIG.logoPath}`)).not.toThrow();
    // dpr 3 at the 96 css px mark needs 288 px: the srcSet offers the precached 288 rendition so nothing is upscaled
    // and the logo still shows offline (failure 18).
    expect(FINANCE_INSTALL_CONFIG.logoSrcSet).toBe('/icon-192.png 2x, /icon-288.png 3x');
    expect(() => readFileSync('public/icon-288.png')).not.toThrow();
    expect(FINANCE_INSTALL_CONFIG.origin).toBe('https://finance.fawxzzy.com');
    expect(FINANCE_INSTALL_CONFIG.appName).toBe('Finance');
  });

  it('has no Fitness or Mazer naming', () => {
    expect(JSON.stringify(FINANCE_INSTALL_CONFIG)).not.toMatch(/fitness|mazer/i);
  });
});

describe('normalizeLocalPath', () => {
  it.each([
    ['/bills', '/bills'],
    ['/bills/abc?x=1#top', '/bills/abc?x=1#top'],
    ['/?test=1', '/?test=1'],
    [' /settings ', '/settings'],
  ])('keeps %s', (raw, out) => {
    expect(normalizeLocalPath(raw)).toBe(out);
  });

  it.each([
    'https://evil.example/x',
    '//evil.example/x',
    '/\\evil.example',
    '/\\/evil.example',
    'javascript:alert(1)',
    'bills',
    '',
    '/a\u0000b',
    '/a​b',
    '/a b',
  ])('rejects %j', (raw) => {
    expect(normalizeLocalPath(raw)).toBe('/');
  });

  it('null and undefined fall back', () => {
    expect(normalizeLocalPath(null)).toBe('/');
    expect(normalizeLocalPath(undefined, '/x')).toBe('/x');
  });
});

describe('route helpers', () => {
  it('the gate target is /install?returnTo=<encoded path and query>', () => {
    expect(getInstallRouteHrefForReturnTo('/bills?x=1')).toBe('/install?returnTo=%2Fbills%3Fx%3D1');
    expect(getInstallRouteHrefForReturnTo('/')).toBe('/install?returnTo=%2F');
  });
  it('never loops back to /install and drops unsafe targets', () => {
    expect(getInstallRouteHrefForReturnTo('/install?returnTo=%2Fbills')).toBe('/install');
    expect(getInstallRouteHrefForReturnTo('https://evil.example')).toBe('/install?returnTo=%2F');
  });
  it('the QA bypass link keeps the target and adds installBypass=1', () => {
    expect(getInstallBypassHref('/bills?x=1')).toBe('/bills?x=1&installBypass=1');
    expect(getInstallBypassHref(null)).toBe('/?installBypass=1');
  });
  it('the installed app goes to the saved destination, never to /install', () => {
    expect(getInstalledAppHref('/bills')).toBe('/bills');
    expect(getInstalledAppHref('/install')).toBe('/');
    expect(getInstalledAppHref(null)).toBe('/');
    expect(getInstalledAppHref('//evil.example')).toBe('/');
  });
  it('the shared link is the canonical origin plus /install, with an optional forced context', () => {
    expect(getCanonicalInstallUrl()).toBe('https://finance.fawxzzy.com/install');
    expect(getCanonicalInstallUrl({ ...FINANCE_INSTALL_CONFIG, origin: 'https://x.example/' })).toBe('https://x.example/install');
    expect(getInstallUrlForContext('ios-safari')).toBe('https://finance.fawxzzy.com/install?installContext=ios-safari');
    expect(getInstallUrlForContext(null)).toBe('https://finance.fawxzzy.com/install');
  });
});
