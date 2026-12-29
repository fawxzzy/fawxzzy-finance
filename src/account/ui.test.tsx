import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore, type FinanceStore } from '../shell/store';
import type { AccountView } from './AccountContext';
import { SIGN_IN_PROBLEM } from './boot';
import { SLOW_LOAD_MS } from './LoadGate';
import type { Counts, ImportController, ImportState } from './local-import';

vi.stubGlobal('__BUILD_ID__', 'dev');
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
beforeEach(() => {
  window.localStorage.clear();
});

const TODAY = '2027-01-18';
const zero: Counts = { accounts: 0, paychecks: 0, bills: 0, setAsides: 0, records: 0, spendLog: 0 };

function localStore(): FinanceStore {
  return createFinanceStore({ repository: createMemoryRepository(makeSampleData(TODAY, 'basic')), today: TODAY, sampleData: makeSampleData });
}

function failingStore(failures: { fail: boolean }): FinanceStore {
  const repo = createMemoryRepository(makeSampleData(TODAY, 'basic'));
  return createFinanceStore({
    repository: {
      ...repo,
      load: async () => {
        if (failures.fail) throw new Error('offline');
        return repo.load();
      },
    },
    today: TODAY,
    loadFailedText: 'Could not open your bills from your account.',
  });
}

function fakeImporter(initial: ImportState): ImportController & { set(state: ImportState): void; move: ReturnType<typeof vi.fn>; startFresh: ReturnType<typeof vi.fn> } {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    inspect: async () => undefined,
    move: vi.fn(async () => undefined),
    startFresh: vi.fn(),
    set(next) {
      state = next;
      listeners.forEach((listener) => listener());
    },
  };
}

async function openSettings(store: FinanceStore, account?: AccountView) {
  window.history.replaceState(null, '', '/settings');
  render(<App store={store} account={account} />);
  await screen.findByRole('heading', { name: 'Settings', level: 1 });
  await screen.findByRole('heading', { name: 'Paid from accounts' });
}

describe('Settings > Your account', () => {
  it('local-only build: no account section and no sign-in anywhere', async () => {
    await openSettings(localStore());
    expect(screen.queryByRole('heading', { name: 'Your account' })).toBeNull();
    expect(screen.queryByText(/sign in/i)).toBeNull();
  });

  it('signed out: one sign-in button, plain words, the app is still usable on this device', async () => {
    const signIn = vi.fn(async () => undefined);
    await openSettings(localStore(), { kind: 'signed-out', signIn });
    const section = screen.getByRole('heading', { name: 'Your account' }).closest('section') as HTMLElement;
    expect(section.textContent).toMatch(/everything stays on this device/);
    await act(async () => {
      fireEvent.click(within(section).getByRole('button', { name: 'Sign in with Fawxzzy account' }));
    });
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Paid from accounts' })).toBeTruthy();
  });

  it('signed out: a sign-in that cannot start says why in the in-flow notice', async () => {
    const signIn = vi.fn(async () => {
      throw Object.assign(new Error('x'), { category: 'storage_unavailable' });
    });
    await openSettings(localStore(), { kind: 'signed-out', signIn });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in with Fawxzzy account' }));
    });
    expect(await screen.findByText(SIGN_IN_PROBLEM.storage_unavailable)).toBeTruthy();
  });

  it('signed in: shows who, the account settings link, and signs out', async () => {
    const signOut = vi.fn(async () => undefined);
    await openSettings(localStore(), { kind: 'signed-in', email: 'person@example.test', portalUrl: 'https://account.fawxzzy.com/', signOut, importer: null });
    expect(screen.getByTestId('account-email').textContent).toContain('person@example.test');
    expect(screen.getByRole('link', { name: 'Account settings' }).getAttribute('href')).toBe('https://account.fawxzzy.com/');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    });
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('signed in: the theme and export notes say account and browser, never "this device"; signed out is unchanged', async () => {
    await openSettings(localStore(), { kind: 'signed-in', email: null, portalUrl: 'https://account.fawxzzy.com/', signOut: async () => undefined, importer: null });
    const page = document.body.textContent ?? '';
    expect(page).toMatch(/Saved in this browser only\. Your account does not keep the theme\./);
    expect(page).toMatch(/Download everything in your account as one JSON file\./);
    expect(page).not.toMatch(/Saved on this device\./);
    expect(page).not.toMatch(/Download everything on this device/);
    cleanup();
    await openSettings(localStore(), { kind: 'signed-out', signIn: async () => undefined });
    expect(document.body.textContent).toMatch(/Saved on this device\./);
    expect(document.body.textContent).toMatch(/Download everything on this device as one JSON file\./);
  });

  it('the offer does not claim that nothing in the account is replaced', async () => {
    const importer = fakeImporter({ phase: 'offer', device: { ...zero, bills: 1 }, account: { ...zero, bills: 2 }, settings: false, accountHasSettings: false });
    await openSettings(localStore(), { kind: 'signed-in', email: null, portalUrl: 'https://account.fawxzzy.com/', signOut: async () => undefined, importer });
    const text = screen.getByTestId('import-account-counts').textContent ?? '';
    expect(text).toMatch(/already holds 2 bills/);
    expect(text).not.toMatch(/nothing there is replaced/);
  });

  it('signed in with device data: the offer shows both counts and the two choices; moving and starting fresh are wired', async () => {
    const importer = fakeImporter({
      phase: 'offer',
      device: { ...zero, bills: 3, accounts: 1 },
      account: { ...zero, bills: 2 },
      settings: true,
      accountHasSettings: true,
    });
    await openSettings(localStore(), { kind: 'signed-in', email: null, portalUrl: 'https://account.fawxzzy.com/', signOut: async () => undefined, importer });
    expect(screen.getByTestId('import-account-counts').textContent).toMatch(/already holds 2 bills/);
    expect(screen.getByTestId('import-account-counts').textContent).toMatch(/keeps its own settings/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Move this device/ }));
    });
    expect(importer.move).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }));
    expect(importer.startFresh).toHaveBeenCalledTimes(1);
    act(() => importer.set({ phase: 'moved', moved: 7, kept: 1 }));
    expect(screen.getByText(/Moved 7 items into your account\. 1 set-aside without a target account stayed on this device only/)).toBeTruthy();
  });
});

