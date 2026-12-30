#!/usr/bin/env node
// Touch-target audit (emulation only, never a real phone). Opens every screen in test mode and measures every
// interactive element's rendered box, then lists the ones under 44px (the app-kit touch minimum).
//
//   npm run dev -- --port 5191 --host 127.0.0.1     (in another shell)
//   node scripts/touch-audit.mjs [--port 5191] [--engine chromium|webkit] [--width 390 --height 844] [--clicks]
//
// A checkbox/radio is measured through its label (the tap target); a label is measured as its own box, because
// that is what an emulator check reads. `--clicks` also clicks each button once and re-audits what opens (sheets).
// Exit 1 when anything is under 44px, so it can gate a lane by hand. Not run in CI (CI has no browser).
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const PORT = opt('port', '5191');
const ENGINE = opt('engine', 'chromium');
const WIDTH = Number(opt('width', '390'));
const HEIGHT = Number(opt('height', '844'));
const CLICKS = args.includes('--clicks');
const MIN = 44;
// Every Settings account state (src/testmode/account-states.ts) is audited too, so the account buttons are measured in each.
const ACCOUNT_STATES = ['local-only', 'signed-out', 'sign-in-refused', 'signed-in', 'syncing', 'offline', 'sync-error', 'import-offer', 'import-offer-problem', 'import-working', 'import-moved'];
const ROUTES = ['/', '/calendar', '/summary', '/bills', '/bills/new', '/accounts', '/setasides', '/spending', '/settings', ...ACCOUNT_STATES.map((state) => `/settings?account=${state}`)];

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

// Runs in the page: every visible interactive element under MIN in height (or width, for buttons and controls).
function audit(min) {
  const selector = 'a[href], button, select, textarea, input:not([type=hidden]), label, summary, [role=button], [role=tab], [role=radio], [role=switch], [role=link], [tabindex]:not([tabindex="-1"])';
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll(selector)) {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    let rect = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    if (rect.width === 0 || rect.height === 0) {
      // A visually hidden input is measured through its label.
      continue;
    }
    // A label with no control is just text; a label for/around a control is a tap target.
    if (tag === 'label' && !el.control) continue;
    // A native control that has a label is tapped through the label: measure the label instead.
    if ((tag === 'input' || tag === 'select' || tag === 'textarea') && el.labels?.length && ['checkbox', 'radio'].includes(el.type)) continue;
    const small = rect.height < min - 0.5 || (tag !== 'a' && tag !== 'label' && rect.width < min - 0.5);
    if (!small) continue;
    const text = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const key = `${tag}.${cls}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, tag, cls, text, w: Math.round(rect.width * 10) / 10, h: Math.round(rect.height * 10) / 10 });
  }
  return out;
}

const pw = loadPlaywright();
const browser = await pw[ENGINE].launch({ headless: true });
const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, hasTouch: true, isMobile: ENGINE !== 'webkit' || true, deviceScaleFactor: 2 });
const page = await context.newPage();
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(String(error.message)));
const found = new Map();
const visited = [];
const note = (where, items) => {
  for (const item of items) if (!found.has(item.key)) found.set(item.key, { ...item, where });
};

for (const route of ROUTES) {
  const url = `http://127.0.0.1:${PORT}${route}${route.includes('?') ? '&' : '?'}test=1&today=2027-01-18&sample=busy`;
  await page.goto(url, { waitUntil: 'load' });
  await page.locator('h1').first().waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(250);
  note(route, await page.evaluate(audit, MIN));
  if (!CLICKS) continue;
  const count = await page.locator('button:visible, [role=button]:visible').count();
  for (let i = 0; i < Math.min(count, 40); i++) {
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('h1').first().waitFor({ timeout: 8000 }).catch(() => undefined);
    const button = page.locator('button:visible, [role=button]:visible').nth(i);
    const label = ((await button.textContent().catch(() => '')) || (await button.getAttribute('aria-label').catch(() => '')) || `#${i}`).replace(/\s+/g, ' ').trim().slice(0, 30);
    await button.click({ timeout: 1500, trial: false }).catch(() => undefined);
    await page.waitForTimeout(200);
    note(`${route} after click "${label}"`, await page.evaluate(audit, MIN));
  }
}
// The Add wizard (bill and paycheck): every step has to be reached to be measured, so walk it with Next,
// filling the visible empty field when a step will not advance. Reaches the icon/color step and the review.
for (const kind of ['A bill', 'A paycheck']) {
  await page.goto(`http://127.0.0.1:${PORT}/bills/new?test=1&today=2027-01-18&sample=busy`, { waitUntil: 'load' });
  await page.locator('h1').first().waitFor({ timeout: 8000 }).catch(() => undefined);
  await page.getByText(kind, { exact: true }).first().click().catch(() => undefined);
  for (let step = 0; step < 24; step++) {
    await page.waitForTimeout(150);
    const title = (await page.locator('h2').first().textContent().catch(() => '')) ?? '';
    visited.push(`${kind}: ${title.trim()}`);
    note(`/bills/new (${kind}) step ${step + 1} "${title.trim().slice(0, 30)}"`, await page.evaluate(audit, MIN));
    const next = page.getByRole('button', { name: /^(Next|Back to review)$/ });
    if ((await next.count()) === 0) break; // the review stage: Save, not Next
    await next.first().click();
    await page.waitForTimeout(150);
    const after = (await page.locator('h2').first().textContent().catch(() => '')) ?? '';
    if (after === title) {
      // Stuck on a validation error: fill the first empty visible text-like field, then continue.
      const field = page.locator('input:visible:not([type=radio]):not([type=checkbox]):not([type=hidden])').first();
      if (await field.count()) {
        const type = (await field.getAttribute('type')) ?? 'text';
        const mode = (await field.getAttribute('inputmode')) ?? '';
        await field.fill(type === 'date' ? '2027-02-10' : type === 'number' || mode === 'decimal' || mode === 'numeric' ? '25' : 'Test item').catch(() => undefined);
      }
    }
  }
}
await browser.close();

console.log(`[touch-audit] engine=${ENGINE} viewport=${WIDTH}x${HEIGHT} min=${MIN}px clicks=${CLICKS} page-errors=${consoleErrors.length}`);
console.log(`[touch-audit] wizard steps reached: ${visited.join(' > ')}`);
console.log('| where first seen | element | text | size (w x h) |\n|---|---|---|---|');
for (const item of found.values()) console.log(`| ${item.where} | ${item.tag}${item.cls ? `.${item.cls}` : ''} | ${item.text} | ${item.w} x ${item.h} |`);
console.log(found.size === 0 ? '[touch-audit] PASS: nothing under 44px (emulation; nothing checked on a real phone)' : `[touch-audit] ${found.size} element(s) under 44px`);
process.exit(found.size === 0 ? 0 : 1);
