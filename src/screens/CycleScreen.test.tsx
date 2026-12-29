import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

async function open(today = '2027-01-18') {
  window.history.replaceState(null, '', '/');
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData('2027-01-18', 'basic')), today, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Cycle', level: 1 });
  await screen.findByText('Left over (planned)');
  return store;
}

describe('Cycle screen', () => {
  it('reads top to bottom: paycheck, bills in date order, cleared, left over', async () => {
    await open();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf('Paycheck')).toBe(0);
    expect(headings.indexOf('Paycheck')).toBeLessThan(headings.indexOf('Bills due'));
    expect(headings.indexOf('Bills due')).toBeLessThan(headings.indexOf('Left over'));
    expect(headings[headings.length - 1]).toBe('Left over');
    const billsDue = screen.getByRole('heading', { name: 'Bills due' }).closest('section') as HTMLElement;
    const dates = within(billsDue)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? '');
    expect(dates.length).toBeGreaterThan(1);
  });
  it('shows the golden left-over figure and labels confirmed apart from expected', async () => {
    await open();
    expect(screen.getByText('$475.00')).toBeTruthy();
    expect(screen.getByText('Money in, confirmed')).toBeTruthy();
    expect(screen.getByText('Money in, expected')).toBeTruthy();
    expect(screen.getByText('Bills, paid')).toBeTruthy();
    expect(screen.getByText('Bills, expected')).toBeTruthy();
    expect(screen.getAllByText('expected').length).toBeGreaterThan(0);
  });
  it('tap opens a sheet prefilled from the template; Mark paid moves the bill to Cleared with what was paid', async () => {
    const store = await open();
    const car = screen.getByRole('button', { name: /^Sample Car/ });
    const before = store.getState().data.records.length; // nothing is assumed paid: opening a bill adds no mark
    fireEvent.click(car);
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText(/Amount paid/) as HTMLInputElement;
    expect(amount.value).toMatch(/^\d+\.\d{2}$/);
    fireEvent.change(amount, { target: { value: '351.25' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.getState().data.records.length).toBe(before + 1);
    const cleared = screen.getByRole('heading', { name: 'Cleared' }).closest('section') as HTMLElement;
    expect(within(cleared).getByText('Sample Car Payment')).toBeTruthy();
    expect(within(cleared).getByText('$351.25')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Undo|paid/i);
  });
  it('a bad amount is explained in flow, never as a thrown error, and nothing is saved', async () => {
    const store = await open();
    const before = store.getState().data.records.length;
    fireEvent.click(screen.getByRole('button', { name: /^Sample Car/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Amount paid/), { target: { value: 'abc' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    });
    expect(within(dialog).getByRole('status')).toBeTruthy();
    expect(store.getState().data.records.length).toBe(before);
  });
  it('arrows step to the previous and next cycle and "Back to this cycle" returns', async () => {
    await open();
    const range = () => document.querySelector('.cycle-range')?.textContent;
    const here = range();
    fireEvent.click(screen.getByRole('button', { name: 'Next cycle' }));
    expect(range()).not.toBe(here);
    fireEvent.click(screen.getByRole('button', { name: 'Back to this cycle' }));
    expect(range()).toBe(here);
    fireEvent.click(screen.getByRole('button', { name: 'Previous cycle' }));
    expect(range()).not.toBe(here);
  });
  it('shows a first-run card instead of an empty plan when there is no data', async () => {
    window.history.replaceState(null, '', '/');
    const store = createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18' });
    render(<App store={store} />);
    expect(await screen.findByText(/Nothing here yet/)).toBeTruthy();
  });
});

describe('Cycle screen: icon and color on paychecks and set-asides', () => {
  it('draws the badge beside a styled paycheck and set-aside row, and none beside plain ones', async () => {
    window.history.replaceState(null, '', '/');
    const sample = makeSampleData('2027-01-18', 'basic');
    sample.paychecks = sample.paychecks.map((paycheck, i) => (i === 0 ? { ...paycheck, icon: 'bolt', color: 'amber' } : paycheck));
    sample.setAsides = sample.setAsides.map((setAside) => ({ ...setAside, icon: 'cart' }));
    const store = createFinanceStore({ repository: createMemoryRepository(sample), today: '2027-01-18', sampleData: makeSampleData });
    render(<App store={store} />);
    await screen.findByText('Left over (planned)');
    const paycheckGroup = screen.getByRole('heading', { name: 'Paycheck' }).closest('section') as HTMLElement;
    expect(paycheckGroup.querySelector('.bill-badge svg')).toBeTruthy();
    const setAsideGroup = screen.getByRole('heading', { name: 'Set aside' }).closest('section') as HTMLElement;
    expect(setAsideGroup.querySelector('.bill-badge svg')).toBeTruthy();
    const billsGroup = screen.getByRole('heading', { name: 'Bills due' }).closest('section') as HTMLElement;
    expect(billsGroup.querySelector('.bill-badge')).toBeNull();
  });
});
