import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

const TODAY = '2027-01-18';

async function open(path = '/spending') {
  window.history.replaceState(null, '', path);
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'basic')), today: TODAY, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { level: 1 });
  await screen.findAllByRole('heading', { level: 2 });
  return store;
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Everyday spending screen', () => {
  it('is reached from the Cycle group and goes back to the Cycle', async () => {
    await open('/');
    const link = await screen.findByRole('link', { name: 'Log spending or set an allowance' });
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Quick log' })).toBeTruthy();
    expect(window.location.pathname).toBe('/spending');
    // One back link only: the header one (the old in-page "Back to the cycle" duplicated it).
    expect(screen.queryByRole('link', { name: /^Back to the cycle$/i })).toBeNull();
    expect(screen.getAllByRole('link', { name: /^Back to /i })).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Back to Cycle' }));
    expect(window.location.pathname).toBe('/');
  });

  it('sets a daily allowance, then shows what is left today and against the cycle', async () => {
    const store = await open();
    expect(screen.getByText('Turn on a daily allowance below to see what is left each day.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Use a daily allowance'));
    type('Per day', '30');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save allowance' }));
    });
    expect(store.getState().data.settings).toMatchObject({ allowanceEnabled: true, allowanceCents: 3000 });
    expect(screen.getByTestId('sp-today-left').textContent).toContain('$30.00');

    type('Amount', '12.50');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log spending' }));
    });
    expect(screen.getByTestId('sp-today-left').textContent).toContain('$17.50');
    expect(screen.getByTestId('sp-cycle-status').textContent).toMatch(/under the allowance/);
  });

  it('logs an amount with a category and note as integer cents, and clears the form', async () => {
    const store = await open();
    type('Amount', '12.5');
    type('Category', 'Groceries');
    type('Note', 'Sample market');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log spending' }));
    });
    const log = store.getState().data.spendLog;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ date: TODAY, amountCents: 1250, category: 'Groceries', note: 'Sample market' });
    expect(Number.isInteger(log[0]?.amountCents)).toBe(true);
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    expect(await screen.findByText('Logged $12.50 for Jan 18.')).toBeTruthy();
    const list = screen.getByRole('heading', { name: 'Logged this cycle' }).closest('section') as HTMLElement;
    expect(within(list).getByText('Sample market')).toBeTruthy();
  });

  it('a category chip fills the category field', async () => {
    await open();
    const chips = within(screen.getByRole('group', { name: 'Categories' })).getAllByRole('button');
    expect(chips.length).toBeGreaterThan(0);
    fireEvent.click(chips[0] as HTMLElement);
    expect((screen.getByLabelText('Category') as HTMLInputElement).value).toBe(chips[0]?.textContent);
    expect(chips[0]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('says a problem in a plain in-flow sentence and logs nothing', async () => {
    const store = await open();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log spending' }));
    });
    expect(screen.getByText('Enter the amount like 12.50.')).toBeTruthy();
    expect(store.getState().data.spendLog).toHaveLength(0);
  });

  it('refuses a day before this cycle (the list only shows this cycle) and logs nothing', async () => {
    const store = await open();
    const day = screen.getByLabelText('Day') as HTMLInputElement;
    expect(day.min).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    type('Amount', '8');
    type('Day', '2026-12-01');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log spending' }));
    });
    expect(screen.getByText(/Pick a day in this cycle/)).toBeTruthy();
    expect(store.getState().data.spendLog).toHaveLength(0);
  });

  it('deletes an entry and Undo puts it back', async () => {
    const store = await open();
    type('Amount', '8');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log spending' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Delete Everyday spending, \$8\.00/ }));
    });
    expect(store.getState().data.spendLog).toHaveLength(0);
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    });
    expect(store.getState().data.spendLog).toHaveLength(1);
  });

  it('keeps hint text out of every label', async () => {
    await open();
    expect(document.querySelectorAll('label .field-hint').length).toBe(0);
  });

  it('logged spending is never counted as a bill on the Cycle', async () => {
    const store = await open();
    const before = store.getState().data.bills.length;
    type('Amount', '20');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log spending' }));
    });
    expect(store.getState().data.bills.length).toBe(before);
    expect(screen.getByText('Logged spending is never counted as a bill.')).toBeTruthy();
  });
});
