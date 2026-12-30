#!/usr/bin/env node
// Offline proof (emulation only, never a real phone): serves dist/ like Vercel does (every path except
// /app-version.json answers index.html), lets the service worker install and precache, turns the network off
// (the server is closed AND the browser is set offline), then HARD-navigates to every app route.
//
//   npm run build && node scripts/offline-proof.mjs [--port 5191] [--engine chromium|webkit|firefox] [--dist dist] [--dpr 3] [--shots dir]
//
// Exit 0 only when every route renders its screen offline, file-like URLs are NOT answered with the app shell,
// and /app-version.json still goes to the network (so the update probe can fail honestly when offline).
// This script is not part of the production bundle and is not run in CI (CI has no browser); the pure matcher
// it relies on is unit-tested in src/sw-navigation.test.ts and the built sw.js is checked in scripts/sw-offline.test.ts.
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const PORT = Number(opt('port', '5191'));
const ENGINE = opt('engine', 'chromium');
const DIST = resolve(opt('dist', 'dist'));
// --dpr 3 is a current iPhone: the logo srcSet then picks its 3x entry, which must also come from the precache.
const DPR = Number(opt('dpr', '1'));
const SHOTS = opt('shots', null);
const BASE = `http://127.0.0.1:${PORT}`;
// The one in-app logo srcSet (BootScreen, BootRecovery, install screen), read from the source so the proof tracks it.
const LOGO_SRCSET = /APP_LOGO_SRCSET = '([^']+)'/.exec(readFileSync(resolve('src/ui/appLogo.ts'), 'utf8'))[1];
const LOGO_FOR_DPR = LOGO_SRCSET.split(',').map((p) => p.trim().split(/\s+/)).find(([, d]) => Number.parseFloat(d) >= DPR)?.[0] ?? null;

// The install gate sends every non-installed tab to /install, so the app routes are opened the way the installed app
// opens them: navigator.standalone is true (the kit's install controller reads it). /install is opened as a plain tab.
const STANDALONE = () => Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });

// Routes come from the real router table (src/shell/routes.tsx); :id routes are exercised with a made-up id.
const ROUTES = [
  ['/', 'Cycle'],
  ['/bills', 'Bills'],
  ['/bills/new', 'Add new'],
  ['/bills/some-bill-id', 'Edit'],
  ['/accounts', 'Accounts'],
  ['/setasides', 'Set-asides'],
  ['/spending', 'Everyday spending'],
  ['/settings', 'Settings'],
  ['/calendar', 'Calendar'],
  ['/summary', 'Summary'],
];

function loadPlaywright() {
  const dirs = [process.env.PLAYWRIGHT_CORE_PATH, 'C:\\ATLAS\\repos\\fawxzzy-fitness\\node_modules', 'C:\\ATLAS\\repos\\mazer\\node_modules', join(homedir(), 'node_modules')].filter(Boolean);
  for (const dir of dirs) {
    for (const name of ['playwright-core', 'playwright']) {
      const pkg = dir.endsWith(name) ? join(dir, 'package.json') : join(dir, name, 'package.json');
      if (!existsSync(pkg)) continue;
      try {
        return createRequire(pkg)(pkg.replace(/package\.json$/, ''));
      } catch {
        /* next */
      }
    }
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_CORE_PATH to a node_modules folder that has playwright-core.');
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function serve() {
  // Same behaviour as vercel.json: a real file wins; anything else (except /app-version.json) is index.html with a 200.
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = join(DIST, path === '/' ? 'index.html' : path);
    const isFile = file.startsWith(DIST) && existsSync(file) && statSync(file).isFile();
    if (!isFile && path === '/app-version.json') {
      res.writeHead(404).end();
      return;
    }
    const target = isFile ? file : join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream', 'cache-control': path === '/sw.js' ? 'no-store' : 'no-cache' });
    createReadStream(target).pipe(res);
  });
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)));
}

const pw = loadPlaywright();
const server = await serve();
const browser = await pw[ENGINE].launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: DPR });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const page = await context.newPage();
const rows = [];
let failed = false;

