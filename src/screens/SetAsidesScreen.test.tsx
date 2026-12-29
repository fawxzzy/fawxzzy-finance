import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { computeCycle, cycleContaining, formatCents, makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
});

const TODAY = '2027-01-18';
async function open(preset: 'basic' | 'busy' = 'basic') {
  window.history.replaceState(null, '', '/setasides');
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, preset)), today: TODAY, sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Set-asides', level: 1 });
  await screen.findByRole('heading', { name: 'Your set-asides' });
  return store;
}
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const total = () => screen.getByTestId('setaside-total').textContent;
const cycleTotal = (store: Awaited<ReturnType<typeof open>>) => {
  const { data, today } = store.getState();
  return formatCents(computeCycle(data, cycleContaining(data, today), today).setAsideCents);
};

describe('Set-asides: list', () => {
  it('lists each set-aside with its route, amount and an Off tag, and the total comes from the domain', async () => {
    const store = await open('busy');
    const row = screen.getByRole('button', { name: 'Edit Sample Groceries' });
    expect(within(row).getByText('Sample Paycheck (from Sample Checking) to Sample Groceries Fund')).toBeTruthy();
    expect(within(row).getByText('$200.00')).toBeTruthy();
    expect(total()).toBe(`Set aside${cycleTotal(store)}`);
    expect(cycleTotal(store)).toBe('$250.00');
  });
  it('says when there are none', async () => {
    window.history.replaceState(null, '', '/setasides');
    const empty = createMemoryRepository({ ...makeSampleData(TODAY), setAsides: [] });
    render(<App store={createFinanceStore({ repository: empty, today: TODAY })} />);
    await screen.findByText(/No set-asides yet/);
    expect(total()).toBe('Set aside$0.00');
  });
});

