// Test mode's account states: every state of Settings > Your account is reachable with no server and no token, and the
// made-up portal link is exactly what the real shared client builds. Rendered through the real App and Settings screen.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createFinanceFor } from '../account/fake-browser';
import { createFinanceAccountClient, SIGN_IN_PROBLEM } from '../account/boot';
import { readAccountConfig } from '../account/config';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';
import { TEST_ACCOUNT_STATES, TEST_PORTAL_URL, createTestAccount, parseAccountState, type TestAccountState } from './account-states';
import { createTestHooks } from './hooks';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
beforeEach(() => window.localStorage.clear());

const TODAY = '2027-01-18';
const newStore = () => createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'basic')), today: TODAY, sampleData: makeSampleData });

async function open(initial: TestAccountState) {
  const store = newStore();
  const account = createTestAccount(store, initial);
  window.history.replaceState(null, '', '/settings');
  render(<App store={store} account={account.get()} accountSource={account} />);
  await screen.findByRole('heading', { name: 'Paid from accounts' });
  return { store, account };
}
const section = () => screen.queryByRole('heading', { name: 'Your account' })?.closest('section') as HTMLElement | null ?? null;

describe('parseAccountState', () => {
  it('reads ?account= and falls back to local-only for anything else', () => {
    expect(parseAccountState('?test=1&account=offline')).toBe('offline');
    expect(parseAccountState('?test=1&account=nope')).toBe('local-only');
    expect(parseAccountState('')).toBe('local-only');
    for (const name of TEST_ACCOUNT_STATES) expect(parseAccountState(`?account=${name}`)).toBe(name);
  });
});

describe('the made-up portal link', () => {
  it('equals what the real shared client gives for Finance', () => {
    const config = readAccountConfig({ VITE_SUPABASE_URL: 'https://bxtcuhkotumitoqtrcej.supabase.co', VITE_SUPABASE_ANON_KEY: 'fake-anon-key' })!;
    expect(TEST_PORTAL_URL).toBe(createFinanceAccountClient(config, createFinanceFor().runtime).getPortalUrl('account'));
  });
});

describe('every account state renders in the real Settings screen', () => {
  it.each(TEST_ACCOUNT_STATES)('%s', async (state) => {
    await open(state);
    const box = section();
    if (state === 'local-only') {
      expect(box).toBeNull();
      return;
    }
    expect(box).not.toBeNull();
    const inBox = within(box!);
    if (state === 'signed-out' || state === 'sign-in-refused') {
      expect(inBox.getByTestId('sync-status').getAttribute('data-sync-state')).toBe('local-only');
      expect(inBox.getByRole('button', { name: 'Sign in with Fawxzzy account' })).toBeTruthy();
      if (state === 'sign-in-refused') await screen.findByText(SIGN_IN_PROBLEM.callback_rejected); // posted after the first paint
      else expect(screen.queryByText(SIGN_IN_PROBLEM.callback_rejected)).toBeNull();
      return;
    }
    expect(inBox.getByTestId('account-email').textContent).toContain('person@example.test');
    expect(inBox.getByRole('link', { name: 'Manage account' }).getAttribute('href')).toBe(TEST_PORTAL_URL);
    expect(inBox.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    const expected: Record<string, RegExp> = {
      'signed-in': /Synced (at|on)/,
      syncing: /Syncing with your account/,
      offline: /You are offline/,
      'sync-error': /did not answer the last request/,
      'import-offer': /Move to my account|Start fresh/,
      'import-offer-problem': /Could not finish moving/,
      'import-working': /Moving|Syncing/,
      'import-moved': /moved|Moved/,
    };
    expect(box!.textContent).toMatch(expected[state]!);
    expect(box!.querySelector('[style*="color"], .error, .text-red, .field-error')).toBeNull(); // no red inline text
  });
});

describe('moving between states', () => {
  it('sign in from signed-out lands signed in; sign out lands signed out; the switcher and the hook reach every state', async () => {
    const { account } = await open('signed-out');
    await act(async () => {
      fireEvent.click(within(section()!).getByRole('button', { name: 'Sign in with Fawxzzy account' }));
    });
    expect(account.state()).toBe('signed-in');
    await screen.findByTestId('account-email');
    await act(async () => {
      fireEvent.click(within(section()!).getByRole('button', { name: 'Sign out' }));
    });
    expect(account.state()).toBe('signed-out');
    await screen.findByRole('button', { name: 'Sign in with Fawxzzy account' });
    const hooks = createTestHooks(newStore(), account);
    for (const name of hooks.accountStates) {
      act(() => hooks.setAccount(name));
      expect(hooks.accountState()).toBe(name);
    }
  });

  it('moving the device data into the account runs to "moved" and never touches the device store', async () => {
    const { store } = await open('import-offer');
    const before = JSON.stringify(store.getState().data);
    await act(async () => {
      fireEvent.click(within(section()!).getByRole('button', { name: /Move/ }));
    });
    await screen.findByText(/moved|Moved/);
    expect(JSON.stringify(store.getState().data)).toBe(before);
  });

  it('leaving the refused sign-in state clears its notice', async () => {
    const { account } = await open('sign-in-refused');
    await screen.findByText(SIGN_IN_PROBLEM.callback_rejected);
    act(() => account.set('signed-in'));
    expect(screen.queryByText(SIGN_IN_PROBLEM.callback_rejected)).toBeNull();
  });
});
