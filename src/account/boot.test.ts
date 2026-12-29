// Start-up with sign-in, using the REAL shared account client (@fawxzzy/app-kit/auth) over a fake browser
// runtime and a fake token endpoint, and the real Supabase repository over the shared fake PostgREST.
// Covers: the PKCE redirect (state, verifier, exact redirect, scrubbed URL), every way a sign-in ends without a
// session, the signed-in store switch, offline fail-fast, edits refused visibly, sign-out and account switch.
// Everything is fake: person@example.test, made-up ids, made-up tokens.
import { createAccountClient, type AccountClient, type AccountSession } from '@fawxzzy/app-kit/auth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePostgrest } from '../data/fake-postgrest';
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { createFinanceStore } from '../shell/store';
import { LOAD_FAILED, IMPORT_OFFER_NOTICE, SAVE_FAILED_ACCOUNT, SIGNED_OUT_ELSEWHERE, SIGNED_OUT_FLAG, SIGN_IN_PROBLEM, bootWithAccount } from './boot';
import type { AccountConfig } from './config';
import { createSupabaseRepository } from '../data/supabase-repository';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONFIG: AccountConfig = {
  supabaseUrl: 'https://fake-project.example.test',
  anonKey: 'fake-anon-key',
  clientId: '0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e',
  redirectUri: 'https://finance.fawxzzy.com/',
};
const TODAY = '2027-01-18';

const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
function fakeAccessToken(userId: string, email: string, nowSeconds: number): string {
  const claims = {
    iss: `${CONFIG.supabaseUrl}/auth/v1`,
    client_id: CONFIG.clientId,
    role: 'authenticated',
    aud: 'authenticated',
    sub: userId,
    session_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    email,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
  return `${b64({ alg: 'none' })}.${b64(claims)}.fake-signature`;
}

/** A fake browser for the real account client: storage maps, a location the redirect can be set on, a token endpoint. */
function fakeBrowser(tokenEndpoint: (body: URLSearchParams) => Response | Promise<Response>) {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const storageOf = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  });
  const location = { origin: 'https://finance.fawxzzy.com', pathname: '/', search: '', hash: '', assign: vi.fn() };
  const replaced: string[] = [];
  const tokenBodies: URLSearchParams[] = [];
  const now = 1_800_000_000_000;
  const runtime = {
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body));
      tokenBodies.push(body);
      return tokenEndpoint(body);
    }) as typeof fetch,
    crypto: globalThis.crypto,
    storage: storageOf(local),
    sessionStorage: storageOf(session),
    location,
    history: {
      replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => {
        const next = new URL(String(url), 'https://finance.fawxzzy.com');
        location.pathname = next.pathname;
        location.search = next.search;
        location.hash = next.hash;
        replaced.push(`${next.pathname}${next.search}${next.hash}`);
      },
    },
    now: () => now,
    locks: null,
    events: null,
  };
  const client = () =>
    createAccountClient({ appId: 'finance', clientId: CONFIG.clientId, redirectUri: CONFIG.redirectUri, supabaseUrl: CONFIG.supabaseUrl, runtime });
  return { runtime, client, location, local, session, replaced, tokenBodies, now };
}

