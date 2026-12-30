#!/usr/bin/env node
// Install-screen proof (emulation only, never a real phone, never a real account). Drives /install?test=1&installContext=...
// on a running dev server through all eight screen kinds and saves one PNG each, so a separate reader can look at every
// capture. This script reads no PNG; it checks what a script can: the resolved kind, console errors, failed requests,
// horizontal overflow, the 44px target minimum, the dock inside the viewport, and layout shift.
//
//   npm run dev -- --port 5191 --host 127.0.0.1     (in another shell)
//   node scripts/install-proof.mjs [--port 5191] [--engine chromium|webkit|both] [--out .tmp/install-proof]
//
// Kinds: ios-safari, ios-inapp, prompt, manual, desktop, desktop-safari, unsupported, installed. Viewports 320x568,
// 390x844, 430x932 (touch, mobile), plus a standalone 390x844 touch pass: the display-mode is forced to standalone and
// /install?returnTo=%2Fbills must hand straight to /bills. Exit 0 only when every check passes. Not run in CI (no browser).
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const PORT = opt('port', '5191');
const ENGINE = opt('engine', 'both');
const OUT = resolve(opt('out', '.tmp/install-proof'));
const BASE = `http://127.0.0.1:${PORT}`;
const MIN = 44;
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
];
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0';
// kind -> the override that reaches it, plus the page event that finishes the state.
const KINDS = [
  { kind: 'ios-safari', override: 'ios-safari' },
  { kind: 'ios-inapp', override: 'ios-inapp' },
  { kind: 'prompt', override: 'android-chrome', event: 'beforeinstallprompt' },
  { kind: 'manual', override: 'android-chrome' },
  { kind: 'desktop', override: 'desktop-windows-chrome' },
  { kind: 'desktop-safari', override: 'desktop-macos-safari' },
  { kind: 'unsupported', override: null, userAgent: FIREFOX_UA },
  { kind: 'installed', override: 'android-chrome', event: 'appinstalled' },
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

const rows = [];
function record(engine, name, ok, detail) {
  rows.push({ engine, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${engine}  ${name}${detail ? `  ${detail}` : ''}`);
}

// Layout shift is summed from page load on (an init script runs before any app code).
const SHIFT_SCRIPT = `
  window.__shift = 0;
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) {}
`;
const STANDALONE_SCRIPT = `
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => {
    const m = real(q);
    if (!/display-mode:\\s*standalone/.test(q)) return m;
    return new Proxy(m, { get: (t, k) => (k === 'matches' ? true : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  };
  try { Object.defineProperty(navigator, 'standalone', { get: () => true }); } catch (e) {}
`;

async function measure(page) {
  return page.evaluate((min) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;
    const small = [];
    for (const el of document.querySelectorAll('button, a[href], [role="button"], input, select, textarea')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < min || r.height < min) small.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const dock = document.querySelector('[data-testid="auth-dock"]');
    const dr = dock ? dock.getBoundingClientRect() : null;
    const wide = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) wide.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
      if (wide.length > 4) break;
    }
    return {
      kind: document.querySelector('[data-install-kind]')?.getAttribute('data-install-kind') ?? null,
      h1: document.querySelector('h1')?.textContent?.trim() ?? '',
      scrollWidth: doc.scrollWidth,
      innerWidth: vw,
      bodyScrollWidth: document.body.scrollWidth,
      small,
      wide,
      dock: dr ? { top: Math.round(dr.top), bottom: Math.round(dr.bottom), width: Math.round(dr.width), vh } : null,
      shift: window.__shift ?? 0,
    };
  }, MIN);
}

async function capture(browserType, engine, kindDef, viewport, retried = false) {
  const label = `${kindDef.kind}@${viewport.width}`;
  const context = await browserType.newContext({
    viewport,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: engine === 'chromium',
    ...(kindDef.userAgent ? { userAgent: kindDef.userAgent } : {}),
  });
  const page = await context.newPage();
  await page.addInitScript(SHIFT_SCRIPT);
  const errors = [];
  const failed = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 140));
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 140)}`));
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(BASE)) failed.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  const query = new URLSearchParams({ test: '1' });
  if (kindDef.override) query.set('installContext', kindDef.override);
  try {
    const res = await page.goto(`${BASE}/install?${query}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (!res || res.status() !== 200) throw new Error(`load status ${res?.status()}`);
    await page.waitForSelector('[data-install-kind]', { timeout: 20000 });
    if (kindDef.event) {
      // The prompt and installed states come from page events the kit listens for.
      await page.waitForTimeout(500);
      await page.evaluate((type) => {
        const ev = new Event(type, { cancelable: true });
        if (type === 'beforeinstallprompt') {
          ev.prompt = () => Promise.resolve();
          ev.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });
        }
        window.dispatchEvent(ev);
      }, kindDef.event);
    }
    await page.waitForFunction((want) => document.querySelector('[data-install-kind]')?.getAttribute('data-install-kind') === want, kindDef.kind, { timeout: 10000 });
    await page.waitForTimeout(900);
    const m = await measure(page);
    const dir = join(OUT, engine);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${kindDef.kind}-${viewport.width}.png`);
    await page.screenshot({ path: file, fullPage: false });
    const problems = [];
    if (m.kind !== kindDef.kind) problems.push(`kind ${m.kind} (want ${kindDef.kind})`);
    if (!m.h1) problems.push('no heading');
    if (m.scrollWidth > m.innerWidth || m.bodyScrollWidth > m.innerWidth) problems.push(`overflow ${m.scrollWidth}/${m.bodyScrollWidth} > ${m.innerWidth}`);
    if (m.wide.length) problems.push(`past edge: ${m.wide.join(', ')}`);
    if (m.small.length) problems.push(`under ${MIN}px: ${m.small.join('; ')}`);
    if (m.dock && (m.dock.bottom > m.dock.vh + 1 || m.dock.top < 0)) problems.push(`dock outside viewport ${m.dock.top}..${m.dock.bottom} of ${m.dock.vh}`);
    if (m.shift > 0.1) problems.push(`layout shift ${m.shift.toFixed(3)}`);
    if (errors.length) problems.push(`console errors ${errors.length}: ${errors[0]}`);
    if (failed.length) problems.push(`failed requests: ${failed.slice(0, 3).join(', ')}`);
    record(engine, label, problems.length === 0, problems.length ? problems.join(' | ') : `kind=${m.kind} overflow=${m.scrollWidth}/${m.innerWidth} shift=${m.shift.toFixed(3)} errors=0 file=${file}`);
  } catch (e) {
    // A cold dev server can miss the 30 s load budget once; one retry, printed as such, never a second.
    if (!retried && /Timeout/.test(String(e.message))) {
      console.log(`RETRY ${engine} ${label}: ${String(e.message).split('\n')[0]}`);
      await context.close();
      return capture(browserType, engine, kindDef, viewport, true);
    }
    record(engine, label, false,`${String(e.message).split('\n')[0]}${errors.length ? ` | console errors ${errors.length}: ${errors[0]}` : ''}`);
  } finally {
    await context.close();
  }
}

async function standalone(browserType, engine) {
  const viewport = { width: 390, height: 844 };
  const context = await browserType.newContext({ viewport, deviceScaleFactor: 3, hasTouch: true, isMobile: engine === 'chromium' });
  const page = await context.newPage();
  await page.addInitScript(STANDALONE_SCRIPT);
  await page.addInitScript(SHIFT_SCRIPT);
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 140));
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 140)}`));
  try {
    await page.goto(`${BASE}/install?returnTo=%2Fbills`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => location.pathname === '/bills', undefined, { timeout: 15000 });
    await page.waitForTimeout(900);
    const m = await measure(page);
    const dir = join(OUT, engine);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'standalone-390.png');
    await page.screenshot({ path: file, fullPage: false });
    const problems = [];
    if (m.scrollWidth > m.innerWidth) problems.push(`overflow ${m.scrollWidth} > ${m.innerWidth}`);
    if (errors.length) problems.push(`console errors ${errors.length}: ${errors[0]}`);
    record(engine, 'standalone@390 (/install -> /bills)', problems.length === 0, problems.length ? problems.join(' | ') : `landed on ${new URL(page.url()).pathname} errors=0 file=${file}`);
  } catch (e) {
    record(engine, 'standalone@390 (/install -> /bills)', false, `${String(e.message).split('\n')[0]} | url ${page.url()}${errors.length ? ` | console errors ${errors.length}: ${errors[0]}` : ''}`);
  } finally {
    await context.close();
  }
}

const pw = loadPlaywright();
const engines = ENGINE === 'both' ? ['chromium', 'webkit'] : [ENGINE];
mkdirSync(OUT, { recursive: true });
for (const engine of engines) {
  const browser = await pw[engine].launch();
  try {
    for (const kindDef of KINDS) for (const viewport of VIEWPORTS) await capture(browser, engine, kindDef, viewport);
    await standalone(browser, engine);
  } finally {
    await browser.close();
  }
}
const failedRows = rows.filter((r) => !r.ok);
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ base: BASE, out: OUT, total: rows.length, failed: failedRows.length, rows }, null, 2));
console.log(`\ninstall-proof: ${rows.length - failedRows.length}/${rows.length} passed; captures in ${OUT} (emulation; nothing checked on a real phone; PNGs not read by this script)`);
process.exit(failedRows.length ? 1 : 0);
