#!/usr/bin/env node
// Installed-launch proof (emulation only, never a real phone, never a real account). Opens Finance the way the iOS
// home-screen icon does: WebKit, iPhone UA 390x844 @3, touch, navigator.standalone and display-mode standalone on
// EVERY load (the sign-in return included), fresh storage. Checks the manifest, then:
//   local (default): builds dist against the fake account server (scripts/fake-account-server.mjs, "login-page"
//     mode, so a sign-in page sits between the app and the code like the real account host), then
//     1 cold launch of "/" -> leaves for the account sign-in page with app=finance (never a blank app)
//     2 tap Sign in -> back in the app, signed in (Settings shows the made-up email), address bar clean
//     3 relaunch from the home screen -> stays in the app, still signed in, no second trip to the account host
//     4 sign out, relaunch -> stays in the app (the person chose to sign out); Settings offers Sign in
//     5-7 a sign-in that does not finish, each in a fresh installed app: the host stops it (?notice=expired), the
//       account service is down and the window lost its sessionStorage (?notice=unavailable, no attempt record), the
//       person cancels (?error&state) -> stays in the app with its notice and Sign in, no second trip, no loop
//   --live [--base https://finance.fawxzzy.com]: cold launch only; it STOPS at the real account sign-in page and signs
//     in nothing (no credentials anywhere in this script).
//   --base <url> without --live: run the local steps against an already-running build that points at the fake account
//     server on --fake-port (use with --no-build).
// Every launch also records #root children and text, so "blank" is measured, not guessed. Writes
// standalone-receipt-<mode>-<engine>.json (schema standalone-launch-receipt.v1, with the build id the page served) and
// one PNG per step to --out (default .tmp/standalone-proof, git-ignored). Read every PNG.
//
//   node scripts/standalone-proof.mjs [--live] [--base <url>] [--engine webkit|chromium] [--port 5191] [--fake-port 5192] [--out <dir>] [--no-build]
//
// Exit 0 only when every check passes. Not part of the production bundle; not run in CI (CI has no browser).
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createFakeAccountServer, FAKE_USERS } from './fake-account-server.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const LIVE = args.includes('--live');
const PORT = Number(opt('port', '5191'));
const FAKE_PORT = Number(opt('fake-port', '5192'));
const ENGINE = opt('engine', 'webkit');
const OUT = resolve(opt('out', '.tmp/standalone-proof'));
const DIST = resolve(OUT, 'dist');
const BASE = (opt('base', LIVE ? 'https://finance.fawxzzy.com' : `http://127.0.0.1:${PORT}`)).replace(/\/$/, '');
const SERVE_LOCAL = !LIVE && !args.includes('--base');
const ACCOUNT_HOSTS = LIVE ? ['account.fawxzzy.com'] : [`127.0.0.1:${FAKE_PORT}`];
const CLIENT_ID = '0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e';
const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DEVICE = 'iPhone 390x844@3';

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
    const target = isFile ? file : join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(target).pipe(res);
  });
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)));
}

// The home-screen app: both signals the kit's isStandalone reads (src/install, @fawxzzy/app-kit/install).
const standaloneInit = () => {
  try {
    Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
  } catch {
    /* ignore */
  }
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) => {
    const result = original(query);
    if (!/display-mode:\s*standalone/.test(query)) return result;
    return new Proxy(result, { get: (target, key) => (key === 'matches' ? true : typeof target[key] === 'function' ? target[key].bind(target) : target[key]) });
  };
};

/** Only the path and the `app` parameter: never a code, state, token or authorization id in a receipt. */
const cleanUrl = (raw) => {
  try {
    const url = new URL(raw);
    const app = url.searchParams.get('app');
    return `${url.origin}${url.pathname}${app ? `?app=${app}` : ''}`;
  } catch {
    return 'unparseable';
  }
};

