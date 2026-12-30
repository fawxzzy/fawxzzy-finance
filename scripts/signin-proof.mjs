#!/usr/bin/env node
// Sign-in proof (emulation only, never a real phone, never a real account). Builds the app pointed at the local
// fake account server (scripts/fake-account-server.mjs), serves dist like Vercel does, and drives a real browser
// through: signed-out Settings, sign-in redirect and return, the import offer, moving device data, signed-in lists,
// an unreachable account, offline, the Settings account row in every sync state (synced / offline / error), Manage
// account (exact portal link), sign-out, a refused sign-in, a second account on the same device, and account A signing
// back in to get its own rows back.
// Screenshots go to --out (default .tmp/signin-proof, git-ignored) at 320, 390 and 430 px; every PNG must be read.
//
//   npx vite-node scripts/signin-proof.mjs [--engine chromium|webkit|both] [--port 5197] [--fake-port 5198] [--out .tmp/signin-proof] [--no-build]
//
// vite-node (not plain node) so the made-up sample data comes from src/domain. Exit 0 only when every check passes.
// Not part of the production bundle; not run in CI (CI has no browser).
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createFakeAccountServer, FAKE_USERS } from './fake-account-server.mjs';
import { makeSampleData } from '../src/domain/index.ts';
import { localToday } from '../src/shell/clock.ts';
import { AUTO_SIGN_IN_ATTEMPT_KEY, EXPLICIT_SIGN_OUT_KEY } from '../src/account/signedOutLaunch.ts';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const PORT = Number(opt('port', '5197'));
const FAKE_PORT = Number(opt('fake-port', '5198'));
const ENGINE = opt('engine', 'both');
const OUT = resolve(opt('out', '.tmp/signin-proof'));
const DIST = resolve(OUT, 'dist');
const BASE = `http://127.0.0.1:${PORT}`;
const WIDTHS = args.includes('--width') ? [Number(opt('width', '390'))] : [320, 390, 430];
const CLIENT_ID = '0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e';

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
function serveDist() {
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = join(DIST, path === '/' ? 'index.html' : path);
    const isFile = file.startsWith(DIST) && existsSync(file) && statSync(file).isFile();
    if (!isFile && path === '/app-version.json') {
      res.writeHead(404).end();
      return;
    }
    const target = isFile ? file : join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(target).pipe(res);
  });
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)));
}

mkdirSync(OUT, { recursive: true });
if (!args.includes('--no-build')) {
  console.log('[signin-proof] building against the fake account server');
  execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build', '--outDir', DIST, '--emptyOutDir'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: `http://127.0.0.1:${FAKE_PORT}`,
      VITE_SUPABASE_ANON_KEY: 'fake-anon-key',
      VITE_OAUTH_CLIENT_ID: CLIENT_ID,
      VITE_OAUTH_REDIRECT_URI: `${BASE}/`,
    },
  });
}

const pw = loadPlaywright();
const fake = createFakeAccountServer({ port: FAKE_PORT });
await fake.listen();
const app = await serveDist();
const control = async (body) => (await fetch(`${fake.origin}/__control`, { method: 'POST', body: JSON.stringify(body) })).json();

const device = makeSampleData(localToday(), 'basic');
const rows = [];
let failed = false;
const record = (name, ok, detail = '') => {
  rows.push(`| ${name} | ${ok ? 'PASS' : 'FAIL'} | ${detail} |`);
  if (!ok) failed = true;
};