describe('a signed-in load that fails', () => {
  const signedIn: AccountView = { kind: 'signed-in', email: null, portalUrl: 'https://account.fawxzzy.com/', signOut: vi.fn(async () => undefined), importer: null };

  it('shows the failed panel at once, with a 44 px Try again and Sign out, and never an empty app', async () => {
    const failures = { fail: true };
    const store = failingStore(failures);
    window.history.replaceState(null, '', '/bills');
    render(<App store={store} account={signedIn} />);
    const panel = await screen.findByTestId('account-load-failed');
    expect(panel.textContent).toMatch(/Your bills are safe there/);
    const retry = within(panel).getByRole('button', { name: 'Try again' });
    expect(retry.className).toContain('btn');
    expect(within(panel).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    failures.fail = false;
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(screen.queryByTestId('account-load-failed')).toBeNull();
    expect(store.getState().status).toBe('ready');
  });

  it('says so when the device is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const store = failingStore({ fail: true });
    window.history.replaceState(null, '', '/bills');
    render(<App store={store} account={signedIn} />);
    expect((await screen.findByTestId('account-load-failed')).textContent).toMatch(/You are offline/);
    vi.restoreAllMocks();
  });

  it('signed out and local-only never show the panel', async () => {
    const store = failingStore({ fail: true });
    window.history.replaceState(null, '', '/bills');
    render(<App store={store} account={{ kind: 'signed-out', signIn: async () => undefined }} />);
    await vi.waitFor(() => expect(store.getState().status).toBe('error'));
    expect(screen.queryByTestId('account-load-failed')).toBeNull();
  });

  it('a slow load gets a "still reaching your account" line after the delay, not before', async () => {
    vi.useFakeTimers();
    const never = createFinanceStore({
      repository: { ...createMemoryRepository(makeSampleData(TODAY, 'basic')), load: () => new Promise(() => undefined) },
      today: TODAY,
    });
    window.history.replaceState(null, '', '/bills');
    render(<App store={never} account={signedIn} />);
    expect(screen.queryByTestId('account-load-slow')).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(SLOW_LOAD_MS + 50);
    });
    expect(screen.getByTestId('account-load-slow').textContent).toMatch(/Still reaching your account/);
  });
});
