// One device, two accounts: nothing of one account is ever shown to the next. Real shared account client over a fake
// browser (its real storage, real sign-out), the real Supabase repository over the shared fake PostgREST, and the real
// IndexedDB repository (fake-indexeddb) as the device store. A "reload" is a fresh boot over the same browser storage,
// which is exactly what the app does when the account changes. Everything is made up.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createIndexedDbRepository } from '../data/indexeddb-repository';
import { fakePostgrest } from '../data/fake-postgrest';
import { createFinanceStore } from '../shell/store';
import { bootWithAccount } from './boot';
import { CONFIG, USER_A, USER_B, fakeBrowser, okToken } from './fake-browser';

const TODAY = '2027-01-18';
const names = (data: { accounts: Array<{ nickname: string }> }): string[] => data.accounts.map((entry) => entry.nickname).sort();

function world() {
  let who = USER_A;
  const browser = fakeBrowser(() => okToken(browser, who));
  const server = fakePostgrest();
  const idb = new IDBFactory();
  const device = createIndexedDbRepository(idb);
  const boots: Array<Awaited<ReturnType<typeof bootWithAccount>>> = [];

  /** A fresh page load over the same browser storage (what a reload does). */
  async function load() {
    const boot = await bootWithAccount(CONFIG, {
      localStore: () => createFinanceStore({ repository: device, today: TODAY }),
      local: device,
      today: TODAY,
      account: browser.client(),
      db: server.db,
      location: { reload: vi.fn() },
      isOnline: () => true,
      events: { addEventListener: vi.fn() },
    });
    await boot.store.init();
    boots.push(boot);
    return boot;
  }

  /** Signs in through the real redirect loop as `user`, then reloads into that account. */
  async function signInAs(user: string) {
    who = user;
    const signedOut = await load();
    if (signedOut.view.kind !== 'signed-out') throw new Error('expected a signed-out start');
    await signedOut.view.signIn();
    const authorize = new URL(String(browser.location.assign.mock.calls.at(-1)?.[0]));
    browser.location.search = `?code=fake-code-${user.slice(0, 4)}&state=${authorize.searchParams.get('state')}`;
    const boot = await load();
    if (boot.view.kind !== 'signed-in') throw new Error('expected to be signed in');
    return boot;
  }

  async function signOut(boot: Awaited<ReturnType<typeof bootWithAccount>>) {
    if (boot.view.kind !== 'signed-in') throw new Error('not signed in');
    await boot.view.signOut();
    return load();
  }

  const rawDevice = async () => JSON.stringify(await device.load());
  return { browser, server, device, signInAs, signOut, load, rawDevice, boots };
}

/** After sign-out no token of any kind is left in either browser store (the live app keeps the session in localStorage and only the PKCE pending record in sessionStorage). */
function expectNoSessionLeft(browser: ReturnType<typeof fakeBrowser>) {
  expect([...browser.local.keys()]).toEqual([]);
  expect([...browser.session.keys()]).toEqual([]);
  const everything = [...browser.local.entries(), ...browser.session.entries()].flat().join(' ');
  expect(everything).not.toMatch(/access_token|refresh_token|eyJ/);
}

describe('sign out, sign in as someone else, sign back in', () => {
  it('B never sees A\'s rows, the device never holds them, and A\'s rows come back when A signs in again', async () => {
    const w = world();
    await w.device.upsert('accounts', { id: 'dev-1', nickname: 'Device only', type: 'checking' });

    // A signs in (the real redirect loop) and loads: an empty account, then adds rows.
    const a1 = await w.signInAs(USER_A);
    expect(a1.view).toMatchObject({ kind: 'signed-in', email: 'person@example.test' });
    expect(names(a1.store.getState().data)).toEqual([]); // the device row is not in the account
    await a1.store.upsert('accounts', { id: 'a-1', nickname: 'A checking', type: 'checking' });
    await a1.store.upsert('accounts', { id: 'a-2', nickname: 'A savings', type: 'savings' });
    expect(names(a1.store.getState().data)).toEqual(['A checking', 'A savings']);

    // A signs out (the real client ends the session, nothing is deleted); the next load is the device's own store.
    const out = await w.signOut(a1);
    expect(out.view.kind).toBe('signed-out');
    expect(names(out.store.getState().data)).toEqual(['Device only']);
    expectNoSessionLeft(w.browser); // the session is gone from BOTH stores (localStorage session, sessionStorage PKCE record)

    // B signs in on the same device: none of A's rows, in the store, the device or any storage.
    const b1 = await w.signInAs(USER_B);
    expect(b1.view.kind).toBe('signed-in');
    expect([...w.browser.local.keys()]).toEqual(['fawxzzy.finance.auth.v1']); // the live app's real storage key, so the checks here are not vacuous
    expect(names(b1.store.getState().data)).toEqual([]);
    expect(JSON.stringify(b1.store.getState())).not.toMatch(/A checking|A savings|a-1|a-2/);
    await b1.store.upsert('accounts', { id: 'b-1', nickname: 'B checking', type: 'checking' });
    expect(await w.rawDevice()).not.toMatch(/A checking|A savings|B checking/);
    expect([...w.browser.local.values(), ...w.browser.session.values()].join(' ')).not.toMatch(/A checking|A savings|B checking/);

    // B signs out; A signs back in and gets exactly A's rows, with none of B's.
    await w.signOut(b1);
    expectNoSessionLeft(w.browser);
    const a2 = await w.signInAs(USER_A);
    expect(names(a2.store.getState().data)).toEqual(['A checking', 'A savings']);
    expect(JSON.stringify(a2.store.getState())).not.toMatch(/B checking|b-1/);

    // The device store stayed the device's the whole time.
    expect(names(await w.device.load())).toEqual(['Device only']);
  });

  it('a new sign-in never reuses the previous account\'s store object', async () => {
    const w = world();
    const a = await w.signInAs(USER_A);
    await a.store.upsert('accounts', { id: 'a-1', nickname: 'A checking', type: 'checking' });
    await w.signOut(a);
    const b = await w.signInAs(USER_B);
    expect(b.store).not.toBe(a.store);
    expect(names(b.store.getState().data)).toEqual([]);
  });

  it('the account repository itself is scoped to the signed-in user: B cannot read or change A\'s rows through B\'s boot', async () => {
    const w = world();
    const a = await w.signInAs(USER_A);
    await a.store.upsert('accounts', { id: 'a-1', nickname: 'A checking', type: 'checking' });
    await w.signOut(a);
    const b = await w.signInAs(USER_B);
    await b.store.remove('accounts', 'a-1'); // B tries to delete A's id
    await w.signOut(b);
    const a2 = await w.signInAs(USER_A);
    expect(names(a2.store.getState().data)).toEqual(['A checking']);
  });

  it('IndexedDB holds only the device\'s data even after a signed-in session wrote and read', async () => {
    const w = world();
    const a = await w.signInAs(USER_A);
    await a.store.upsert('accounts', { id: 'a-1', nickname: 'A checking', type: 'checking' });
    expect(await w.rawDevice()).not.toMatch(/A checking/);
  });
});
