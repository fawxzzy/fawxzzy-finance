// Regression guards for two tap and screen-reader rules that were broken in several places at once:
//  1. an inline text link is a 44px tap target, through ONE shared class (.text-link in app.css);
//  2. a .field-hint never sits inside a <label> (the label would read the hint as part of its name).
// Static scans cover every screen in every state; the DOM checks cover the screens the bug was found on.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

const SRC = join(__dirname, '..');
const TODAY = '2027-01-18';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}
const files = sourceFiles(SRC).map((path) => ({ path: path.slice(SRC.length + 1).replace(/\\/g, '/'), text: readFileSync(path, 'utf8') }));

describe('no .field-hint inside a <label>', () => {
  const offenders = (text: string): number => {
    let count = 0;
    for (const block of text.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)) if (/field-hint/.test(block[0])) count++;
    return count;
  };
  it('holds in every screen and sheet', () => {
    const bad = files.filter((file) => offenders(file.text) > 0).map((file) => file.path);
    expect(bad).toEqual([]);
  });
});

describe('inline links are 44px tap targets', () => {
  const css = readFileSync(join(SRC, 'styles/app.css'), 'utf8');
  it('the shared .text-link class sets a 44px minimum height', () => {
    const rule = css.match(/\.text-link\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/min-height:\s*var\(--fx-touch-target-min\)/);
    expect(rule).toMatch(/display:\s*inline-flex/);
  });
  it('every <Link> is a button, a row, a dock tab, a .text-link, the install legal link (.fx-link, 44px by install.css, checked in src/install/InstallScreen.test.tsx), or a kit menu row/quick button (.fx-menu-item / .fx-menu-quick-link, 44px by @fawxzzy/app-kit/menu.css)', () => {
    const bad: string[] = [];
    for (const file of files) {
      if (file.path === 'shell/router.tsx') continue; // router.tsx defines Link itself
      for (const tag of file.text.matchAll(/<(?:Link|a)\b[^>]*>/g)) if (!/className="[^"]*\b(btn|text-link|row|bl-link|dock-link|fx-link|fx-menu-item|fx-menu-quick-link)\b/.test(tag[0])) bad.push(`${file.path}: ${tag[0]}`);
    }
    expect(bad).toEqual([]);
  });
  it('pressed states (:active) only name classes the screens really use (no dead selectors)', () => {
    const used = files.map((file) => file.text).join('\n');
    const classes = [...css.matchAll(/\.([a-z][\w-]*):active/g)].map((m) => m[1]);
    expect(classes.length).toBeGreaterThan(3);
    // Whole class tokens only: `chip` must not count as used because `ed-chip` is.
    for (const name of classes) expect(used, name).toMatch(new RegExp(`className=[^>]*["'\`\\s]${name}(?=["'\`\\s$])`));
  });
  it('no per-spot link classes are left behind', () => {
    for (const file of files) expect(file.text, file.path).not.toMatch(/acc-textlink|sa-textlink|sa-link/);
  });
  it('the Set-asides and Accounts links carry the class', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'busy')), today: TODAY, sampleData: makeSampleData });
    window.history.replaceState(null, '', '/setasides');
    render(<App store={store} />);
    const link = await screen.findByRole('link', { name: 'See where each paycheck lands' });
    expect(link.className).toContain('text-link');
    cleanup();
    const empty = makeSampleData(TODAY, 'busy');
    const bare = createFinanceStore({ repository: createMemoryRepository({ ...empty, paychecks: [] }), today: TODAY, sampleData: makeSampleData });
    window.history.replaceState(null, '', '/accounts');
    render(<App store={bare} />);
    const add = await screen.findByRole('link', { name: 'Add one on the Bills tab' });
    expect(add.className).toContain('text-link');
  });
});

