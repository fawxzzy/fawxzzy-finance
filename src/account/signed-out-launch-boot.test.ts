// A signed-out launch of the installed app hands off to the account host through the REAL shared account client
// (@fawxzzy/app-kit/auth over the fake browser), and the return completes the sign-in. Everything is made up.
import { describe, expect, it, vi } from 'vitest';
import { fakePostgrest } from '../data/fake-postgrest';
import { createMemoryRepository } from '../data/memory-repository';
import { createFinanceStore } from '../shell/store';
import { SIGN_IN_LOST, SIGN_IN_PROBLEM, bootWithAccount } from './boot';
import { CONFIG, fakeBrowser, okToken } from './fake-browser';
import { RETURN_NOTICE_CATEGORY, parseReturnNotice } from './returnNotice';
import { AUTO_SIGN_IN_ATTEMPT_KEY, EXPLICIT_SIGN_OUT_KEY, type LaunchContext } from './signedOutLaunch';

const TODAY = '2027-01-18';

function setup(standalone = true) {
  const browser = fakeBrowser(() => okToken(browser));
  const client = browser.client();
  const storageOf = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  });
  const launch = (search = ''): LaunchContext => ({
    standalone,
    search,
    returnNotice: parseReturnNotice(search),
    origin: 'https://finance.fawxzzy.com',
    path: '/',
    local: storageOf(browser.local),
    session: storageOf(browser.session),
    now: () => browser.now,
  });
  const local = createMemoryRepository();
  const deps = (search = '') => ({
    localStore: () => createFinanceStore({ repository: local, today: TODAY }),
    local,
    today: TODAY,
    account: client,
    db: fakePostgrest().db,
    location: { reload: vi.fn() },
    events: { addEventListener: vi.fn() },
    launch: launch(search),
  });
  return { browser, client, deps };
}

