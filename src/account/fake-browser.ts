// Test helpers shared by the sign-in tests: a fake browser for the REAL shared account client (@fawxzzy/app-kit/auth)
// plus fake tokens. Everything is made up: person@example.test, fake ids, fake tokens. Never imported by app code.
import { createAccountClient, type AccountClient } from '@fawxzzy/app-kit/auth';
import { vi } from 'vitest';
import type { AccountConfig } from './config';

export const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const CONFIG: AccountConfig = {
  supabaseUrl: 'https://fake-project.example.test',
  anonKey: 'fake-anon-key',
  clientId: '0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e',
  redirectUri: 'https://finance.fawxzzy.com/',
};

const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
export function fakeAccessToken(userId: string, email: string, nowSeconds: number): string {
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
export function fakeBrowser(tokenEndpoint: (body: URLSearchParams) => Response | Promise<Response>) {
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

export const okToken = (browser: { now: number }, userId = USER_A): Response =>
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
export async function startSignIn(client: AccountClient, location: { assign: ReturnType<typeof vi.fn> }): Promise<URL> {
  await client.signIn('/settings');
  return new URL(String(location.assign.mock.calls.at(-1)?.[0]));
}


/** Just the fake runtime (no token endpoint), for tests that only need a client to read from, like getPortalUrl. */
export function createFinanceFor() {
  return fakeBrowser(() => okTokenFor());
}
const okTokenFor = (): Response => new Response('{}', { status: 400 });
