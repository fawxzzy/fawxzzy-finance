import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { cycleContaining, estimatePayoff, formatCents, makeSampleData, projectAccounts, type SamplePreset } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
});

const TODAY = '2027-01-18';
async function open(preset: SamplePreset = 'basic', path = '/accounts') {
  window.history.replaceState(null, '', path);
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, preset)), today: TODAY, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Accounts', level: 1 });
  await screen.findByRole('heading', { name: 'Balances' });
  return store;
}
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

describe('Accounts: balances and projection', () => {
  it('shows each account with the domain projection for this cycle', async () => {
    const store = await open('cards-and-loans');
    const { data, today } = store.getState();
    for (const projection of projectAccounts(data, cycleContaining(data, today), today)) {
      const row = screen.getByRole('button', { name: new RegExp(`^${projection.nickname},`) });
      expect(within(row).getByText(formatCents(projection.projectedCents))).toBeTruthy();
    }
    expect(screen.getByText(/through Jan 28/)).toBeTruthy();
    // A card shows what is owed, and a balance more than 30 days old says so.
    expect(screen.getByRole('button', { name: /^Sample Visa, Owed \$800\.00/ })).toBeTruthy();
    const carLoan = screen.getByRole('button', { name: /^Sample Car Loan,/ });
    expect(within(carLoan).getByText('Old balance')).toBeTruthy();
  });

  it('types a balance for an account that has none, saves it, and shows the projection', async () => {
    const store = await open();
    await click(screen.getByRole('button', { name: 'Add an account' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nickname'), { target: { value: 'Test cash' } });
    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'cash' } });
    await click(within(dialog).getByRole('button', { name: 'Add account' }));
    const row = screen.getByRole('button', { name: /^Test cash, No balance typed in yet/ });
    expect(within(row).getByText('Add a balance')).toBeTruthy();

    await click(row);
    dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Save balance' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/Type the balance/);
    fireEvent.change(within(dialog).getByLabelText(/^Balance/), { target: { value: '$1,250.40' } });
    fireEvent.change(within(dialog).getByLabelText('As of'), { target: { value: '2027-01-16' } });
    await click(within(dialog).getByRole('button', { name: 'Save balance' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const saved = store.getState().data.accounts.find((account) => account.nickname === 'Test cash');
    expect(saved).toMatchObject({ balanceCents: 125040, balanceAsOf: '2027-01-16', type: 'cash' });
    expect(screen.getByRole('status').textContent).toMatch(/Test cash balance saved/);
    expect(screen.getByRole('button', { name: /^Test cash, \$1,250\.40 on Jan 16/ })).toBeTruthy();
  });

  it('refuses a future date and a bad amount with an in-flow notice, and changes nothing', async () => {
    const store = await open();
    const first = store.getState().data.accounts[0] as NonNullable<ReturnType<typeof store.getState>['data']['accounts'][0]>;
    await click(screen.getByRole('button', { name: new RegExp(`^${first.nickname},`) }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('As of'), { target: { value: '2027-02-01' } });
    await click(within(dialog).getByRole('button', { name: 'Save balance' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/future/);
    fireEvent.change(within(dialog).getByLabelText('As of'), { target: { value: TODAY } });
    fireEvent.change(within(dialog).getByLabelText(/^Balance/), { target: { value: 'lots' } });
    await click(within(dialog).getByRole('button', { name: 'Save balance' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/Type the balance/);
    expect(store.getState().data.accounts[0]).toEqual(first);
  });

  it('clears a balance and edits the name through the same account sheet as Settings', async () => {
    const store = await open();
    const first = store.getState().data.accounts[0] as NonNullable<ReturnType<typeof store.getState>['data']['accounts'][0]>;
    await click(screen.getByRole('button', { name: new RegExp(`^${first.nickname},`) }));
    let dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Edit name, type or digits' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Edit account')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Nickname'), { target: { value: 'Renamed' } });
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const renamed = store.getState().data.accounts[0];
    expect(renamed?.nickname).toBe('Renamed');
    expect(renamed?.balanceCents).toBe(first.balanceCents);

    await click(screen.getByRole('button', { name: /^Renamed,/ }));
    dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Clear balance' }));
    expect(store.getState().data.accounts[0]?.balanceCents).toBeUndefined();
    expect(store.getState().data.accounts[0]?.balanceAsOf).toBeUndefined();
    expect(screen.getByRole('status').textContent).toMatch(/balance cleared/);
  });

  it('says so when there are no accounts at all', async () => {
    window.history.replaceState(null, '', '/accounts');
    const empty = createMemoryRepository({ ...makeSampleData(TODAY), accounts: [], bills: [], paychecks: [], setAsides: [] });
    render(<App store={createFinanceStore({ repository: empty, today: TODAY })} />);
    await screen.findByText(/No accounts yet/);
    expect(screen.getByText(/No paychecks yet/)).toBeTruthy();
    expect(screen.getByText(/No bill pays down an account yet/)).toBeTruthy();
  });
});

describe('Accounts: paycheck split', () => {
  it('lists the parts the domain splits the paycheck into, and they add up to the paycheck', async () => {
    await open();
    const section = screen.getByRole('heading', { name: 'Paycheck split' }).closest('section') as HTMLElement;
    expect(within(section).getByText('Sample Paycheck')).toBeTruthy();
    expect(within(section).getByText('Sample Groceries to Sample Groceries Fund')).toBeTruthy();
    expect(within(section).getByText('What is left to Sample Checking')).toBeTruthy();
    expect(within(section).getByText('$200.00')).toBeTruthy();
    expect(within(section).getByText('$1,800.00')).toBeTruthy();
    expect(within(section).getByText(/Fri Jan 15 · \$2,000\.00/)).toBeTruthy();
  });

  it('turns on cover-bills and picks where the rest goes; the list follows', async () => {
    const store = await open();
    await click(screen.getByRole('button', { name: 'Edit Sample Paycheck split' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('checkbox'));
    fireEvent.change(within(dialog).getByLabelText('What is left goes to'), { target: { value: 'sample-savings' } });
    await click(within(dialog).getByRole('button', { name: 'Save split' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.getState().data.paychecks[0]).toMatchObject({ coverBills: true, remainderAccountId: 'sample-savings' });
    const section = screen.getByRole('heading', { name: 'Paycheck split' }).closest('section') as HTMLElement;
    expect(within(section).getByText(/Covers this cycle’s bills to Sample Checking/)).toBeTruthy();
    expect(within(section).getByText(/What is left to Sample Savings/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Sample Paycheck split saved/);
  });

  it('will not cover bills without a deposit account', async () => {
    const store = await open();
    const paycheck = store.getState().data.paychecks[0] as NonNullable<ReturnType<typeof store.getState>['data']['paychecks'][0]>;
    const { depositAccountId: _deposit, ...rest } = paycheck;
    await act(async () => {
      await store.upsert('paychecks', rest);
    });
    await click(screen.getByRole('button', { name: 'Edit Sample Paycheck split' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('checkbox'));
    await click(within(dialog).getByRole('button', { name: 'Save split' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/deposit account/);
    expect(store.getState().data.paychecks[0]?.coverBills).toBeUndefined();
  });
});

describe('Accounts: payoff', () => {
  it('shows balance left and the domain payoff estimate for each bill that pays an account', async () => {
    const store = await open('cards-and-loans');
    const { data, today } = store.getState();
    const section = screen.getByRole('heading', { name: 'Payoff' }).closest('section') as HTMLElement;
    for (const bill of data.bills.filter((candidate) => candidate.paysAccountId)) {
      expect(within(section).getByText(new RegExp(`Paid by ${bill.name}`))).toBeTruthy();
    }
    const car = data.bills.find((bill) => bill.id === 'sample-car-loan-payment') as NonNullable<(typeof data.bills)[0]>;
    const estimate = estimatePayoff(data, car, today);
    expect(estimate.kind).toBe('date');
    expect(within(section).getAllByText(/^Paid off around/).length).toBeGreaterThan(0);
    expect(within(section).getByText(/6\.5% a year/)).toBeTruthy();
    expect(within(section).getByText(/No interest rate set/)).toBeTruthy();
  });
  it('links to the bill to change its rate', async () => {
    await open('cards-and-loans');
    const link = screen.getByRole('link', { name: 'Edit Sample Car Loan Payment' });
    expect(link.getAttribute('href')).toBe('/bills/sample-car-loan-payment');
  });
});

describe('reaching the screen', () => {
  it('Settings links to Accounts and Set-asides, and the title, back link and tab follow', async () => {
    window.history.replaceState(null, '', '/settings?nav=tabs');
    const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'basic')), today: TODAY, sampleData: makeSampleData });
    render(<App store={store} />);
    await screen.findByRole('heading', { name: 'Money plan' });
    await click(screen.getByRole('link', { name: /Accounts and balances/ }));
    expect(await screen.findByRole('heading', { name: 'Accounts', level: 1 })).toBeTruthy();
    expect(window.location.pathname).toBe('/accounts');
    expect(screen.getByRole('link', { name: 'Back to Settings' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Settings$/ }).getAttribute('aria-current')).toBe('page');
  });
});

describe('Accounts: icon and color in the paycheck split', () => {
  it('draws a badge beside a styled paycheck and a styled set-aside part, and none beside plain ones', async () => {
    const store = await open();
    const section = () => screen.getByRole('heading', { name: 'Paycheck split' }).closest('section') as HTMLElement;
    expect(section().querySelectorAll('.bill-badge')).toHaveLength(0);
    const data = store.getState().data;
    await act(async () => {
      await store.upsert('paychecks', { ...(data.paychecks[0] as NonNullable<(typeof data.paychecks)[0]>), icon: 'bolt' });
      await store.upsert('setAsides', { ...(data.setAsides[0] as NonNullable<(typeof data.setAsides)[0]>), icon: 'cart', color: 'teal' });
    });
    expect(section().querySelectorAll('.bill-badge svg')).toHaveLength(2);
    const remainder = within(section()).getByText('What is left to Sample Checking');
    expect(remainder.querySelector('.bill-badge')).toBeNull();
  });
});