const okToken = (browser: { now: number }, userId = USER_A): Response =>
  new Response(
    JSON.stringify({
      access_token: fakeAccessToken(userId, 'person@example.test', Math.floor(browser.now / 1000)),
      refresh_token: 'fake-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

/** Starts a sign-in on the fake browser and returns the authorize URL the page would have gone to. */
async function startSignIn(client: AccountClient, location: { assign: ReturnType<typeof vi.fn> }): Promise<URL> {
  await client.signIn('/settings');
  return new URL(String(location.assign.mock.calls.at(-1)?.[0]));
}

const reloads = () => ({ reload: vi.fn() });
afterEach(() => vi.restoreAllMocks());

function localDeps() {
  const local = createMemoryRepository(makeSampleData(TODAY, 'busy'));
  const localStore = () => createFinanceStore({ repository: local, today: TODAY });
  return { local, localStore };
}

describe('the sign-in redirect (shared account client)', () => {
  it('goes to the project authorize endpoint with S256 PKCE, a state and the exact redirect, and no token in the URL', async () => {
    const browser = fakeBrowser(() => okToken(browser));
    const boot = await bootWithAccount(CONFIG, { ...localDeps(), today: TODAY, account: browser.client(), location: reloads(), events: { addEventListener: vi.fn() } });
    expect(boot.view.kind).toBe('signed-out');
    if (boot.view.kind !== 'signed-out') return;
    await boot.view.signIn();
    const url = new URL(String(browser.location.assign.mock.calls[0]?.[0]));
    expect(`${url.origin}${url.pathname}`).toBe('https://fake-project.example.test/auth/v1/oauth/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe(CONFIG.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe('https://finance.fawxzzy.com/');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')?.length).toBeGreaterThanOrEqual(43);
    expect(url.searchParams.get('state')?.length).toBeGreaterThanOrEqual(32);
    expect(url.search).not.toMatch(/token|password|apikey|anon/i);
  });

  it('exchanges the code with the stored verifier, signs in, and strips code and state from the address bar', async () => {
    const browser = fakeBrowser(() => okToken(browser));
    const client = browser.client();
    const authorize = await startSignIn(client, browser.location);
    browser.location.search = `?code=fake-code-1&state=${authorize.searchParams.get('state')}`;
    const boot = await bootWithAccount(CONFIG, { ...localDeps(), today: TODAY, account: client, db: fakePostgrest().db, location: reloads(), events: { addEventListener: vi.fn() } });
    expect(boot.view).toMatchObject({ kind: 'signed-in', email: 'person@example.test' });
    expect(browser.tokenBodies).toHaveLength(1);
    const body = browser.tokenBodies[0]!;
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('fake-code-1');
    expect(body.get('redirect_uri')).toBe('https://finance.fawxzzy.com/');
    expect(body.get('code_verifier')?.length).toBeGreaterThanOrEqual(43);
    expect(browser.replaced.every((url) => !/code=|state=/.test(url))).toBe(true);
    expect(`${browser.location.search}${browser.location.hash}`).not.toMatch(/code|state|token/);
  });

  async function failedBoot(search: (state: string) => string, tokenEndpoint?: () => Response | Promise<Response>) {
    const browser = fakeBrowser(tokenEndpoint ?? (() => okToken(browser)));
    const client = browser.client();
    const authorize = await startSignIn(client, browser.location);
    browser.location.search = search(authorize.searchParams.get('state') ?? '');
    const boot = await bootWithAccount(CONFIG, { ...localDeps(), today: TODAY, account: client, location: reloads(), events: { addEventListener: vi.fn() } });
    return { boot, browser };
  }

  it('state mismatch: no exchange, signed out, plain-words notice', async () => {
    const { boot, browser } = await failedBoot(() => '?code=fake-code&state=wrong-state-wrong-state-wrong-state-wrong');
    expect(boot.view.kind).toBe('signed-out');
    expect(browser.tokenBodies).toHaveLength(0);
    expect(boot.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.state_mismatch);
  });

  it('an error redirect (the person refused on the consent page): signed out, no exchange, notice', async () => {
    const { boot, browser } = await failedBoot((state) => `?error=access_denied&state=${state}`);
    expect(boot.view.kind).toBe('signed-out');
    expect(browser.tokenBodies).toHaveLength(0);
    expect(boot.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.callback_rejected);
    expect(browser.location.search).toBe('');
  });

  it('an expired or already used code (the server refuses it): signed out with a retry notice, and a replay finds no pending sign-in', async () => {
    const { boot, browser } = await failedBoot(
      (state) => `?code=fake-used-code&state=${state}`,
      () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
    );
    expect(boot.view.kind).toBe('signed-out');
    expect(boot.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.exchange_failed);
    expect(boot.store.getState().notice?.action?.label).toBe('Sign in');
    // The same callback again (a reload from history): the single-use record is gone, so it is a mismatch, not a second exchange.
    const state = new URL(String(browser.location.assign.mock.calls[0]?.[0])).searchParams.get('state');
    browser.location.search = `?code=fake-used-code&state=${state}`;
    const again = await bootWithAccount(CONFIG, { ...localDeps(), today: TODAY, account: browser.client(), location: reloads(), events: { addEventListener: vi.fn() } });
    expect(again.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.state_mismatch);
    expect(browser.tokenBodies).toHaveLength(1);
  });

  it('a network failure during the exchange: signed out with a retry notice', async () => {
    const { boot } = await failedBoot(
      (state) => `?code=fake-code&state=${state}`,
      () => {
        throw new TypeError('network down');
      },
    );
    expect(boot.view.kind).toBe('signed-out');
    expect(boot.store.getState().notice?.text).toBe(SIGN_IN_PROBLEM.exchange_failed);
  });

  it('the person closed the consent page and came back with no callback: signed out, no notice, nothing stored', async () => {
    const browser = fakeBrowser(() => okToken(browser));
    const client = browser.client();
    await startSignIn(client, browser.location);
    const boot = await bootWithAccount(CONFIG, { ...localDeps(), today: TODAY, account: client, location: reloads(), events: { addEventListener: vi.fn() } });
    expect(boot.view.kind).toBe('signed-out');
    expect(boot.store.getState().notice).toBeNull();
    expect(browser.local.size).toBe(0);
  });

  it('storage that refuses a write: signing in says why instead of failing quietly', async () => {
    const browser = fakeBrowser(() => okToken(browser));
    browser.runtime.sessionStorage.setItem = () => {
      throw new Error('quota');
    };
    const boot = await bootWithAccount(CONFIG, { ...localDeps(), today: TODAY, account: browser.client(), location: reloads(), events: { addEventListener: vi.fn() } });
    if (boot.view.kind !== 'signed-out') throw new Error('expected signed out');
    await expect(boot.view.signIn()).rejects.toMatchObject({ category: 'storage_unavailable' });
  });
});

function fakeAccount(userId: string | null) {
  let listener: ((session: AccountSession | null) => void) | null = null;
  const session: AccountSession | null = userId
    ? { accessToken: 'fake-access', refreshToken: 'fake-refresh', expiresAt: 4_000_000_000, user: { id: userId, email: 'person@example.test' } }
    : null;
  const account: AccountClient = {
    signIn: vi.fn(async () => undefined),
    handleRedirect: async () => ({ status: 'none' }),
    getSession: () => session,
    getAccessToken: async () => (session ? 'fake-access' : null),
    onChange: (callback) => {
      listener = callback;
      return () => undefined;
    },
    signOut: vi.fn(async () => listener?.(null)),
    getPortalUrl: () => 'https://account.fawxzzy.com/account?app=finance',
  };
  return { account, emit: (next: AccountSession | null) => listener?.(next), signOut: account.signOut as ReturnType<typeof vi.fn> };
}

describe('signed in: the account store', () => {
  it('reads and writes only through the account repository; the device copy is untouched', async () => {
    const server = fakePostgrest();
    const { local, localStore } = localDeps();
    const deviceBefore = await local.load();
    const { account } = fakeAccount(USER_A);
    const boot = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account, db: server.db, location: reloads(), events: { addEventListener: vi.fn() }, isOnline: () => true });
    expect(boot.view.kind).toBe('signed-in');
    await boot.store.init();
    expect(boot.store.getState()).toMatchObject({ status: 'ready' });
    expect(boot.store.getState().data.bills).toHaveLength(0); // the account is empty; the device's sample data is NOT shown
    await boot.store.upsert('accounts', { id: 'acc-1', nickname: 'Everyday', type: 'checking' });
    expect(server.tables.get('accounts')).toHaveLength(1);
    expect((server.tables.get('accounts')?.[0] as { user_id: string }).user_id).toBe(USER_A);
    expect(await local.load()).toEqual(deviceBefore);
  });

  it('offline: the first read fails at once (no request, no 7 second retry) and says so; coming back online retries by itself', async () => {
    const server = fakePostgrest();
    let online = false;
    const events = new EventTarget();
    const { local, localStore } = localDeps();
    const boot = await bootWithAccount(CONFIG, {
      localStore, local, today: TODAY, account: fakeAccount(USER_A).account, db: server.db, location: reloads(), isOnline: () => online,
      events: events as unknown as Pick<Window, 'addEventListener'>,
    });
    const started = Date.now();
    await boot.store.init();
    expect(Date.now() - started).toBeLessThan(500);
    expect(boot.store.getState().status).toBe('error');
    expect(boot.store.getState().notice?.text).toBe(LOAD_FAILED);
    expect(server.calls).toHaveLength(0);
    online = true;
    events.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(boot.store.getState().status).toBe('ready'));
    expect(server.calls.length).toBeGreaterThan(0);
  });

  it('an edit made while the account cannot be reached is refused visibly and never shown as saved', async () => {
    const server = fakePostgrest();
    let online = true;
    const { localStore } = localDeps();
    // No device repository here: the background look at device data would add reads of its own to the count.
    const boot = await bootWithAccount(CONFIG, { localStore, local: null, today: TODAY, account: fakeAccount(USER_A).account, db: server.db, location: reloads(), isOnline: () => online, events: { addEventListener: vi.fn() } });
    await boot.store.init();
    online = false;
    const callsBefore = server.calls.length;
    const ok = await boot.store.upsert('accounts', { id: 'acc-2', nickname: 'Offline edit', type: 'checking' });
    expect(ok).toBe(false);
    expect(boot.store.getState().data.accounts).toHaveLength(0);
    expect(boot.store.getState().notice?.text).toBe(SAVE_FAILED_ACCOUNT);
    expect(server.calls).toHaveLength(callsBefore);
  });

  it('a server error on save is refused the same way', async () => {
    const server = fakePostgrest({ failOn: (call) => call.method === 'POST' });
    const { local, localStore } = localDeps();
    const boot = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fakeAccount(USER_A).account, db: server.db, location: reloads(), isOnline: () => true, events: { addEventListener: vi.fn() } });
    await boot.store.init();
    expect(await boot.store.upsert('accounts', { id: 'acc-3', nickname: 'Nope', type: 'checking' })).toBe(false);
    expect(boot.store.getState().data.accounts).toHaveLength(0);
    expect(boot.store.getState().notice?.text).toBe(SAVE_FAILED_ACCOUNT);
  });

  it('offers the device data once the account has loaded, with a notice that points at Settings', async () => {
    const server = fakePostgrest();
    const { local, localStore } = localDeps();
    const storage = { getItem: () => null, setItem: () => undefined };
    const boot = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fakeAccount(USER_A).account, db: server.db, location: reloads(), storage, isOnline: () => true, events: { addEventListener: vi.fn() } });
    await boot.store.init();
    await vi.waitFor(() => expect(boot.store.getState().notice?.action?.label).toBe('Choose'));
    if (boot.view.kind !== 'signed-in') throw new Error('expected signed in');
    expect(boot.view.importer?.getState().phase).toBe('offer');
  });

  it('takes the offer reminder away once the offer is answered', async () => {
    const server = fakePostgrest();
    const { local, localStore } = localDeps();
    const storage = { getItem: () => null, setItem: () => undefined };
    const boot = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fakeAccount(USER_A).account, db: server.db, location: reloads(), storage, isOnline: () => true, events: { addEventListener: vi.fn() } });
    await boot.store.init();
    await vi.waitFor(() => expect(boot.store.getState().notice?.text).toBe(IMPORT_OFFER_NOTICE));
    if (boot.view.kind !== 'signed-in' || !boot.view.importer) throw new Error('expected an importer');
    boot.view.importer.startFresh();
    expect(boot.store.getState().notice).toBeNull();
  });
});

