import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);

const TODAY = '2027-01-18';

async function open(path: string) {
  window.history.replaceState(null, '', path);
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'busy')), today: TODAY, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { level: 2, name: /./ });
  return store;
}

const next = (label = 'Next') => fireEvent.click(screen.getByRole('button', { name: label }));
// Labels also hold their hint text, so a string means "starts with".
const starts = (label: string | RegExp): RegExp => (typeof label === 'string' ? new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) : label);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(starts(label)), { target: { value } });

describe('Add a bill', () => {
  it('goes step by step to a review screen, lets you change an answer, then saves cents', async () => {
    const store = await open('/bills/new');
    expect(screen.getByText(/^Step 1 of /)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/^A bill/));
    next();
    // a plain sentence in the in-flow notice (no red text), and the step does not move on
    next();
    expect(screen.getByText('Give it a name so you can find it later.')).toBeTruthy();
    type('Name', 'Sample Phone Plan');
    next();
    next(); // type: Fixed
    type('Amount in dollars', '45.5');
    next();
    next(); // repeats: monthly
    type('Next due date', '2027-02-05');
    next();
    next(); // dates
    next(); // account
    // look: an icon and a color are optional; pick both
    expect(screen.getByRole('heading', { name: 'Pick an icon and a color' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }));
    expect(screen.getByRole('button', { name: 'Phone' }).getAttribute('aria-pressed')).toBe('true');
    next();
    next(); // category
    next(); // options
    expect(screen.getByRole('heading', { name: 'Any notes?' })).toBeTruthy();
    type('Notes', 'Sample note: autopay from checking');
    next();
    expect(screen.getByRole('heading', { name: 'Review before you save' })).toBeTruthy();
    expect(screen.getByText('Teal')).toBeTruthy();
    expect(screen.getByText('Sample note: autopay from checking')).toBeTruthy();
    expect(screen.getByText('$45.50')).toBeTruthy();
    expect(screen.getByText('Monthly on the 5th')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Change amount' }));
    type('Amount in dollars', '50');
    next('Back to review');
    expect(screen.getByText('$50.00')).toBeTruthy();

    await act(async () => {
      next('Save bill');
    });
    const saved = store.getState().data.bills.find((bill) => bill.name === 'Sample Phone Plan');
    expect(saved).toMatchObject({ amountCents: 5000, billType: 'fixed', icon: 'phone', color: 'teal', notes: 'Sample note: autopay from checking' });
    expect(window.location.pathname).toBe('/bills');
    expect(await screen.findByText('Added Sample Phone Plan.')).toBeTruthy();
  });

  it('a payoff bill adds a loan with only its last four digits', async () => {
    const store = await open('/bills/new');
    next();
    type('Name', 'Sample Car Note');
    next();
    fireEvent.click(screen.getByLabelText(/^Payoff/));
    next();
    type('Amount in dollars', '350');
    next();
    next();
    type('Next due date', '2027-02-20');
    next();
    next();
    next();
    next();
    next();
    next();
    next();
    next();
    // payoff step: nothing picked yet
    next();
    expect(screen.getByText('Pick the loan or card this pays down, or add a new one.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Loan or card this pays down'), { target: { value: 'new' } });
    type('Loan nickname', 'Sample Loan');
    type(/^Last 4/, '12345678');
    type('Balance left, in dollars', '9000');
    next();
    expect(screen.getByText(/Never the full number/)).toBeTruthy();
    type(/^Last 4/, '1234');
    type(/^Interest rate/, '6.5');
    next();
    await act(async () => {
      next('Save bill');
    });
    const data = store.getState().data;
    const bill = data.bills.find((candidate) => candidate.name === 'Sample Car Note');
    const loan = data.accounts.find((account) => account.nickname === 'Sample Loan');
    expect(loan).toMatchObject({ type: 'loan', last4: '1234', balanceCents: 900000 });
    expect(bill).toMatchObject({ billType: 'payoff', paysAccountId: loan?.id, apr: 6.5, amountCents: 35000 });
    expect(JSON.stringify(data)).not.toMatch(/12345678/);
  });

  it('adds a paycheck with its own steps', async () => {
    const store = await open('/bills/new');
    fireEvent.click(screen.getByLabelText(/^A paycheck/));
    next();
    type('Name', 'Sample Extra Pay');
    next();
    type('Amount in dollars', '500');
    next();
    next(); // repeats: weekly default or first option
    expect(screen.getByRole('heading', { name: 'When is it due?' })).toBeTruthy();
    next();
    next(); // dates
    next(); // account
    expect(screen.getByRole('heading', { name: 'Pick an icon and a color' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Internet' }));
    fireEvent.click(screen.getByRole('button', { name: 'Green' }));
    next(); // look
    next(); // paycheck details
    expect(screen.getByRole('heading', { name: 'Review before you save' })).toBeTruthy();
    await act(async () => {
      next('Save paycheck');
    });
    const paycheck = store.getState().data.paychecks.find((candidate) => candidate.name === 'Sample Extra Pay');
    expect(paycheck?.amountCents).toBe(50000);
    expect(paycheck).toMatchObject({ icon: 'wifi', color: 'green' });
  });

  it('keeps hint text out of every label, so a control is named by its label alone', async () => {
    await open('/bills/new');
    expect(screen.getByRole('radio', { name: 'A bill' })).toBeTruthy();
    next();
    type('Name', 'Sample Hint Check');
    const seen: string[] = [];
    for (let step = 0; step < 12 && screen.queryByRole('heading', { name: 'Review before you save' }) === null; step += 1) {
      expect(document.querySelectorAll('label .field-hint, label .field-help').length).toBe(0);
      seen.push(screen.getByRole('heading', { level: 2 }).textContent ?? '');
      const amount = screen.queryByLabelText(/^Amount in dollars/);
      if (amount) fireEvent.change(amount, { target: { value: '10' } });
      const due = screen.queryByLabelText(/^Next due date/);
      if (due) fireEvent.change(due, { target: { value: '2027-02-05' } });
      next();
    }
    expect(seen.length).toBeGreaterThan(5);
  });

  it('clears a leftover notice from the screen before', async () => {
    window.history.replaceState(null, '', '/bills/new');
    const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'busy')), today: TODAY, sampleData: makeSampleData });
    store.showNotice('info', 'Sample Rent paused (cancelled). It is left out of every total.');
    render(<App store={store} />);
    await screen.findByText(/^Step 1 of /);
    expect(screen.queryByText(/Sample Rent paused/)).toBeNull();
  });
});

