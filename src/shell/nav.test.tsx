import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { backTarget, navVariant } from './nav';
import { MENU_ITEMS, NAV_TABS, currentMenuPath, findRoute } from './routes';
import { createFinanceStore } from './store';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const TODAY = '2027-01-18';
const SECTIONS = [...NAV_TABS, ...MENU_ITEMS];

describe('nav variant', () => {
  it('defaults to the header drop-down menu', () => {
    expect(navVariant('', undefined)).toBe('menu');
    expect(navVariant('?test=1', 'something-else')).toBe('menu');
  });
  it('the build flag can pick the bottom tabs', () => {
    expect(navVariant('', 'tabs')).toBe('tabs');
  });
  it('?nav= wins over the build flag, and only known values count', () => {
    expect(navVariant('?nav=tabs', 'menu')).toBe('tabs');
    expect(navVariant('?nav=menu', 'tabs')).toBe('menu');
    expect(navVariant('?nav=sideways', 'tabs')).toBe('tabs');
  });
});

describe('back target', () => {
  it.each([
    ['/bills/new', '/bills', 'Bills'],
    ['/bills/abc', '/bills', 'Bills'],
    ['/spending', '/', 'Cycle'],
    ['/accounts', '/settings', 'Settings'],
    ['/setasides', '/settings', 'Settings'],
  ])('%s goes back to %s', (path, to, label) => {
    expect(backTarget(findRoute(path), SECTIONS)).toEqual({ to, label });
  });
  it.each(['/', '/calendar', '/summary', '/bills', '/settings'])('section %s has no back button', (path) => {
    expect(backTarget(findRoute(path), SECTIONS)).toBeNull();
  });
  it('an unknown page has no back button', () => {
    expect(backTarget(findRoute('/nope'), SECTIONS)).toBeNull();
  });
});

describe('menu rows', () => {
  it('every routed screen except Add/Edit has a row, Settings last behind the hairline', () => {
    expect(MENU_ITEMS.map((item) => item.path)).toEqual(['/', '/calendar', '/summary', '/bills', '/spending', '/accounts', '/setasides', '/settings']);
    expect(MENU_ITEMS.filter((item) => item.sepBefore).map((item) => item.path)).toEqual(['/settings']);
  });
  it('the current row is the route itself, or its section for Add/Edit', () => {
    expect(currentMenuPath(findRoute('/spending'))).toBe('/spending');
    expect(currentMenuPath(findRoute('/bills/new'))).toBe('/bills');
    expect(currentMenuPath(null)).toBeNull();
  });
});

function renderApp(path: string) {
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'busy')), today: TODAY, sampleData: makeSampleData });
  window.history.replaceState(null, '', path);
  return render(<App store={store} />);
}

describe('shell (rendered)', () => {
  it('menu variant: toggle opens and closes the kit menu, current row marked, no tab bar', async () => {
    renderApp('/calendar');
    const toggle = await screen.findByRole('button', { name: 'Open menu' });
    expect(document.querySelector('.fx-dock')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    act(() => fireEvent.click(toggle));
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.documentElement.getAttribute('data-fx-menu')).toBe('open');
    const panel = document.getElementById('main-menu');
    // The add action is the panel's first row, then one row per screen; the header holds only the toggle.
    expect(panel?.querySelectorAll('.fx-menu-item')).toHaveLength(MENU_ITEMS.length + 1);
    const first = panel?.querySelector('.fx-menu-item');
    expect(first?.textContent).toBe('Add new');
    expect(first?.getAttribute('aria-label')).toBe('Add new bill or paycheck');
    expect(first?.getAttribute('href')).toMatch(/^\/bills\/new/);
    expect(document.querySelector('.fx-menu-quick')).toBeNull();
    expect(toggle.parentElement?.querySelectorAll('a')).toHaveLength(0);
    expect(panel?.querySelector('[aria-current="page"]')?.textContent).toBe('Calendar');
    act(() => fireEvent.keyDown(document, { key: 'Escape' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.documentElement.hasAttribute('data-fx-menu')).toBe(false);
  });
  it('menu variant: tapping the add row closes the menu and opens the add form', async () => {
    renderApp('/calendar');
    const toggle = await screen.findByRole('button', { name: 'Open menu' });
    act(() => fireEvent.click(toggle));
    expect(document.documentElement.getAttribute('data-fx-menu')).toBe('open');
    act(() => fireEvent.click(screen.getByRole('link', { name: 'Add new bill or paycheck' })));
    expect(window.location.pathname).toBe('/bills/new');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.documentElement.hasAttribute('data-fx-menu')).toBe(false);
    expect(await screen.findByText('What are you adding?')).toBeTruthy();
  });

  it('tabs variant: bottom tab bar, no menu toggle', async () => {
    renderApp('/calendar?nav=tabs');
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeTruthy();
    expect(document.querySelector('.fx-dock')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Open menu' })).toBeNull();
  });
  it('a child screen shows a back link to its section', async () => {
    renderApp('/accounts');
    const back = await screen.findByRole('link', { name: 'Back to Settings' });
    expect(back.getAttribute('href')).toMatch(/^\/settings/);
  });
  // Same-class guard: a screen must not add its own "Back to <section>" link next to the header one.
  it.each([
    ['/spending', 'Cycle', 'Quick log'],
    ['/accounts', 'Settings', null],
    ['/setasides', 'Settings', null],
    ['/bills/new', 'Bills', null],
    ['/bills/no-such-id', 'Bills', 'Not found'],
  ])('%s has exactly one back link to %s', async (path, label, heading) => {
    renderApp(path);
    await screen.findByRole('link', { name: `Back to ${label}` });
    if (heading) await screen.findByRole('heading', { name: heading });
    const backs = screen.getAllByRole('link', { name: new RegExp(`^back to (the )?${label}$`, 'i') });
    expect(backs).toHaveLength(1);
    expect(backs[0]?.classList.contains('back-link')).toBe(true);
  });
});
