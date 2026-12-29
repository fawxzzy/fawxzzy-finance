import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { computeCycle, cycleContaining, makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const TODAY = '2027-01-18';

async function open() {
  window.history.replaceState(null, '', '/bills');
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'busy')), today: TODAY, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Bills', level: 1 });
  await screen.findByText(/in all$/);
  return store;
}

function listNames(): string[] {
  return within(screen.getByRole('list')).getAllByRole('link').map((link) => (link.getAttribute('aria-label') ?? '').replace(/^Edit /, '').split('.')[0] ?? '');
}

describe('Bills screen', () => {
  it('shows every bill and every paycheck', async () => {
    const store = await open();
    const { bills, paychecks } = store.getState().data;
    expect(listNames().length).toBe(bills.length + paychecks.length);
    for (const bill of bills) expect(listNames()).toContain(bill.name);
    for (const paycheck of paychecks) expect(listNames()).toContain(paycheck.name);
  });

  it('searches, sorts and clears', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Search bills and paychecks'), { target: { value: 'electric' } });
    expect(listNames()).toEqual(['Sample Electric']);
    expect(screen.getByRole('status').textContent).toMatch(/Showing 1 of/);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'name' } });
    const names = listNames();
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it('filters by type from the filter sheet', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'paycheck' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show the list' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(listNames().every((name) => name.includes('Paycheck') || name.includes('Gig'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeTruthy();
  });

  it('pause asks why, keeps the bill, and leaves it out of the totals; resume puts it back', async () => {
    const store = await open();
    const cycle = cycleContaining(store.getState().data, TODAY);
    const before = computeCycle(store.getState().data, cycle, TODAY).billsCents;
    fireEvent.click(screen.getByRole('button', { name: /^More for Sample Rent/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByLabelText('Another reason'));
    fireEvent.click(screen.getByRole('button', { name: 'Pause it' }));
    // an empty reason is a plain sentence in the in-flow notice, nothing is saved
    expect(screen.getByText('Say why it is paused, so you remember later.')).toBeTruthy();
    expect(store.getState().data.bills.find((bill) => bill.name === 'Sample Rent')?.paused).toBeFalsy();
    fireEvent.click(screen.getByLabelText('Someone else pays'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Pause it' }));
    });
    const rent = store.getState().data.bills.find((bill) => bill.name === 'Sample Rent');
    expect(rent).toMatchObject({ paused: true, pausedReason: 'someone else pays' });
    expect(listNames()).toContain('Sample Rent');
    expect(screen.getByText('Paused: someone else pays')).toBeTruthy();
    expect(computeCycle(store.getState().data, cycle, TODAY).billsCents).toBeLessThan(before);

    fireEvent.click(screen.getByRole('button', { name: /^More for Sample Rent/ }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    });
    expect(store.getState().data.bills.find((bill) => bill.name === 'Sample Rent')?.paused).toBeUndefined();
    expect(computeCycle(store.getState().data, cycle, TODAY).billsCents).toBe(before);
  });

  it('delete asks in an in-flow sheet (never a browser dialog) and removes the bill and its marks', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const store = await open();
    const target = store.getState().data.bills.find((bill) => bill.name === 'Sample Electric');
    expect(target).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^More for Sample Electric/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete Sample Electric?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(store.getState().data.bills.some((bill) => bill.id === target?.id)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete Sample Electric' }));
    });
    const data = store.getState().data;
    expect(data.bills.some((bill) => bill.id === target?.id)).toBe(false);
    expect(data.records.some((record) => record.templateId === target?.id && record.kind === 'bill')).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('shows a first-run prompt when there is nothing yet', async () => {
    window.history.replaceState(null, '', '/bills');
    const empty = { ...makeSampleData(TODAY, 'basic'), bills: [], paychecks: [], records: [] };
    const store = createFinanceStore({ repository: createMemoryRepository(empty), today: TODAY, sampleData: makeSampleData });
    render(<App store={store} />);
    expect(await screen.findByText('Nothing here yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add your first one' })).toBeTruthy();
  });
});

describe('Bills screen look and notes', () => {
  it('shows the icon badge in the bill colour and a notes line, and a bill without them shows neither', async () => {
    window.history.replaceState(null, '', '/bills');
    const seed = makeSampleData(TODAY, 'busy');
    const [first, second] = seed.bills;
    if (!first || !second) throw new Error('sample has bills');
    const data = { ...seed, bills: [{ ...first, icon: 'phone', color: 'teal', notes: 'Sample autopay note' }, second] };
    const store = createFinanceStore({ repository: createMemoryRepository(data), today: TODAY, sampleData: makeSampleData });
    render(<App store={store} />);
    await screen.findByRole('heading', { name: 'Bills', level: 1 });
    await screen.findByText(/in all$/);
    const row = screen.getByRole('link', { name: new RegExp(`^Edit ${first.name}\\.`) });
    expect(row.querySelector('.bill-badge')).toBeTruthy();
    expect((row.querySelector('.bill-badge') as HTMLElement).style.getPropertyValue('--badge')).toBe('var(--cal-teal)');
    expect(row.textContent).toContain('Sample autopay note');
    const plain = screen.getByRole('link', { name: new RegExp(`^Edit ${second.name}\\.`) });
    expect(plain.querySelector('.bill-badge')).toBeNull();
    expect(plain.querySelector('.bl-notes')).toBeNull();
  });
});