mkdirSync(OUT, { recursive: true });
let headSha = 'unknown';
try {
  headSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  /* not a checkout */
}
if (SERVE_LOCAL && !args.includes('--no-build')) {
  console.log('[standalone-proof] building against the fake account server');
  execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build', '--outDir', DIST, '--emptyOutDir'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      GITHUB_SHA: headSha, // the build id the served page reports (scripts/build-id.ts)
      VITE_SUPABASE_URL: `http://127.0.0.1:${FAKE_PORT}`,
      VITE_SUPABASE_ANON_KEY: 'fake-anon-key',
      VITE_OAUTH_CLIENT_ID: CLIENT_ID,
      VITE_OAUTH_REDIRECT_URI: `${BASE}/`,
    },
  });
}

const pw = loadPlaywright();
const fake = LIVE ? null : createFakeAccountServer({ port: FAKE_PORT });
if (fake) await fake.listen();
const app = SERVE_LOCAL ? await serveDist() : null;
const control = async (body) => (await fetch(`${fake.origin}/__control`, { method: 'POST', body: JSON.stringify(body) })).json();

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 200) });
const launches = [];
const tag = `${LIVE ? 'live' : 'local'}-${ENGINE}`;

async function readBuildId() {
  try {
    const res = await fetch(`${BASE}/app-version.json`, { cache: 'no-store' });
    return res.ok ? ((await res.json()).buildId ?? 'unknown') : `http-${res.status}`;
  } catch {
    return 'unreachable';
  }
}

async function readManifest() {
  try {
    const res = await fetch(`${BASE}/manifest.webmanifest`, { cache: 'no-store' });
    const manifest = await res.json();
    return { id: manifest.id, start_url: manifest.start_url, scope: manifest.scope, display: manifest.display, display_override: manifest.display_override };
  } catch (error) {
    return { error: String(error.message ?? error) };
  }
}

const browser = await pw[ENGINE].launch({ headless: true });
/** A freshly installed home-screen app: its own empty storage, standalone on every load. */
async function installedContext() {
  const ctx = await browser.newContext({ userAgent: IOS_UA, viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: ENGINE !== 'firefox', hasTouch: true });
  await ctx.addInitScript(standaloneInit);
  return ctx;
}
const context = await installedContext();

// The account kit's SIGN_IN_PROBLEM lines (src/account/boot.ts) the stopped returns must show, by the start of each.
const STOPPED_RETURNS = [
  { name: '5-notice-expired-return', label: 'stopped sign-in (?notice=expired)', authorize: 'notice-expired', path: '/', authorizeTrips: 1, text: 'Could not finish signing in. Please try again.' },
  { name: '6-notice-unavailable-storage-lost', label: 'account service down, storage lost (?notice=unavailable)', authorize: 'notice-unavailable', path: '/?notice=unavailable', authorizeTrips: 0, text: 'The account service did not answer.' },
  { name: '7-cancelled-return', label: 'cancelled on the account host (?error&state)', authorize: 'denied', path: '/', authorizeTrips: 1, text: 'Sign-in was cancelled or refused' },
];

/** Requests that reached the (fake) authorize endpoint since the last reset. */
const authorizeCount = async () => (await (await fetch(`${fake.origin}/__state`)).json()).log.filter((line) => line.startsWith('authorize')).length;

const onAccountHost = (raw) => {
  try {
    return ACCOUNT_HOSTS.includes(new URL(raw).host);
  } catch {
    return false;
  }
};

/** Snapshot of what the screen holds right now: never a token, only lengths, names and a short text sample. */
async function snapshot(page, name, errors) {
  const url = page.url();
  const state = await page
    .evaluate(() => {
      const root = document.getElementById('root');
      const text = (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim();
      return {
        rootChildren: root ? root.children.length : -1,
        text: text.slice(0, 160),
        textLength: text.length,
        standalone: Boolean(navigator.standalone),
        displayMode: window.matchMedia('(display-mode: standalone)').matches,
        swControlled: Boolean(navigator.serviceWorker?.controller),
        storageKeys: (() => {
          try {
            return { local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage).sort() };
          } catch {
            return { local: ['unavailable'], session: ['unavailable'] };
          }
        })(),
      };
    })
    .catch((error) => ({ rootChildren: -1, text: '', textLength: 0, evaluateError: String(error.message).slice(0, 120) }));
  await page.screenshot({ path: join(OUT, `${tag}-${name}.png`), fullPage: false }).catch(() => undefined);
  const entry = { name, finalUrl: cleanUrl(url), signInReached: onAccountHost(url), errors: [...errors], ...state };
  launches.push(entry);
  return entry;
}

