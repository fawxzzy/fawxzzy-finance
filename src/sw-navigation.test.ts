import { describe, expect, it } from 'vitest';
import { ROUTES } from './shell/routes';
import { APP_SHELL_URL, isAppShellNavigation } from './sw-navigation';

describe('app shell navigation matcher', () => {
  it('answers every real app route, including :param routes and query strings', () => {
    for (const route of ROUTES) {
      const path = route.path.replace(':id', 'a1b2c3');
      expect(isAppShellNavigation(path), path).toBe(true);
    }
    expect(isAppShellNavigation('/')).toBe(true);
    expect(isAppShellNavigation('/?test=1')).toBe(true);
    expect(isAppShellNavigation('/bills?filter=1.5')).toBe(true);
    expect(isAppShellNavigation('/?code=abc.def')).toBe(true);
    expect(isAppShellNavigation('/not-a-known-route')).toBe(true); // the app shows its own page-not-found
  });

  it('never answers the version probe with the shell', () => {
    expect(isAppShellNavigation('/app-version.json')).toBe(false);
    expect(isAppShellNavigation('/app-version.json?t=123')).toBe(false);
  });

  it('never answers a file-like URL with the shell', () => {
    for (const path of ['/sw.js', '/manifest.webmanifest', '/icon-192.png', '/favicon.ico', '/apple-touch-icon.png', '/assets/index-abc123.js', '/assets/index-abc123.css', '/sw.js?v=2', '/bills/x.json']) {
      expect(isAppShellNavigation(path), path).toBe(false);
    }
  });

  it('never answers server function paths with the shell', () => {
    expect(isAppShellNavigation('/api/app-version')).toBe(false);
    expect(isAppShellNavigation('/api')).toBe(false);
    expect(isAppShellNavigation('/apple')).toBe(true); // prefix of a word is not the api path
  });

  it('names the precache key used by the build', () => {
    expect(APP_SHELL_URL).toBe('index.html');
  });
});
