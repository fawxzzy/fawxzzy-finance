// @vitest-environment node
// The built service worker must answer app routes offline (a NavigationRoute onto the precached shell) and must not
// precache or shell-answer the version probe. The browser proof is scripts/offline-proof.mjs (needs Playwright, run by hand).
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { APP_SHELL_URL, NAVIGATION_DENYLIST } from '../src/sw-navigation';
import { imageUrlsIn, imgTagUrlsIn, shellImageUrls } from './shell-images.mjs';

/** First-visit download budget for the whole precache (was 643 KiB before the 3x logo). */
const PRECACHE_BUDGET_KIB = 900;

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

    // Every image the shell names (boot, recovery, install, account screens, notification icon; src AND every srcSet
    // entry) is precached, so none of them is blank offline at any dpr (failure 18).
    const precached = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => m[1]);
    const shellImages = shellImageUrls(process.cwd());
    expect(shellImages.size).toBeGreaterThanOrEqual(2);
    expect([...shellImages.keys()]).toEqual(expect.arrayContaining(['/icon-192.png', '/icon-288.png']));
    for (const [url, files] of shellImages) expect(precached, `${url} (named in ${files.join(', ')}) is not precached`).toContain(url.slice(1));

    // The precache stays small: it is downloaded on the first visit.
    const bytes = precached.reduce((sum, url) => sum + statSync(join(out, url)).size, 0);
    expect(bytes, `precache is ${Math.round(bytes / 1024)} KiB`).toBeLessThanOrEqual(PRECACHE_BUDGET_KIB * 1024);
  }, 60_000);
});

describe('shell image scan (scripts/shell-images.mjs)', () => {
  it('reads every srcSet entry and src, skips absolute and data URLs', () => {
    expect(imageUrlsIn(`src="/a.png" srcSet="/a.png 2x, /b-288.png 3x" url(/c.svg) 'https://x.example/d.png'`)).toEqual(['/a.png', '/b-288.png', '/c.svg']);
    expect(imgTagUrlsIn('<img id="x" src="data:image/webp;base64,AAAA" /><img src="/e.webp" srcset="/e.webp 1x, /f.webp 2x">')).toEqual(['/e.webp', '/f.webp']);
  });
});