describe('sign-out and switching accounts', () => {
  it('signing out reloads into the signed-out app without the sign-out notice', async () => {
    const reload = reloads();
    const { local, localStore } = localDeps();
    const fake = fakeAccount(USER_A);
    const sessionStore = new Map<string, string>();
    const boot = await bootWithAccount(CONFIG, {
      localStore, local, today: TODAY, account: fake.account, db: fakePostgrest().db, location: reload, isOnline: () => true, events: { addEventListener: vi.fn() },
      sessionStorage: { getItem: (k) => sessionStore.get(k) ?? null, setItem: (k, v) => void sessionStore.set(k, v), removeItem: (k) => void sessionStore.delete(k) },
    });
    if (boot.view.kind !== 'signed-in') throw new Error('expected signed in');
    await boot.view.signOut();
    expect(fake.signOut).toHaveBeenCalled();
    expect(reload.reload).toHaveBeenCalled();
    expect(sessionStore.has(SIGNED_OUT_FLAG)).toBe(false);
  });

  it('being signed out elsewhere (another tab, a revoked session) reloads and the next start says so', async () => {
    const reload = reloads();
    const { local, localStore } = localDeps();
    const fake = fakeAccount(USER_A);
    const sessionStore = new Map<string, string>();
    const sessionStorage = { getItem: (k: string) => sessionStore.get(k) ?? null, setItem: (k: string, v: string) => void sessionStore.set(k, v), removeItem: (k: string) => void sessionStore.delete(k) };
    await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fake.account, db: fakePostgrest().db, location: reload, isOnline: () => true, events: { addEventListener: vi.fn() }, sessionStorage });
    fake.emit(null);
    expect(reload.reload).toHaveBeenCalled();
    const next = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fakeAccount(null).account, location: reloads(), events: { addEventListener: vi.fn() }, sessionStorage });
    expect(next.view.kind).toBe('signed-out');
    expect(next.store.getState().notice?.text).toBe(SIGNED_OUT_ELSEWHERE);
    expect(sessionStore.has(SIGNED_OUT_FLAG)).toBe(false); // said once
  });

  it('a different account signing in on the same device reloads, and the new start shows only that account', async () => {
    const server = fakePostgrest();
    const reload = reloads();
    const { local, localStore } = localDeps();
    const a = fakeAccount(USER_A);
    const bootA = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: a.account, db: server.db, location: reload, isOnline: () => true, events: { addEventListener: vi.fn() } });
    await bootA.store.init();
    await bootA.store.upsert('accounts', { id: 'acc-a', nickname: 'Only A', type: 'checking' });
    a.emit({ accessToken: 'x', refreshToken: 'y', expiresAt: 4_000_000_000, user: { id: USER_B, email: 'other@example.test' } });
    expect(reload.reload).toHaveBeenCalled();
    const bootB = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fakeAccount(USER_B).account, db: server.db, location: reloads(), isOnline: () => true, events: { addEventListener: vi.fn() } });
    await bootB.store.init();
    expect(bootB.store.getState().data.accounts).toHaveLength(0);
    // And A's row is still A's in the database.
    const aAgain = createSupabaseRepository({ db: server.db, userId: USER_A });
    expect((await aAgain.load()).accounts.map((x) => x.nickname)).toEqual(['Only A']);
  });

  it('signed out, the store is the device store: today\'s data, nothing from any account', async () => {
    const { local, localStore } = localDeps();
    const boot = await bootWithAccount(CONFIG, { localStore, local, today: TODAY, account: fakeAccount(null).account, location: reloads(), events: { addEventListener: vi.fn() } });
    await boot.store.init();
    expect(boot.store.getState().data.bills.length).toBeGreaterThan(0);
    expect(boot.view.kind).toBe('signed-out');
  });
});
