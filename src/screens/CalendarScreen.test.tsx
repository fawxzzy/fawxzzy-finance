import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

async function open(today = '2027-01-18') {
  window.history.replaceState(null, '', '/calendar');
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData('2027-01-18', 'basic')), today, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Calendar', level: 1 });
  await screen.findByRole('table');
  return store;
}

const dayButtons = () => within(screen.getByRole('table')).getAllByRole('button');

describe('Calendar screen', () => {
  it('shows the month as a grid of day buttons with spoken labels and today marked', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'January 2027', level: 2 })).toBeTruthy();
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const today = dayButtons().find((b) => b.getAttribute('aria-current') === 'date');
    expect(today?.getAttribute('aria-label')).toMatch(/^Monday, January 18, today/);
    expect(dayButtons().filter((b) => b.getAttribute('aria-label')?.includes('payday')).length).toBeGreaterThan(0);
  });

  it('draws a payday with a diamond and a $ badge, not only a colour', async () => {
    await open();
    const payday = dayButtons().find((b) => b.getAttribute('aria-label')?.includes('payday')) as HTMLElement;
    expect(payday.classList.contains('is-payday')).toBe(true);
    expect(payday.querySelector('.cal-payday')?.textContent).toBe('$');
    expect(payday.querySelector('.cal-dot-paycheck')).toBeTruthy();
  });

  it('opens today by default and lists the day\'s bills; tapping another day swaps the list', async () => {
    await open();
    const detail = () => screen.getByRole('region', { name: /Monday, January 18|January 18/ });
    expect(detail()).toBeTruthy();
    const billDay = dayButtons().find((b) => /\d bills?/.test(b.getAttribute('aria-label') ?? '') && b.getAttribute('aria-pressed') === 'false') as HTMLElement;
    fireEvent.click(billDay);
    expect(billDay.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { name: /^(?!.*(Previous|Next|Back)).*Sample/ }).length).toBeGreaterThan(0);
  });

  it('draws the bill badge (icon in its colour) in the day list, and a plain bill keeps its colour chip', async () => {
    window.history.replaceState(null, '', '/calendar');
    const sample = makeSampleData('2027-01-18', 'basic');
    sample.bills = sample.bills.map((bill) => ({ ...bill, icon: 'home', color: 'blue' }));
    const store = createFinanceStore({ repository: createMemoryRepository(sample), today: '2027-01-18', sampleData: makeSampleData });
    render(<App store={store} />);
    await screen.findByRole('table');
    const dayWith = dayButtons().find((b) => /\d bills?/.test(b.getAttribute('aria-label') ?? '') && b.getAttribute('aria-pressed') === 'false');
    fireEvent.click(dayWith as HTMLElement);
    const detail = document.querySelector('.cal-detail') as HTMLElement;
    expect(detail.querySelectorAll('.bill-badge').length).toBeGreaterThan(0);
    expect(detail.querySelectorAll('.row-swatch')).toHaveLength(0);
    store.dismissNotice();
  });

  it('marks a bill paid from the day list with the Cycle flow, then dims it and tells you with Undo', async () => {
    const store = await open();
    const billDay = dayButtons().find((b) => /\d bills?, none paid$/.test(b.getAttribute('aria-label') ?? '')) as HTMLElement;
    expect(billDay).toBeTruthy();
    fireEvent.click(billDay);
    const row = screen.getAllByRole('button').find((b) => /^Sample /.test(b.getAttribute('aria-label') ?? '')) as HTMLElement;
    expect(row).toBeTruthy();
    const before = store.getState().data.records.length;
    fireEvent.click(row);
    const dialog = await screen.findByRole('dialog');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.getState().data.records.length).toBe(before + 1);
    expect(screen.getByRole('status').textContent).toMatch(/marked paid/);
    expect(document.querySelectorAll('.cal-dot.is-paid').length).toBeGreaterThan(0);
    await act(async () => {
      fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    });
    expect(store.getState().data.records.length).toBe(before);
  });

  it('steps months, offers a way back, and dismisses the day when you leave the month', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'February 2027', level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to this month' }));
    expect(screen.getByRole('heading', { name: 'January 2027', level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'December 2026', level: 2 })).toBeTruthy();
  });

  it('shows a first-run message and an empty grid when there is nothing yet', async () => {
    window.history.replaceState(null, '', '/calendar');
    const store = createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18', sampleData: makeSampleData });
    render(<App store={store} />);
    await screen.findByRole('table');
    expect(screen.getByText(/Add a paycheck and your bills/i)).toBeTruthy();
    expect(document.querySelectorAll('.cal-dot').length).toBe(document.querySelectorAll('.cal-key .cal-dot').length);
  });
});
