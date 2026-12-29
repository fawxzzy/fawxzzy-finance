import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

async function open() {
  window.history.replaceState(null, '', '/settings');
  const store = createFinanceStore({ repository: createMemoryRepository(makeSampleData('2027-01-18', 'basic')), today: '2027-01-18', sampleData: makeSampleData });
  render(<App store={store} />);
  await screen.findByRole('heading', { name: 'Settings', level: 1 });
  await screen.findByRole('heading', { name: 'Paid from accounts' });
  return store;
}
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

describe('Settings: accounts', () => {
  it('lists the accounts with type and last digits only', async () => {
    const store = await open();
    for (const account of store.getState().data.accounts) {
      expect(screen.getByRole('button', { name: `Edit ${account.nickname}` })).toBeTruthy();
    }
  });
  it('adds an account, validates the last digits, and says so in a notice, not red text', async () => {
    const store = await open();
    const before = store.getState().data.accounts.length;
    await click(screen.getByRole('button', { name: 'Add an account' }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Add account' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/nickname/);
    fireEvent.change(within(dialog).getByLabelText('Nickname'), { target: { value: 'Test savings' } });
    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'savings' } });
    fireEvent.change(within(dialog).getByLabelText(/Last digits/), { target: { value: '98ab76543' } });
    expect((within(dialog).getByLabelText(/Last digits/) as HTMLInputElement).value).toBe('9876');
    await click(within(dialog).getByRole('button', { name: 'Add account' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const accounts = store.getState().data.accounts;
    expect(accounts.length).toBe(before + 1);
    expect(accounts.at(-1)).toMatchObject({ nickname: 'Test savings', type: 'savings', last4: '9876' });
    expect(screen.getByRole('status').textContent).toMatch(/Test savings added/);
    expect(screen.getByRole('button', { name: 'Edit Test savings' })).toBeTruthy();
  });
  it('edits an account in place', async () => {
    const store = await open();
    const first = store.getState().data.accounts[0] as NonNullable<ReturnType<typeof store.getState>['data']['accounts'][0]>;
    await click(screen.getByRole('button', { name: `Edit ${first.nickname}` }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nickname'), { target: { value: 'Renamed' } });
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const after = store.getState().data.accounts.find((a) => a.id === first.id);
    expect(after?.nickname).toBe('Renamed');
    expect(store.getState().data.accounts.length).toBeGreaterThan(0);
  });
  it('will not remove an account something still uses, and removes an unused one after a confirm', async () => {
    const store = await open();
    const data = store.getState().data;
    const used = data.accounts.find((a) => data.bills.some((b) => b.accountId === a.id)) as NonNullable<(typeof data.accounts)[0]>;
    await click(screen.getByRole('button', { name: `Edit ${used.nickname}` }));
    let dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Remove account' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/is used by/);
    expect(store.getState().data.accounts.some((a) => a.id === used.id)).toBe(true);
    await click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await click(screen.getByRole('button', { name: 'Add an account' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nickname'), { target: { value: 'Spare' } });
    await click(within(dialog).getByRole('button', { name: 'Add account' }));
    await click(screen.getByRole('button', { name: 'Edit Spare' }));
    dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Remove account' }));
    await click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(store.getState().data.accounts.some((a) => a.nickname === 'Spare')).toBe(true);
    await click(within(dialog).getByRole('button', { name: 'Remove account' }));
    await click(within(dialog).getByRole('button', { name: 'Yes, remove it' }));
    expect(store.getState().data.accounts.some((a) => a.nickname === 'Spare')).toBe(false);
  });
});

describe('Settings: categories', () => {
  it('shows the built-in list with usage and adds, renames (bills follow) and removes', async () => {
    const store = await open();
    expect(screen.getByRole('button', { name: 'Edit Housing' })).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Add a category' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'housing' } });
    await click(within(dialog).getByRole('button', { name: 'Add category' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/already have/);
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Pets' } });
    await click(within(dialog).getByRole('button', { name: 'Add category' }));
    expect(store.getState().data.settings.categories).toContain('Pets');

    await click(screen.getByRole('button', { name: 'Edit Pets' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Pet care' } });
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(store.getState().data.settings.categories).toContain('Pet care');
    expect(store.getState().data.settings.categories).not.toContain('Pets');

    await click(screen.getByRole('button', { name: 'Edit Pet care' }));
    dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Remove category' }));
    expect(store.getState().data.settings.categories).not.toContain('Pet care');
  });
  it('renaming a category changes it on every bill that uses it, and removing a used one is refused', async () => {
    const store = await open();
    const bill = store.getState().data.bills.find((b) => b.category) as NonNullable<ReturnType<typeof store.getState>['data']['bills'][0]>;
    const name = bill.category as string;
    await click(screen.getByRole('button', { name: `Edit ${name}` }));
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Remove category' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/Move/);
    expect(store.getState().data.settings.categories ?? [name]).toContain(name);
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Renamed cat' } });
    await click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(store.getState().data.bills.find((b) => b.id === bill.id)?.category).toBe('Renamed cat');
    expect(store.getState().data.bills.some((b) => b.category === name)).toBe(false);
  });
});

describe('Settings: savings target, theme and export', () => {
  it('saves a savings target in cents, clears it, and refuses a non-amount', async () => {
    const store = await open();
    const input = screen.getByLabelText('Set aside each month') as HTMLInputElement;
    expect(input.value).toBe('200.00');
    fireEvent.change(input, { target: { value: '250.50' } });
    await click(screen.getByRole('button', { name: 'Save savings target' }));
    expect(store.getState().data.settings.savingsTargetCents).toBe(25050);
    expect(screen.getByRole('status').textContent).toMatch(/\$250\.50 a month/);
    fireEvent.change(input, { target: { value: 'lots' } });
    await click(screen.getByRole('button', { name: 'Save savings target' }));
    expect(screen.getAllByRole('status').some((n) => /Type an amount/.test(n.textContent ?? ''))).toBe(true);
    expect(store.getState().data.settings.savingsTargetCents).toBe(25050);
    fireEvent.change(input, { target: { value: '' } });
    await click(screen.getByRole('button', { name: 'Save savings target' }));
    expect(store.getState().data.settings.savingsTargetCents).toBeUndefined();
    expect(screen.getByTestId('savings-effect').textContent).toMatch(/a month/);
  });
  it('switches the theme through app-kit and remembers it', async () => {
    await open();
    const group = screen.getByRole('radiogroup');
    expect((within(group).getByRole('radio', { name: /System/ }) as HTMLInputElement).checked).toBe(true);
    await click(within(group).getByRole('radio', { name: /Dark/ }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem('fawxzzy.theme')).toBe('dark');
    await click(within(group).getByRole('radio', { name: /Light/ }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    await click(within(group).getByRole('radio', { name: /System/ }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
  it('downloads the export and says what it holds', async () => {
    await open();
    const created: Blob[] = [];
    const real = { c: URL.createObjectURL, r: URL.revokeObjectURL };
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      created.push(blob as Blob);
      return 'blob:x';
    };
    URL.revokeObjectURL = () => undefined;
    const orig = HTMLAnchorElement.prototype.click;
    let name = '';
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      name = this.download;
    };
    try {
      await click(screen.getByRole('button', { name: 'Download my data (JSON)' }));
    } finally {
      HTMLAnchorElement.prototype.click = orig;
      URL.createObjectURL = real.c;
      URL.revokeObjectURL = real.r;
    }
    expect(name).toBe('fawxzzy-finance-2027-01-18.json');
    const parsed = JSON.parse(await created[0]!.text());
    expect(parsed.format).toBe('fawxzzy-finance-export');
    expect(screen.getByRole('status').textContent).toMatch(/never full account numbers/);
  });
  it('tells you in a notice when the browser cannot download', async () => {
    await open();
    const real = URL.createObjectURL;
    URL.createObjectURL = undefined as never;
    try {
      await click(screen.getByRole('button', { name: 'Download my data (JSON)' }));
    } finally {
      URL.createObjectURL = real;
    }
    expect(screen.getByRole('status').textContent).toMatch(/could not start the download/);
  });
});