describe('Set-asides: add', () => {
  it('adds one, lists it, and the cycle total follows through the domain', async () => {
    const store = await open();
    const before = store.getState().data.setAsides.length;
    await click(screen.getByRole('button', { name: 'Add a set-aside' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Add set-aside' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/name/);
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Food and gas' } });
    await click(within(dialog).getByRole('button', { name: 'Add set-aside' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/amount/);
    fireEvent.change(within(dialog).getByLabelText('Amount each payday'), { target: { value: '75.50' } });
    await click(within(dialog).getByRole('button', { name: 'Add set-aside' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/Pick the account/);
    fireEvent.change(within(dialog).getByLabelText('Moves to'), { target: { value: 'sample-savings' } });
    await click(within(dialog).getByRole('button', { name: 'Add set-aside' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const list = store.getState().data.setAsides;
    expect(list).toHaveLength(before + 1);
    expect(list.at(-1)).toMatchObject({ name: 'Food and gas', amountCents: 7550, enabled: true, toAccountId: 'sample-savings' });
    expect(screen.getByRole('status').textContent).toMatch(/Food and gas added/);
    expect(screen.getByRole('button', { name: 'Edit Food and gas' })).toBeTruthy();
    expect(total()).toBe(`Set aside${cycleTotal(store)}`);
    expect(cycleTotal(store)).toBe('$275.50');
  });
  it('points to Accounts when there is no account to move money to', async () => {
    window.history.replaceState(null, '', '/setasides');
    const repo = createMemoryRepository({ ...makeSampleData(TODAY), accounts: [], setAsides: [] });
    render(<App store={createFinanceStore({ repository: repo, today: TODAY })} />);
    await click(await screen.findByRole('button', { name: 'Add a set-aside' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Add an account first' }).getAttribute('href')).toBe('/accounts');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'X' } });
    fireEvent.change(within(dialog).getByLabelText('Amount each payday'), { target: { value: '5' } });
    await click(within(dialog).getByRole('button', { name: 'Add set-aside' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/Add an account first/);
  });
});

describe('Set-asides: edit', () => {
  it('edits name, amount and destination in place', async () => {
    const store = await open();
    const original = store.getState().data.setAsides[0] as NonNullable<ReturnType<typeof store.getState>['data']['setAsides'][0]>;
    await click(screen.getByRole('button', { name: `Edit ${original.name}` }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Amount each payday') as HTMLInputElement).value).toBe('200.00');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Groceries and gas' } });
    fireEvent.change(within(dialog).getByLabelText('Amount each payday'), { target: { value: '250' } });
    fireEvent.change(within(dialog).getByLabelText('Moves to'), { target: { value: 'sample-savings' } });
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const list = store.getState().data.setAsides;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: original.id, name: 'Groceries and gas', amountCents: 25000, toAccountId: 'sample-savings', fromAccountId: 'sample-checking' });
    expect(total()).toBe(`Set aside${cycleTotal(store)}`);
    expect(cycleTotal(store)).toBe('$250.00');
  });
  it('turning one Off keeps it listed, tags it, and takes it out of the total', async () => {
    const store = await open();
    await click(screen.getByRole('button', { name: 'Edit Sample Groceries' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('checkbox', { name: /On/ }));
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(store.getState().data.setAsides[0]?.enabled).toBe(false);
    const row = screen.getByRole('button', { name: 'Edit Sample Groceries' });
    expect(within(row).getByText('Off')).toBeTruthy();
    expect(cycleTotal(store)).toBe('$0.00');
    expect(total()).toBe('Set aside$0.00');
  });
  it('refuses a bad edit without changing anything', async () => {
    const store = await open();
    const before = store.getState().data.setAsides[0];
    await click(screen.getByRole('button', { name: 'Edit Sample Groceries' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Amount each payday'), { target: { value: '0' } });
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/more than zero/);
    expect(store.getState().data.setAsides[0]).toEqual(before);
  });
  it('removes after a confirm, and Keep it backs out', async () => {
    const store = await open();
    await click(screen.getByRole('button', { name: 'Edit Sample Groceries' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Remove set-aside' }));
    await click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(store.getState().data.setAsides).toHaveLength(1);
    await click(within(dialog).getByRole('button', { name: 'Remove set-aside' }));
    await click(within(dialog).getByRole('button', { name: 'Yes, remove it' }));
    expect(store.getState().data.setAsides).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toMatch(/Sample Groceries removed/);
    expect(screen.getByText(/No set-asides yet/)).toBeTruthy();
  });
  it('tags a set-aside whose paycheck was removed', async () => {
    const store = await open();
    const original = store.getState().data.setAsides[0] as NonNullable<ReturnType<typeof store.getState>['data']['setAsides'][0]>;
    await act(async () => {
      await store.upsert('setAsides', { ...original, fromPaycheckId: 'gone' });
    });
    expect(within(screen.getByRole('button', { name: 'Edit Sample Groceries' })).getByText('No paycheck')).toBeTruthy();
  });
});

describe('reaching the screen', () => {
  it('Settings links here', async () => {
    window.history.replaceState(null, '', '/settings');
    const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'basic')), today: TODAY, sampleData: makeSampleData });
    render(<App store={store} />);
    await click(await screen.findByRole('link', { name: /Set-asides/ }));
    expect(await screen.findByRole('heading', { name: 'Set-asides', level: 1 })).toBeTruthy();
    expect(window.location.pathname).toBe('/setasides');
  });
});

describe('Set-asides: icon and color', () => {
  it('keeps both when an icon is tapped and a color straight after, saves them, and draws the badge in the list', async () => {
    const store = await open();
    await click(screen.getByRole('button', { name: 'Edit Sample Groceries' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Shopping' }));
    await click(within(dialog).getByRole('button', { name: 'Teal' }));
    expect(within(dialog).getByRole('button', { name: 'Shopping' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(dialog).getByRole('button', { name: 'Teal' }).getAttribute('aria-pressed')).toBe('true');
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(store.getState().data.setAsides[0]).toMatchObject({ icon: 'cart', color: 'teal' });
    const row = screen.getByRole('button', { name: 'Edit Sample Groceries' });
    expect(row.querySelector('.bill-badge svg')).toBeTruthy();
  });
  it('a set-aside saved before icons existed still opens, lists with no badge and saves without them', async () => {
    const store = await open();
    expect(store.getState().data.setAsides[0]).not.toHaveProperty('icon');
    const row = screen.getByRole('button', { name: 'Edit Sample Groceries' });
    expect(row.querySelector('.bill-badge')).toBeNull();
    await click(row);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Shopping' }).getAttribute('aria-pressed')).toBe('false');
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(store.getState().data.setAsides[0]).not.toHaveProperty('icon');
    expect(store.getState().data.setAsides[0]).not.toHaveProperty('color');
  });
});
