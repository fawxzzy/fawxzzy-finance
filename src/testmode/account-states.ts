// Test mode's account states: every state Settings > Your account can show, reachable without a server, a token or
// a real account. `?test=1&account=<state>` starts in one; the Test tools switcher and `window.__finance.setAccount`
// move between them. Nothing here talks to the network, storage or the shared account client: the "signed in"
// views carry a made-up email and fake controllers. (The real sign-in loop is proven against the local fake account
// server by scripts/signin-proof.mjs.) This file is only loaded through the test-mode dynamic import.
import { DEFAULT_PORTAL_ORIGIN } from '@fawxzzy/app-kit/auth';
import type { AccountView } from '../account/AccountContext';
import { FINANCE_REDIRECT_URI } from '../account/config';
import { SIGN_IN_PROBLEM } from '../account/boot';
import type { Counts, ImportController, ImportState } from '../account/local-import';
import type { SyncController, SyncState } from '../account/sync-status';
import type { FinanceStore } from '../shell/store';

export const TEST_ACCOUNT_STATES = [
  'local-only',
  'signed-out',
  'sign-in-refused',
  'signed-in',
  'syncing',
  'offline',
  'sync-error',
  'import-offer',
  'import-offer-problem',
  'import-working',
  'import-moved',
] as const;
export type TestAccountState = (typeof TEST_ACCOUNT_STATES)[number];

export const TEST_EMAIL = 'person@example.test';
/** What the kit's getPortalUrl('account') gives for Finance; a unit test pins this against the real client. */
export const TEST_PORTAL_URL = `${DEFAULT_PORTAL_ORIGIN}/account?app=finance&returnTo=${encodeURIComponent(FINANCE_REDIRECT_URI)}`;

export function parseAccountState(search: string): TestAccountState {
  const asked = new URLSearchParams(search).get('account');
  return TEST_ACCOUNT_STATES.find((name) => name === asked) ?? 'local-only';
}

export interface TestAccount {
  get(): AccountView;
  subscribe(listener: () => void): () => void;
  state(): TestAccountState;
  set(state: TestAccountState): void;
}

const NOW = Date.UTC(2027, 0, 18, 15, 42);
const COUNTS: Counts = { accounts: 2, paychecks: 1, bills: 6, setAsides: 1, records: 3, spendLog: 0 };
const ACCOUNT_COUNTS: Counts = { accounts: 0, paychecks: 0, bills: 2, setAsides: 0, records: 0, spendLog: 0 };

function fakeSync(state: SyncState): SyncController {
  return { getState: () => state, subscribe: () => () => undefined, refresh: () => undefined };
}

function fakeImporter(initial: ImportState): ImportController {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (next: ImportState): void => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    inspect: async () => undefined,
    async move() {
      set({ phase: 'working' });
      await new Promise((ok) => setTimeout(ok, 400));
      set({ phase: 'moved', moved: 13, kept: 0 });
    },
    startFresh: () => set({ phase: 'none' }),
  };
}

const OFFER: Extract<ImportState, { phase: 'offer' }> = { phase: 'offer', device: COUNTS, account: ACCOUNT_COUNTS, settings: true, accountHasSettings: false };

export function createTestAccount(store: FinanceStore, initial: TestAccountState): TestAccount {
  let current = initial;
  let view: AccountView;
  const listeners = new Set<() => void>();

  const signedIn = (sync: SyncState, importState: ImportState): AccountView => ({
    kind: 'signed-in',
    email: TEST_EMAIL,
    portalUrl: TEST_PORTAL_URL,
    sync: fakeSync(sync),
    importer: fakeImporter(importState),
    signOut: async () => set('signed-out'),
  });

  function build(state: TestAccountState): AccountView {
    switch (state) {
      case 'local-only':
        return { kind: 'local-only' };
      case 'signed-out':
      case 'sign-in-refused':
        return { kind: 'signed-out', signIn: async () => set('signed-in') };
      case 'signed-in':
        return signedIn({ kind: 'synced', at: NOW }, { phase: 'none' });
      case 'syncing':
        return signedIn({ kind: 'syncing' }, { phase: 'none' });
      case 'offline':
        return signedIn({ kind: 'offline', lastAt: NOW }, { phase: 'none' });
      case 'sync-error':
        return signedIn({ kind: 'error', lastAt: NOW }, { phase: 'none' });
      case 'import-offer':
        return signedIn({ kind: 'synced', at: NOW }, OFFER);
      case 'import-offer-problem':
        return signedIn({ kind: 'synced', at: NOW }, { ...OFFER, problem: 'Could not finish moving your data into your account. Nothing was lost and nothing was removed from this device. Try again when you are online.' });
      case 'import-working':
        return signedIn({ kind: 'syncing' }, { phase: 'working' });
      case 'import-moved':
        return signedIn({ kind: 'synced', at: NOW }, { phase: 'moved', moved: 13, kept: 0 });
    }
  }

  function set(state: TestAccountState): void {
    current = state;
    view = build(state);
    store.dismissNotice();
    if (state === 'sign-in-refused') store.showNotice('warning', SIGN_IN_PROBLEM.callback_rejected);
    listeners.forEach((listener) => listener());
  }

  view = build(initial);
  // Posted after the first paint: in the dev server React's StrictMode mounts the Settings screen twice and its
  // cleanup dismisses any notice that exists before that (a production build mounts once and keeps it).
  if (initial === 'sign-in-refused') setTimeout(() => store.showNotice('warning', SIGN_IN_PROBLEM.callback_rejected), 250);

  return {
    get: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    state: () => current,
    set,
  };
}