describe('the set-aside sheet', () => {
  it('has a .text-link to add an account and a checkbox hint outside its label', async () => {
    const empty = makeSampleData(TODAY, 'busy');
    const store = createFinanceStore({ repository: createMemoryRepository({ ...empty, accounts: [], setAsides: [] }), today: TODAY, sampleData: makeSampleData });
    window.history.replaceState(null, '', '/setasides');
    render(<App store={store} />);
    const add = await screen.findByRole('button', { name: 'Add a set-aside' });
    await act(async () => {
      fireEvent.click(add);
    });
    const link = await screen.findByRole('link', { name: 'Add an account first' });
    expect(link.className).toContain('text-link');
    expect(link.closest('label')).toBeNull();
    const on = screen.getByRole('checkbox', { name: 'On' });
    const hint = document.getElementById(on.getAttribute('aria-describedby') ?? '');
    expect(hint?.classList.contains('field-hint')).toBe(true);
    expect(hint?.closest('label')).toBeNull();
    expect(document.querySelectorAll('label .field-hint').length).toBe(0);
  });
});

describe('draft updates never lose a rapid second change', () => {
  it('no screen or sheet sets a draft from a stale object', () => {
    // setDraft({ ...draft, x }) reads the draft of the render that made the handler; a second tap before the
    // re-render overwrites the first. Use setDraft((current) => ({ ...current, x })).
    const bad = files.filter((file) => /setDraft\(\s*\{/.test(file.text)).map((file) => file.path);
    expect(bad).toEqual([]);
  });
});

describe('hints are tied to their control, outside the label', () => {
  it('the icon and color pickers describe both groups with their hint', () => {
    const text = files.find((file) => file.path === 'ui/LookPicker.tsx')?.text ?? '';
    expect(text.match(/aria-describedby=\{described\}/g)?.length).toBe(2);
    expect(text).toMatch(/id=\{hintId\}/);
  });
  it('Settings theme options', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'busy')), today: TODAY, sampleData: makeSampleData });
    window.history.replaceState(null, '', '/settings');
    render(<App store={store} />);
    await screen.findByRole('heading', { name: 'Theme' });
    const radios = screen.getAllByRole('radio');
    expect(radios.length).toBeGreaterThan(1);
    for (const radio of radios) {
      const hint = document.getElementById(radio.getAttribute('aria-describedby') ?? '');
      expect(hint?.classList.contains('field-hint')).toBe(true);
      expect(hint?.closest('label')).toBeNull();
    }
    expect(document.querySelectorAll('label .field-hint').length).toBe(0);
    await act(async () => undefined);
  });
});

describe('standalone labels are 44px tap targets', () => {
  // An emulator check measures the <label> box itself, not the card its ::after stretches over, so a choice row whose
  // label is one line of text (24px) fails the check even when the card is tall. One shared rule in app.css grows every
  // label to the touch minimum (padding) and gives the space back (negative margin), so nothing moves.
  const css = readFileSync(join(SRC, 'styles/app.css'), 'utf8');
  const rule = css.match(/((?:label\.[\w-]+,\s*)+label\.[\w-]+)\s*\{([^}]*)\}/);
  const covered = new Set([...(rule?.[1] ?? '').matchAll(/label\.([\w-]+)/g)].map((match) => match[1]));

  it('the shared rule pads to the touch minimum and hands the space back', () => {
    expect(rule, 'the shared label rule is missing from app.css').not.toBeNull();
    const body = rule?.[2] ?? '';
    expect(body).toMatch(/--tap-pad:\s*calc\(\(var\(--fx-touch-target-min\)\s*-\s*1lh\)\s*\/\s*2\)/);
    expect(body).toMatch(/padding-block:\s*var\(--tap-pad\)/);
    expect(body).toMatch(/margin-block:\s*calc\(-1\s*\*\s*var\(--tap-pad\)\)/);
  });

  it('covers the choice rows named by the live-site check', () => {
    for (const name of ['ed-choice-label', 'sp-toggle-label', 'set-theme-label', 'field-label']) expect(covered.has(name), name).toBe(true);
  });

  it('every <label htmlFor=...> in the app carries a covered class', () => {
    const bad: string[] = [];
    for (const file of files) {
      for (const tag of file.text.matchAll(/<label\b[^>]*\bhtmlFor=[^>]*>/g)) {
        const classes = (tag[0].match(/className="([^"]*)"/)?.[1] ?? '').split(/\s+/);
        if (!classes.some((name) => covered.has(name))) bad.push(`${file.path}: ${tag[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