describe('signed-out launch of the installed app', () => {
  it('leaves for the account authorize endpoint by itself (same call as the Settings button), then the return signs in', async () => {
    const { browser, deps } = setup();
    const first = await bootWithAccount(CONFIG, deps());
    expect(first.leaving).toBe(true);
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
    const authorize = new URL(String(browser.location.assign.mock.calls[0]?.[0]));
    expect(`${authorize.origin}${authorize.pathname}`).toBe('https://fake-project.example.test/auth/v1/oauth/authorize');
    expect(authorize.searchParams.get('redirect_uri')).toBe('https://finance.fawxzzy.com/');
    expect(browser.session.get(AUTO_SIGN_IN_ATTEMPT_KEY)).toBeDefined();

    // The account host sends the person back to https://finance.fawxzzy.com/?code=..&state=..
    const search = `?code=fake-code-1&state=${authorize.searchParams.get('state')}`;
    browser.location.search = search;
    const back = await bootWithAccount(CONFIG, deps(search));
    expect(back.leaving).toBe(false);
    expect(back.view).toMatchObject({ kind: 'signed-in', email: 'person@example.test' });
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
    expect(browser.session.get(AUTO_SIGN_IN_ATTEMPT_KEY)).toBeUndefined();
    expect(`${browser.location.pathname}${browser.location.search}`).toBe('/');
  });

  it('a return without a session (cancelled login, back button) opens the app instead of redirecting again', async () => {
    const { browser, deps } = setup();
    await bootWithAccount(CONFIG, deps());
    const again = await bootWithAccount(CONFIG, deps());
    expect(again.leaving).toBe(false);
    expect(again.view.kind).toBe('signed-out');
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
  });

  it('a refused return (?error&state) stays in the app with the plain-words notice; no second redirect', async () => {
    const { browser, deps } = setup();
    await bootWithAccount(CONFIG, deps());
    const state = new URL(String(browser.location.assign.mock.calls[0]?.[0])).searchParams.get('state');
    const search = `?error=access_denied&state=${state}`;
    browser.location.search = search;
    const back = await bootWithAccount(CONFIG, deps(search));
    expect(back.leaving).toBe(false);
    expect(back.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.callback_rejected);
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
  });

  it('a return that finds no pending record (sessionStorage lost on the way) says so plainly, stays in the app, offers Sign in', async () => {
    const { browser, deps } = setup();
    await bootWithAccount(CONFIG, deps());
    const state = new URL(String(browser.location.assign.mock.calls[0]?.[0])).searchParams.get('state');
    browser.session.clear(); // what iOS would do if the standalone window dropped sessionStorage across the hop
    const search = `?code=fake-code-1&state=${state}`;
    browser.location.search = search;
    const back = await bootWithAccount(CONFIG, deps(search));
    expect(back.leaving).toBe(false);
    expect(back.view.kind).toBe('signed-out');
    expect(back.store.getState().notice?.text).toBe(SIGN_IN_LOST);
    expect(back.store.getState().notice?.action?.label).toBe('Sign in');
    expect(browser.tokenBodies).toHaveLength(0);
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['expired', SIGN_IN_PROBLEM.callback_malformed],
    ['unavailable', SIGN_IN_PROBLEM.authorization_unavailable],
  ] as const)('the account host stops the sign-in (?notice=%s): stays in the app with its notice and Sign in; no second redirect', async (notice, text) => {
    const { browser, deps } = setup();
    await bootWithAccount(CONFIG, deps());
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
    // FawxzzyWeb oauthSignInNoticeUrl('finance', notice): https://finance.fawxzzy.com/?notice=<notice>
    const back = await bootWithAccount(CONFIG, deps(`?notice=${notice}`));
    expect(back.leaving).toBe(false);
    expect(back.view.kind).toBe('signed-out');
    expect(back.store.getState().notice?.text).toBe(text);
    expect(back.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM[RETURN_NOTICE_CATEGORY[notice]]);
    expect(back.store.getState().notice?.action?.label).toBe('Sign in');
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
    expect(browser.tokenBodies).toHaveLength(0);
  });

  it('a ?notice=unavailable return after iOS dropped sessionStorage (no attempt record) still stays: no loop while the account service is down', async () => {
    const { browser, deps } = setup();
    await bootWithAccount(CONFIG, deps());
    browser.session.clear();
    const back = await bootWithAccount(CONFIG, deps('?notice=unavailable'));
    expect(back.leaving).toBe(false);
    expect(back.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.authorization_unavailable);
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
  });

  it('an unknown ?notice value shows nothing and does not block the normal hand-off', async () => {
    const { browser, deps } = setup();
    const boot = await bootWithAccount(CONFIG, deps('?notice=bogus'));
    expect(boot.leaving).toBe(true);
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
  });

  it('a browser tab (not installed) never hands off by itself: the install gate shows /install', async () => {
    const { browser, deps } = setup(false);
    const boot = await bootWithAccount(CONFIG, deps());
    expect(boot.leaving).toBe(false);
    expect(browser.location.assign).not.toHaveBeenCalled();
  });

  it('Sign out in Settings records the choice, so the next installed launch stays in the app', async () => {
    const { browser, client, deps } = setup();
    await bootWithAccount(CONFIG, deps());
    const state = new URL(String(browser.location.assign.mock.calls[0]?.[0])).searchParams.get('state');
    const search = `?code=fake-code-1&state=${state}`;
    browser.location.search = search;
    const signedIn = await bootWithAccount(CONFIG, deps(search));
    if (signedIn.view.kind !== 'signed-in') throw new Error('expected signed in');
    vi.spyOn(client, 'signOut').mockResolvedValue(undefined);
    await signedIn.view.signOut();
    expect(browser.local.get(EXPLICIT_SIGN_OUT_KEY)).toBeDefined();

    browser.session.clear(); // a new app session (iOS relaunch)
    browser.location.search = '';
    const next = await bootWithAccount(CONFIG, deps());
    expect(next.leaving).toBe(false);
    expect(browser.location.assign).toHaveBeenCalledTimes(1);
  });

  it('storage that cannot hold the sign-in: no redirect, the storage notice shows with a Sign in action', async () => {
    const { browser, deps } = setup();
    // The attempt record writes (Finance's own wrapper), but the kit's PKCE pending write fails.
    vi.spyOn(browser.runtime.sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const boot = await bootWithAccount(CONFIG, deps());
    expect(boot.leaving).toBe(false);
    expect(browser.location.assign).not.toHaveBeenCalled();
    expect(boot.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.storage_unavailable);
    expect(browser.session.get(AUTO_SIGN_IN_ATTEMPT_KEY)).toBeUndefined();
  });
});