/** A launch from the home-screen icon: a new page in the installed app's context, at the manifest start_url. */
async function launch(name, path, ctx = context) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message.slice(0, 120)}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of (401|403|503)|net::ERR|Failed to load resource|NetworkError|Load failed/i.test(message.text())) errors.push(`console: ${message.text().slice(0, 120)}`);
  });
  await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
  return { page, errors };
}

/** Wait until the page either left for the account host or settled in the app with the splash gone. */
async function settle(page, { expectLeave }) {
  if (expectLeave) {
    await page.waitForURL((url) => onAccountHost(url.toString()), { timeout: 20000 }).catch(() => undefined);
    if (onAccountHost(page.url())) {
      await page.waitForLoadState('load').catch(() => undefined);
      // The real portal reaches /oauth/authorize first (a neutral splash) and only then redirects to /login?app=finance.
      // Judging at the first "load" captured that splash (a Mazer logo) and failed a correct launch (2026-12-30 live run).
      await page.waitForURL((url) => onAccountHost(url.toString()) && url.pathname === '/login', { timeout: 20000 }).catch(() => undefined);
      await page.waitForLoadState('load').catch(() => undefined);
      return;
    }
  }
  await page.locator('#boot-splash').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(800);
}

let redirectedToAccount = false;
let returnedToApp = false;
let failed = false;
try {
  const manifest = await readManifest();
  check('manifest start_url is "/"', manifest.start_url === '/', manifest.start_url);
  check('manifest scope is "/"', manifest.scope === '/', manifest.scope);
  check('manifest display is standalone', manifest.display === 'standalone', manifest.display);
  check('manifest id is "/"', manifest.id === '/', manifest.id ?? 'missing');
  launches.push({ name: 'manifest', ...manifest });

  if (fake) await control({ reset: true, authorize: 'login-page', app: 'finance' });

  // 1. Cold launch from the home screen, never signed in on this device.
  const first = await launch('1-cold-launch', '/');
  await settle(first.page, { expectLeave: true });
  const cold = await snapshot(first.page, '1-cold-launch', first.errors);
  redirectedToAccount = cold.signInReached;
  check('cold launch reaches the account sign-in page', cold.signInReached, cold.finalUrl);
  check('the sign-in page is the login page for Finance (app=finance)', /\/login\?app=finance$/.test(cold.finalUrl), cold.finalUrl);
  check('cold launch shows something (never a blank screen)', cold.textLength > 0, `${cold.textLength} chars`);
  check('the account page still runs as the installed app (standalone)', cold.standalone && cold.displayMode);

  if (!LIVE && cold.signInReached) {
    // 2. Tap Sign in on the account page: back in the app, signed in.
    await first.page.getByRole('link', { name: 'Sign in' }).click();
    await first.page.waitForURL((url) => url.toString().startsWith(BASE), { timeout: 20000 });
    await settle(first.page, { expectLeave: false });
    const back = await snapshot(first.page, '2-back-in-app', first.errors);
    check('the sign-in return lands back in the app', back.finalUrl.startsWith(BASE), back.finalUrl);
    check('the address bar carries no code, state or token', !/[?&#](code|state|access_token|refresh_token)=/.test(first.page.url()), new URL(first.page.url()).pathname);
    check('the app shows its screen after the return (#root has content)', back.rootChildren > 0 && back.textLength > 0, `${back.rootChildren} children, ${back.textLength} chars`);
    await first.page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    const email = await first.page.getByTestId('account-email').textContent({ timeout: 15000 }).catch(() => '');
    returnedToApp = (email ?? '').includes(FAKE_USERS.A.email);
    check('Settings shows the signed-in made-up account', returnedToApp, email || 'no account row');
    await settle(first.page, { expectLeave: false });
    await snapshot(first.page, '2b-settings-signed-in', first.errors);
    check('no pending sign-in record left after the return', !launches.at(-1).storageKeys?.session?.some((key) => /pending/.test(key)), launches.at(-1).storageKeys?.session?.join(','));
    check('no unexpected console or page errors (first launch)', first.errors.length === 0, first.errors.slice(0, 2).join(' | '));
    await first.page.close();

    // 3. Relaunch from the home screen: signed in, so it stays in the app.
    const second = await launch('3-relaunch-signed-in', '/');
    await settle(second.page, { expectLeave: false });
    const relaunch = await snapshot(second.page, '3-relaunch-signed-in', second.errors);
    check('a signed-in relaunch stays in the app', relaunch.finalUrl.startsWith(BASE) && !relaunch.signInReached, relaunch.finalUrl);
    check('a signed-in relaunch shows the app (#root has content)', relaunch.rootChildren > 0 && relaunch.textLength > 0, `${relaunch.rootChildren} children`);
    check('service worker state recorded on relaunch', true, relaunch.swControlled ? 'controlled' : 'not controlling (WebKit on Windows may not run it)');
    await second.page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    const stillEmail = await second.page.getByTestId('account-email').textContent({ timeout: 15000 }).catch(() => '');
    check('the relaunch is still signed in (the session lives in the installed app storage)', (stillEmail ?? '').includes(FAKE_USERS.A.email), stillEmail || 'no account row');

    // 4. Sign out in Settings, relaunch: the person chose to sign out, so the app opens (Sign in stays in Settings).
    await second.page.getByRole('button', { name: 'Sign out' }).click({ timeout: 15000 });
    await second.page.getByRole('button', { name: 'Sign in with Fawxzzy account' }).waitFor({ timeout: 15000 });
    await second.page.close();
    const third = await launch('4-relaunch-after-sign-out', '/');
    await settle(third.page, { expectLeave: true });
    const afterOut = await snapshot(third.page, '4-relaunch-after-sign-out', third.errors);
    check('after choosing Sign out, a relaunch stays in the app', !afterOut.signInReached, afterOut.finalUrl);
    check('after Sign out, the relaunch shows the app (#root has content)', afterOut.rootChildren > 0 && afterOut.textLength > 0, `${afterOut.rootChildren} children`);
    await third.page.goto(`${BASE}/settings`, { waitUntil: 'load' });
    const signInThere = await third.page
      .getByRole('button', { name: 'Sign in with Fawxzzy account' })
      .waitFor({ timeout: 15000 })
      .then(() => true, () => false);
    check('after Sign out, Settings offers Sign in', signInThere);
    // Same as 2b: a fresh load fades the boot splash out over the screen; capture once it is gone.
    await settle(third.page, { expectLeave: false });
    await snapshot(third.page, '4b-settings-signed-out', third.errors);
    check('no unexpected console or page errors (relaunches)', second.errors.length + third.errors.length === 0, [...second.errors, ...third.errors].slice(0, 2).join(' | '));
    await third.page.close();

    // 5-7. A sign-in that does NOT finish comes back to the app, each in a fresh installed app (new storage):
    //   5 the account host stops the request (FawxzzyWeb returnToAppSignIn: /?notice=expired), sessionStorage kept;
    //   6 /?notice=unavailable while the account service is down AND the window lost its sessionStorage on the hop
    //     (no attempt record): the case that would loop with no back button if the notice did not keep the app;
    //   7 the person cancels on the account host (?error=access_denied&state=..).
    // Each must stay in the app with its plain-words notice and Sign in, a clean address bar and no second trip.
    for (const run of STOPPED_RETURNS) {
      await control({ reset: true, authorize: run.authorize, app: 'finance' });
      const fresh = await installedContext();
      const stop = await launch(run.name, run.path, fresh);
      const shown = await stop.page
        .getByText(run.text)
        .first()
        .waitFor({ timeout: 25000 })
        .then(() => true, () => false);
      await settle(stop.page, { expectLeave: false });
      const authorizeBefore = await authorizeCount();
      await stop.page.waitForTimeout(3000); // long enough for a second hand-off to start, if one were coming
      const entry = await snapshot(stop.page, run.name, stop.errors);
      const authorizeAfter = await authorizeCount();
      check(`${run.label}: stays in the app`, entry.finalUrl.startsWith(BASE) && !entry.signInReached, entry.finalUrl);
      check(`${run.label}: shows its notice (${run.text})`, shown, entry.text.slice(0, 120));
      check(`${run.label}: the notice offers Sign in`, await stop.page.getByRole('button', { name: 'Sign in' }).first().isVisible().catch(() => false));
      check(`${run.label}: #root has content`, entry.rootChildren > 0 && entry.textLength > 0, `${entry.rootChildren} children`);
      check(`${run.label}: the address bar carries no notice, code, state or error`, !/[?&#](notice|code|state|error)=/.test(stop.page.url()), new URL(stop.page.url()).pathname);
      check(`${run.label}: exactly ${run.authorizeTrips} trip(s) to the account host, no loop`, authorizeBefore === run.authorizeTrips && authorizeAfter === run.authorizeTrips, `${authorizeBefore} then ${authorizeAfter}`);
      check(`${run.label}: no unexpected console or page errors`, stop.errors.length === 0, stop.errors.slice(0, 2).join(' | '));
      await stop.page.close();
      await fresh.close();
    }
  } else {
    if (LIVE) check('live mode stops at the account sign-in page and signs in nothing', true, 'no credentials used');
    await first.page.close();
  }
} catch (error) {
  check('run', false, String(error.message).split('\n')[0]);
} finally {
  await browser.close();
  if (app) {
    await new Promise((ok) => app.close(ok));
    app.closeAllConnections?.();
  }
  if (fake) await fake.close();
}

{
  const measured = launches.filter((entry) => typeof entry.standalone === 'boolean');
  const off = measured.filter((entry) => !(entry.standalone && entry.displayMode)).map((entry) => entry.name);
  check('every launch ran as the installed app (measured per launch)', measured.length > 0 && off.length === 0, off.length ? `not standalone: ${off.join(',')}` : `${measured.length} launches`);
}
failed = checks.some((item) => !item.ok);
const receipt = {
  schema: 'standalone-launch-receipt.v1',
  app: 'finance',
  mode: LIVE ? 'live' : 'local',
  origin: BASE,
  buildId: SERVE_LOCAL ? headSha : await readBuildId(),
  sourceHead: headSha,
  engine: ENGINE,
  device: DEVICE,
  // Measured, not asserted: every recorded launch ran with both standalone signals (navigator.standalone and
  // display-mode: standalone). False when any launch lacked them or nothing was measured.
  standalone: (() => {
    const measured = launches.filter((entry) => typeof entry.standalone === 'boolean');
    return measured.length > 0 && measured.every((entry) => entry.standalone && entry.displayMode);
  })(),
  launches,
  redirectedToAccount,
  returnedToApp: LIVE ? null : returnedToApp,
  checks,
  pass: !failed,
  at: new Date().toISOString(),
};
const receiptPath = join(OUT, `standalone-receipt-${tag}.json`);
writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
console.log('| check | result | detail |\n| --- | --- | --- |');
for (const item of checks) console.log(`| ${item.name} | ${item.ok ? 'PASS' : 'FAIL'} | ${item.detail} |`);
console.log(`[standalone-proof] receipt ${receiptPath}`);
console.log(failed ? '[standalone-proof] FAIL' : '[standalone-proof] PASS');
process.exit(failed ? 1 : 0);