try {
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Wait for the precache to finish (10 entries in this build), then reload so the worker controls the page.
  await page.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async (key) => (await (await caches.open(key)).keys()).length))).some((n) => n >= 8), null, { timeout: 20000 });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 10000 });
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (key) => (await (await caches.open(key)).keys()).length))).reduce((a, b) => a + b, 0));
  console.log(`[offline-proof] engine=${ENGINE} controlled=true precached=${cached}`);

  // Network off: close the server (nothing can answer) and tell the browser it is offline.
  await new Promise((ok) => server.close(ok));
  server.closeAllConnections?.();
  if (ENGINE === 'chromium') await context.setOffline(true); // WebKit's offline emulation blocks service worker answers too; the closed server is the offline there

  for (const [path, heading] of ROUTES) {
    const tab = await context.newPage();
    await tab.addInitScript(STANDALONE);
    let verdict = 'OK';
    let status = '-';
    try {
      const response = await tab.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 8000 });
      status = String(response?.status() ?? '-');
      await tab.locator('h1', { hasText: heading }).first().waitFor({ timeout: 5000 });
      if (new URL(tab.url()).pathname !== path) verdict = `FAIL (landed on ${new URL(tab.url()).pathname})`;
    } catch (error) {
      verdict = `FAIL (${String(error.message).split('\n')[0].slice(0, 110)})`;
    }
    if (verdict !== 'OK') failed = true;
    rows.push(`| hard-navigate ${path} | expect screen "${heading}" | ${verdict} (http ${status}) |`);
    await tab.close();
  }

  // The install screen itself, offline, as a plain browser tab; and the gate: an app path in a plain tab ends on /install.
  for (const [path, landsOn, why] of [
    ['/install', '/install', 'install screen renders offline'],
    ['/install?returnTo=%2Fbills', '/install', 'install screen with returnTo renders offline'],
    ['/bills', '/install', 'gate: a non-installed tab on an app path lands on /install'],
  ]) {
    const tab = await context.newPage();
    let verdict = 'OK';
    try {
      await tab.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 8000 });
      await tab.locator('h1', { hasText: 'Install Finance' }).first().waitFor({ timeout: 5000 });
      const url = new URL(tab.url());
      if (url.pathname !== landsOn) verdict = `FAIL (landed on ${url.pathname})`;
      else if (path.startsWith('/bills') && url.searchParams.get('returnTo') !== '/bills') verdict = `FAIL (returnTo=${url.searchParams.get('returnTo')})`;
      else {
        const icon = tab.locator('[data-testid="auth-app-icon"]');
        await icon.evaluate((img) => (img.complete ? null : new Promise((ok) => { img.addEventListener('load', ok, { once: true }); img.addEventListener('error', ok, { once: true }); })));
        const logo = await icon.evaluate((img) => ({ ok: img.complete && img.naturalWidth > 0, natural: img.naturalWidth, css: img.getBoundingClientRect().width, src: new URL(img.currentSrc || img.src).pathname }));
        if (!logo.ok) verdict = `FAIL (logo did not load offline: ${logo.src})`;
        else if (LOGO_FOR_DPR && logo.src !== LOGO_FOR_DPR) verdict = `FAIL (logo picked ${logo.src}, expected ${LOGO_FOR_DPR} at dpr ${DPR})`;
        else verdict = `OK (logo ${logo.src} naturalWidth ${logo.natural} @ ${Math.round(logo.css)} css, dpr ${DPR})`;
        // the pre-JS splash fades out after the first paint; capture the settled screen, not the cross-fade
        if (SHOTS && path === '/install') await tab.waitForFunction(() => !document.getElementById('boot-splash'), null, { timeout: 5000 }).catch(() => {});
        if (SHOTS && path === '/install') await tab.screenshot({ path: join(SHOTS, `offline-install-${ENGINE}-dpr${DPR}.png`), scale: 'css' });
      }
    } catch (error) {
      verdict = `FAIL (${String(error.message).split(String.fromCharCode(10))[0].slice(0, 110)})`;
    }
    if (!verdict.startsWith('OK')) failed = true;
    rows.push(`| hard-navigate ${path} | ${why} | ${verdict} |`);
    await tab.close();
  }

  // The loading-state and boot-recovery logo: both render <img src=APP_LOGO_SRC srcSet=APP_LOGO_SRCSET> at 96 css px
  // (src/ui/BootScreen.tsx, src/boot/BootRecovery.tsx). The loading state is too brief to catch on a fast boot, so the
  // same tag is placed on an offline app page; the browser picks the srcSet entry for this dpr and the worker serves it.
  {
    const tab = await context.newPage();
    await tab.addInitScript(STANDALONE);
    let verdict;
    try {
      await tab.goto(`${BASE}/`, { waitUntil: 'load', timeout: 8000 });
      await tab.locator('h1', { hasText: 'Cycle' }).first().waitFor({ timeout: 5000 });
      // wait for the pre-JS splash (its own inline logo) to leave, so the capture shows only the tag under test
      await tab.waitForFunction(() => !document.getElementById('boot-splash'), null, { timeout: 5000 }).catch(() => {});
      const logo = await tab.evaluate(async (srcset) => {
        const box = document.createElement('div');
        box.id = 'offline-boot-logo';
        box.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#2a2a2a;z-index:2147483647';
        const img = document.createElement('img');
        img.style.cssText = 'width:96px;height:96px';
        img.alt = '';
        img.src = '/icon-192.png';
        img.srcset = srcset;
        box.append(img);
        document.body.append(box);
        await new Promise((ok) => { img.addEventListener('load', ok, { once: true }); img.addEventListener('error', ok, { once: true }); });
        return { ok: img.complete && img.naturalWidth > 0, natural: img.naturalWidth, src: new URL(img.currentSrc || img.src).pathname };
      }, LOGO_SRCSET);
      if (!logo.ok) verdict = `FAIL (boot logo blank offline: ${logo.src})`;
      else if (LOGO_FOR_DPR && logo.src !== LOGO_FOR_DPR) verdict = `FAIL (picked ${logo.src}, expected ${LOGO_FOR_DPR})`;
      else verdict = `OK (${logo.src} naturalWidth ${logo.natural} @ 96 css, dpr ${DPR})`;
      if (SHOTS) await tab.screenshot({ path: join(SHOTS, `offline-boot-logo-${ENGINE}-dpr${DPR}.png`), scale: 'css' });
    } catch (error) {
      verdict = `FAIL (${String(error.message).split(String.fromCharCode(10))[0].slice(0, 110)})`;
    }
    if (!verdict.startsWith('OK')) failed = true;
    rows.push(`| boot / recovery logo (srcSet "${LOGO_SRCSET}") | renders offline at dpr ${DPR} | ${verdict} |`);
    await tab.close();
  }

  // Things that must NOT get the app shell offline: the version probe and an unknown file.
  for (const path of ['/app-version.json', '/no-such-file.png']) {
    const tab = await context.newPage();
    let verdict;
    try {
      const response = await tab.goto(`${BASE}${path}`, { timeout: 5000 });
      const html = (await response?.text())?.includes('id="root"');
      verdict = html ? 'FAIL (answered with the app shell)' : `FAIL (answered http ${response?.status()})`;
    } catch {
      verdict = 'OK (goes to the network, fails offline)';
    }
    if (!verdict.startsWith('OK')) failed = true;
    rows.push(`| hard-navigate ${path} | must reach the network | ${verdict} |`);
    await tab.close();
  }

  // Precached files still come from the cache.
  const files = await page.evaluate(async () => {
    const out = {};
    for (const path of ['/manifest.webmanifest', '/icon-192.png', '/icon-288.png', '/apple-touch-icon.png', '/favicon-32.png']) {
      try {
        out[path] = (await fetch(path)).status;
      } catch {
        out[path] = 'network-error';
      }
    }
    return out;
  });
  for (const [path, status] of Object.entries(files)) {
    if (status !== 200) failed = true;
    rows.push(`| fetch ${path} | served from precache | ${status === 200 ? 'OK' : `FAIL (${status})`} |`);
  }
} catch (error) {
  failed = true;
  rows.push(`| setup | service worker installs, precaches, controls | FAIL (${String(error.message).split('\n')[0]}) |`);
} finally {
  await browser.close();
  server.close();
}

console.log('| check | expect | result |\n|---|---|---|');
console.log(rows.join('\n'));
console.log(failed ? '[offline-proof] FAIL' : '[offline-proof] PASS (emulation, headless; nothing was checked on a real phone)');
process.exit(failed ? 1 : 0);
