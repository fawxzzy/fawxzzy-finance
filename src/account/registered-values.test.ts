// Sign-in is pinned to the values registered with account.fawxzzy.com (FawxzzyWeb src/lib/auth/oauth-apps.mjs: finance,
// client 0b4c11cc-..., exact redirect https://finance.fawxzzy.com/, scope email) and to the shared Supabase project
// bxtcuhkotumitoqtrcej (public; its URL is only ever a build env value, never a secret). If any of these drift, sign-in
// breaks for everyone, so a change here must be a deliberate edit of this test too. Real shared account client, fake browser.
import { DEFAULT_PORTAL_ORIGIN } from '@fawxzzy/app-kit/auth';
import { describe, expect, it } from 'vitest';
import { createFinanceAccountClient } from './boot';
import { FINANCE_OAUTH_CLIENT_ID, FINANCE_REDIRECT_URI, readAccountConfig } from './config';
import { fakeBrowser } from './fake-browser';

const REGISTERED = {
  clientId: '0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e',
  redirect: 'https://finance.fawxzzy.com/',
  project: 'https://bxtcuhkotumitoqtrcej.supabase.co',
  portal: 'https://account.fawxzzy.com',
};
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const config = readAccountConfig({ VITE_SUPABASE_URL: `${REGISTERED.project}/`, VITE_SUPABASE_ANON_KEY: 'fake-anon-key' });

const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
function token(overrides: Record<string, unknown>, nowSeconds: number): string {
  const claims = {
    iss: `${REGISTERED.project}/auth/v1`, client_id: REGISTERED.clientId, role: 'authenticated', aud: 'authenticated', sub: USER,
    session_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', email: 'person@example.test', iat: nowSeconds, exp: nowSeconds + 3600, ...overrides,
  };
  return `${b64({ alg: 'none' })}.${b64(claims)}.fake-signature`;
}

/** A fake browser whose every request URL is recorded, and whose token endpoint mints `claims`. */
function browserFor(overrides: Record<string, unknown> = {}) {
  const urls: string[] = [];
  const browser = fakeBrowser(() => new Response(
    JSON.stringify({ access_token: token(overrides, Math.floor(browser.now / 1000)), refresh_token: 'fake-refresh', token_type: 'bearer', expires_in: 3600 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  ));
  const inner = browser.runtime.fetch;
  browser.runtime.fetch = ((url: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(url));
    return inner(url, init);
  }) as typeof fetch;
  return { browser, urls, client: () => createFinanceAccountClient(config!, browser.runtime) };
}

describe('the registered sign-in values', () => {
  it('the defaults ARE the registered client and redirect, and the project URL is taken as given', () => {
    expect(FINANCE_OAUTH_CLIENT_ID).toBe(REGISTERED.clientId);
    expect(FINANCE_REDIRECT_URI).toBe(REGISTERED.redirect);
    expect(config).toEqual({ supabaseUrl: REGISTERED.project, anonKey: 'fake-anon-key', clientId: REGISTERED.clientId, redirectUri: REGISTERED.redirect });
  });

  it('PKCE authorize goes to the project, as the registered public client, with the exact redirect and the email scope', async () => {
    const { browser, client } = browserFor();
    await client().signIn('/settings');
    const url = new URL(String(browser.location.assign.mock.calls[0]?.[0]));
    expect(`${url.origin}${url.pathname}`).toBe(`${REGISTERED.project}/auth/v1/oauth/authorize`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: 'code', client_id: REGISTERED.clientId, redirect_uri: REGISTERED.redirect, scope: 'email', code_challenge_method: 'S256',
    });
    expect(url.searchParams.has('client_secret')).toBe(false); // a public client has no secret
  });

  it('the callback is exchanged at the project token endpoint with the same client and redirect, and the session is Finance\'s own', async () => {
    const { browser, urls, client } = browserFor();
    const account = client();
    await account.signIn('/settings');
    const authorize = new URL(String(browser.location.assign.mock.calls[0]?.[0]));
    browser.location.search = `?code=fake-code&state=${authorize.searchParams.get('state')}`;
    const result = await account.handleRedirect();
    expect(result).toMatchObject({ status: 'signed-in', returnPath: '/settings' });
    expect(urls).toEqual([`${REGISTERED.project}/auth/v1/oauth/token`]);
    expect(browser.tokenBodies[0]?.get('client_id')).toBe(REGISTERED.clientId);
    expect(browser.tokenBodies[0]?.get('redirect_uri')).toBe(REGISTERED.redirect);
    expect([...browser.local.keys()]).toEqual(['fawxzzy.finance.auth.v1']); // its own storage key, not Fitness's or Mazer's
    expect(account.getSession()?.user).toEqual({ id: USER, email: 'person@example.test' });
  });

  it.each([
    ['another project (issuer)', { iss: 'https://other-project.supabase.co/auth/v1' }],
    ['another app (client id)', { client_id: 'dddddddd-0000-4000-8000-000000000000' }],
    ['a service role token', { role: 'service_role' }],
  ])('a token minted for %s is refused, never stored as a session', async (_name, overrides) => {
    const { browser, client } = browserFor(overrides);
    const account = client();
    await account.signIn('/');
    const authorize = new URL(String(browser.location.assign.mock.calls[0]?.[0]));
    browser.location.search = `?code=fake-code&state=${authorize.searchParams.get('state')}`;
    expect(await account.handleRedirect()).toMatchObject({ status: 'failed', category: 'exchange_failed' });
    expect(account.getSession()).toBeNull();
    expect([...browser.local.keys()]).toEqual([]);
  });

  it('Manage account goes to the account portal, for Finance, and back to Finance', () => {
    const { client } = browserFor();
    expect(DEFAULT_PORTAL_ORIGIN).toBe(REGISTERED.portal);
    const url = new URL(client().getPortalUrl('account'));
    expect(url.origin).toBe(REGISTERED.portal);
    expect(url.pathname).toBe('/account');
    expect(url.searchParams.get('app')).toBe('finance');
    expect(url.searchParams.get('returnTo')).toBe(REGISTERED.redirect);
  });

  it('the token carries only an email claim for identity: the app shows that and nothing secret', async () => {
    const { browser, client } = browserFor();
    const account = client();
    await account.signIn('/');
    browser.location.search = `?code=c&state=${new URL(String(browser.location.assign.mock.calls[0]?.[0])).searchParams.get('state')}`;
    await account.handleRedirect();
    const user = account.getSession()?.user;
    expect(Object.keys(user ?? {}).sort()).toEqual(['email', 'id']);
  });
});