async function seedDevice(page) {
  await page.evaluate(async (data) => {
    const db = await new Promise((ok, bad) => {
      const req = indexedDB.open('fawxzzy-finance', 1);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const names = ['accounts', 'paychecks', 'bills', 'setAsides', 'records', 'spendLog'];
    const tx = db.transaction([...names, 'settings'], 'readwrite');
    for (const name of names) for (const item of data[name] ?? []) tx.objectStore(name).put(item);
    await new Promise((ok, bad) => {
      tx.oncomplete = ok;
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, device);
}

async function run(engine, width) {
  const tag = `${engine}-${width}`;
  // The boot splash fades out after first paint; a shot taken mid-fade is unusable evidence, and a splash that never
  // leaves is a real bug, so wait for it to be gone (throws after 3 s) before every capture.
  const shot = async (page, name) => {
    await page.locator('#boot-splash').waitFor({ state: 'detached', timeout: 3000 });
    return page.screenshot({ path: join(OUT, `${tag}-${name}.png`), fullPage: true });
  };
  const browser = await pw[engine].launch({ headless: true });
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  // The install gate opens the app only when installed: every load runs as an installed app, EXCEPT the sign-in return
  // (`/?code&state`), which stays a plain tab on purpose: it must pass the gate (see src/install/bypass.ts).
  await context.addInitScript(() => {
    if (!new URLSearchParams(location.search).has('code') && !new URLSearchParams(location.search).has('error')) {
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    }
  });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of (401|403|503)|net::ERR|Failed to load resource|NetworkError|Load failed/i.test(message.text())) problems.push(`console: ${message.text()}`);
  });
  const check = (name, ok, detail = '') => record(`${tag} ${name}`, ok, detail);
  const noOverflow = async (name) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: no sideways scroll`, over <= 0, `overflow ${over}px`);
  };
  const noTokensInUrl = () => check('address bar carries no code, state or token', !/[?&#](code|state|access_token|refresh_token)=/.test(page.url()), new URL(page.url()).pathname);

  try {
    await control({ reset: true });
    // 1. Signed out: no account, device data only. A signed-out launch of the installed app now leaves for the account
    // host by itself (src/account/signedOutLaunch.ts, proved in scripts/standalone-proof.mjs); this proof is about the
    // Settings button, so it starts as a person who chose to sign out earlier (the record that keeps them in the app).
    await page.goto(`${BASE}/app-version.json`, { waitUntil: 'load' });
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ at: Date.now() })), EXPLICIT_SIGN_OUT_KEY);
    await page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    await page.locator('h1', { hasText: 'Settings' }).first().waitFor();
    await seedDevice(page);
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('heading', { name: 'Your account' }).waitFor();
    const signInButton = page.getByRole('button', { name: 'Sign in with Fawxzzy account' });
    check('signed out: sign-in button is at least 44px tall', (await signInButton.boundingBox())?.height >= 44);
    await noOverflow('signed-out settings');
    await shot(page, '01-signed-out-settings');

    // 2. Sign in through the fake account service, land back on Settings with the code stripped.
    await signInButton.click();
    await page.getByTestId('account-email').waitFor({ timeout: 15000 });
    noTokensInUrl();
    check('returns to Settings', new URL(page.url()).pathname === '/settings');
    check('shows the made-up email', (await page.getByTestId('account-email').textContent()).includes(FAKE_USERS.A.email));
    await page.getByRole('group', { name: /Bring this device/ }).waitFor({ timeout: 15000 });
    await noOverflow('import offer');
    await shot(page, '02-import-offer');
    // The account row: identity, Manage account (the exact portal link for Finance), sign out, sync status; 44px targets.
    const manage = page.getByRole('link', { name: 'Manage account' });
    const portal = `https://account.fawxzzy.com/account?app=finance&returnTo=${encodeURIComponent(`${BASE}/`)}`;
    check('Manage account links to the account portal for Finance', (await manage.getAttribute('href')) === portal, (await manage.getAttribute('href')) ?? 'none');
    check('Manage account is at least 44px tall', (await manage.boundingBox())?.height >= 44);
    check('Sign out is at least 44px tall', (await page.getByRole('button', { name: 'Sign out' }).boundingBox())?.height >= 44);
    await page.getByTestId('sync-status').waitFor({ timeout: 15000 });
    check('sync status says synced', /^Synced (at|on) /.test((await page.getByTestId('sync-status').textContent()) ?? ''), (await page.getByTestId('sync-status').getAttribute('data-sync-state')) ?? '');

    // 3. Move the device data in; the account then holds it (fake server rows, scoped to user A).
    await page.getByRole('button', { name: /Move this device/ }).click();
    await page.getByText(/Moved \d+ items? into your account/).waitFor({ timeout: 20000 });
    const state = await (await fetch(`${fake.origin}/__state`)).json();
    const bills = state.counts[`${FAKE_USERS.A.id}/bills`] ?? 0;
    check('account holds the moved bills', bills === device.bills.length, `${bills} of ${device.bills.length}`);
    check('the other account holds nothing', Object.keys(state.counts).every((key) => key.startsWith(FAKE_USERS.A.id)));
    await shot(page, '03-moved');
    await page.goto(`${BASE}/bills`, { waitUntil: 'load' });
    await page.locator('h1', { hasText: 'Bills' }).first().waitFor();
    await page.locator('.fx-content').getByText(device.bills[0].name).first().waitFor({ timeout: 15000 });
    await noOverflow('signed-in bills');
    await shot(page, '04-signed-in-bills');
    const deviceKept = await page.evaluate(async () => {
      const db = await new Promise((ok) => {
        const req = indexedDB.open('fawxzzy-finance', 1);
        req.onsuccess = () => ok(req.result);
      });
      const count = await new Promise((ok) => {
        const req = db.transaction('bills').objectStore('bills').count();
        req.onsuccess = () => ok(req.result);
      });
      db.close();
      return count;
    });
    check('the device copy is untouched after the move', deviceKept === device.bills.length, `${deviceKept} bills`);

    // 4. The account cannot be reached: a plain panel, never a blank app; Try again recovers by itself once it can.
    await control({ rest: 'down' });
    await page.reload({ waitUntil: 'load' });
    const panel = page.getByTestId('account-load-failed');
    await panel.waitFor({ timeout: 30000 });
    const retry = panel.getByRole('button', { name: 'Try again' });
    check('unreachable: Try again is at least 44px tall', (await retry.boundingBox())?.height >= 44);
    await noOverflow('unreachable panel');
    await shot(page, '05-unreachable');
    // 5. Offline on top of that: the panel says so at once (no 7 second wait on retries) and sends nothing.
    await context.setOffline(true);
    const before = (await (await fetch(`${fake.origin}/__state`)).json()).log.length;
    const startedAt = Date.now();
    await retry.click();
    await panel.getByText(/You are offline/).waitFor({ timeout: 5000 });
    const waited = Date.now() - startedAt;
    check('offline: the panel says so at once', waited < 3000, `${waited} ms`);
    const after = (await (await fetch(`${fake.origin}/__state`)).json()).log.length;
    check('offline: nothing was sent to the account', after === before, `${after - before} requests`);
    await noOverflow('offline panel');
    await shot(page, '05b-offline');
    // The account answers again, then the connection returns: the app retries by itself, once, without a tap.
    await control({ rest: 'ok' });
    await context.setOffline(false);
    await page.locator('.fx-content').getByText(device.bills[0].name).first().waitFor({ timeout: 15000 });
    check('back online: the bills open by themselves', true);

    // 6a. The account row in every sync state, on Settings itself: offline, then the account failing a save.
    await page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    await page.getByTestId('account-email').waitFor({ timeout: 15000 });
    const accountBox = page.getByRole('heading', { name: 'Your account' }).locator('xpath=ancestor::section[1]');
    await context.setOffline(true);
    await accountBox.getByText(/You are offline/).waitFor({ timeout: 8000 });
    check('offline: the account row says so in an in-flow notice', await accountBox.locator('.notice-warning').count() > 0);
    await noOverflow('settings offline');
    await shot(page, '06a-settings-offline');
    await context.setOffline(false);
    await accountBox.getByText(/You are offline/).waitFor({ state: 'detached', timeout: 8000 });
    check('back online: the offline notice goes away', true);
    await control({ rest: 'down' });
    const target = page.getByLabel('Set aside each month');
    await target.fill('200');
    await page.getByRole('button', { name: 'Save savings target' }).click();
    await accountBox.getByText(/did not answer the last request/).waitFor({ timeout: 30000 });
    check('error: the account row says the change was not saved, no red text', await accountBox.locator('.notice-warning').count() > 0);
    await noOverflow('settings sync error');
    await shot(page, '06b-settings-sync-error');
    await control({ rest: 'ok' });
    await page.getByRole('button', { name: 'Save savings target' }).click();
    await accountBox.getByText(/^Synced (at|on) /).waitFor({ timeout: 30000 });
    check('the account recovers: synced again after the next save', true);

    // 6. Sign out: the account's bills leave the screen; the device copy is what is left.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: 'Sign in with Fawxzzy account' }).waitFor({ timeout: 15000 });
    // The two launch records (explicit sign-out, auto sign-in attempt) carry no token; they are not a stored session.
    const launchKeys = [EXPLICIT_SIGN_OUT_KEY, AUTO_SIGN_IN_ATTEMPT_KEY];
    const keys = await page.evaluate(
      (skip) => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => /auth/i.test(key) && !skip.includes(key)),
      launchKeys,
    );
    check('sign-out clears the stored session in localStorage and sessionStorage', keys.length === 0, keys.join(',') || 'none left');
    const signedOutRecord = await page.evaluate((key) => localStorage.getItem(key), EXPLICIT_SIGN_OUT_KEY);
    check('sign-out writes the explicit-sign-out record (the next launch stays in the app)', signedOutRecord !== null, signedOutRecord ?? 'missing');
    const tokenText = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    check('no token text left in either store after sign-out', !/access_token|refresh_token|eyJ/.test(tokenText));
    await noOverflow('after sign-out');
    await shot(page, '06-after-sign-out');

    // 7. A refused sign-in (consent page closed or denied): plain words, still on the device, nothing in the URL.
    await control({ authorize: 'denied' });
    await page.getByRole('button', { name: 'Sign in with Fawxzzy account' }).click();
    await page.getByText(/cancelled or refused/).waitFor({ timeout: 15000 });
    noTokensInUrl();
    await noOverflow('refused sign-in');
    await shot(page, '07-refused');

    // 8. A different account on the same device: it is offered the device data, and sees none of account A's rows.
    await control({ authorize: 'ok', user: 'B' });
    await page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Sign in with Fawxzzy account' }).click();
    await page.getByTestId('account-email').waitFor({ timeout: 15000 });
    check('second account shows its own email', (await page.getByTestId('account-email').textContent()).includes(FAKE_USERS.B.email));
    await page.getByRole('group', { name: /Bring this device/ }).waitFor({ timeout: 15000 });
    const counts = await page.getByTestId('import-account-counts').textContent();
    check('second account starts empty (account A rows are not visible)', /account is empty/.test(counts ?? ''), (counts ?? '').slice(0, 60));
    await shot(page, '08-second-account-offer');
    await page.goto(`${BASE}/bills`, { waitUntil: 'load' });
    await page.locator('h1', { hasText: 'Bills' }).first().waitFor();
    await page.waitForTimeout(1500);
    const leaked = await page.locator('.fx-content').getByText(device.bills[0].name).count();
    check('second account does not see account A bills', leaked === 0, `${leaked} matches`);
    await shot(page, '09-second-account-bills');

    // 9. B signs out and account A signs back in on the same device: A's own rows return, B has left nothing behind.
    await page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: 'Sign in with Fawxzzy account' }).waitFor({ timeout: 15000 });
    await control({ authorize: 'ok', user: 'A' });
    await page.getByRole('button', { name: 'Sign in with Fawxzzy account' }).click();
    await page.getByTestId('account-email').waitFor({ timeout: 15000 });
    check('account A signs back in as A', (await page.getByTestId('account-email').textContent()).includes(FAKE_USERS.A.email));
    await page.goto(`${BASE}/bills`, { waitUntil: 'load' });
    await page.locator('h1', { hasText: 'Bills' }).first().waitFor();
    await page.locator('.fx-content').getByText(device.bills[0].name).first().waitFor({ timeout: 15000 });
    check('account A rows return when A signs back in', true);
    await shot(page, '10-account-a-back');
    check('no unexpected console or page errors', problems.length === 0, problems.slice(0, 3).join(' | '));
  } catch (error) {
    record(`${tag} run`, false, String(error.message).split('\n')[0].slice(0, 160));
    await shot(page, 'zz-failure').catch(() => undefined);
    console.log(`[signin-proof] ${tag} fake server rows: ${JSON.stringify((await (await fetch(`${fake.origin}/__state`)).json()).counts)}`);
  } finally {
    await browser.close();
  }
}

try {
  const engines = ENGINE === 'both' ? ['chromium', 'webkit'] : [ENGINE];
  for (const engine of engines) for (const width of WIDTHS) await run(engine, width);
} finally {
  await new Promise((ok) => app.close(ok));
  app.closeAllConnections?.();
  await fake.close();
}

console.log('| check | result | detail |\n| --- | --- | --- |');
for (const row of rows) console.log(row);
console.log(failed ? '[signin-proof] FAIL' : '[signin-proof] PASS');
process.exit(failed ? 1 : 0);