describe('Edit a bill', () => {
  it('opens on the review screen and saves a change', async () => {
    const store = await open('/bills');
    const target = store.getState().data.bills.find((bill) => bill.name === 'Sample Electric');
    if (!target) throw new Error('sample has Sample Electric');
    window.history.pushState(null, '', `/bills/${target.id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Review before you save' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change amount' }));
    type('Amount in dollars', '130.25');
    next('Back to review');
    await act(async () => {
      next('Save changes');
    });
    expect(store.getState().data.bills.find((bill) => bill.id === target.id)?.amountCents).toBe(13025);
  });

  // Review round 7: an ended bill showed its stored first date (long past) as "Next date".
  it('an ended bill shows when it ended, never a past date called next', async () => {
    const sample = makeSampleData(TODAY, 'busy');
    const ended = {
      id: 'bill-fake-ended-screen', name: 'Sample Ended Plan', amountCents: 10000, billType: 'fixed_term' as const,
      schedule: { repeats: 'monthly' as const, anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2026-11-30' },
    };
    window.history.replaceState(null, '', `/bills/${ended.id}`);
    const store = createFinanceStore({ repository: createMemoryRepository({ ...sample, bills: [...sample.bills, ended] }), today: TODAY, sampleData: makeSampleData });
    render(<App store={store} />);
    expect(await screen.findByRole('heading', { name: 'Review before you save' })).toBeTruthy();
    expect(screen.getByText('Ended Mon Nov 30, 2026')).toBeTruthy();
    expect(screen.queryByText(/Sep 17, 2026/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change next date' }));
    // The form keeps the stored date (nothing saved changes) but does not call it the next one.
    expect(screen.queryByLabelText(/^Next due date/)).toBeNull();
    expect((screen.getByLabelText(/^A due date it counts from/) as HTMLInputElement).value).toBe('2026-09-17');
    expect(screen.getByText('This bill ended Mon Nov 30, 2026, so it has no next due date. A later end date starts it again from today.')).toBeTruthy();
  });

  it('says so when the bill is gone', async () => {
    await open('/bills/nope-not-here');
    expect(await screen.findByText('That bill or paycheck is not here any more.')).toBeTruthy();
  });

  it('keeps both an icon and a color picked back to back, before the screen redraws', async () => {
    const store = await open('/bills/new');
    const bill = store.getState().data.bills[0];
    if (!bill) throw new Error('sample data has no bill');
    cleanup();
    window.history.replaceState(null, '', `/bills/${encodeURIComponent(bill.id)}`);
    render(<App store={store} />);
    await screen.findByRole('heading', { name: 'Review before you save' });
    fireEvent.click(screen.getByRole('button', { name: 'Change icon' }));
    const phone = screen.getByRole('button', { name: 'Phone' });
    const teal = screen.getByRole('button', { name: 'Teal' });
    // One act: React does not render between the two clicks, so each change meets the draft the other left.
    act(() => {
      phone.click();
      teal.click();
    });
    expect(screen.getByRole('button', { name: 'Phone' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Teal' }).getAttribute('aria-pressed')).toBe('true');
  });
});
