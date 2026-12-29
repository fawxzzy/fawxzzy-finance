// @vitest-environment node
// The built service worker must answer app routes offline (a NavigationRoute onto the precached shell) and must not
// precache or shell-answer the version probe. The browser proof is scripts/offline-proof.mjs (needs Playwright, run by hand).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { APP_SHELL_URL, NAVIGATION_DENYLIST } from '../src/sw-navigation';

const out = mkdtempSync(join(tmpdir(), 'finance-sw-'));
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe('built service worker', () => {
  it('precaches the app shell, routes navigations to it, and keeps the version probe out', async () => {
    const savedNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await build({ logLevel: 'silent', mode: 'production', build: { outDir: out, emptyOutDir: true } });
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }
    const sw = readFileSync(join(out, 'sw.js'), 'utf8');
    // The shell is precached under the key the route is bound to.
    expect(sw).toContain(`"url":"${APP_SHELL_URL}"`);
    // The version probe is never precached.
    expect(sw).not.toContain('"url":"app-version.json"');
    // A navigation route with the denylist is registered (regex literals survive minification verbatim).
    for (const pattern of NAVIGATION_DENYLIST) expect(sw, String(pattern)).toContain(pattern.toString());
    expect(sw).toMatch(/denylist/);
    // Only what the offline shell needs is precached: the launch images, og image and spare icon sizes are not.
    expect(sw).toContain('"url":"icon-192.png"');
    for (const skipped of ['splash/', 'og-image.png', 'icon-512.png', 'icon-maskable-512.png']) expect(sw, skipped).not.toContain(skipped);
    // Push handling is untouched.
    expect(sw).toContain('notificationclick');
    expect(sw).toContain('push');
  }, 60_000);
});
