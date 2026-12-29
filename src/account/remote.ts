// The PostgREST client for schema `finance`. The anon key goes in `apikey` (it is public and grants
// nothing in `finance`: anon has no schema usage); every request carries the signed-in user's access
// token from the shared app-kit account client, refreshed by the kit when it is near expiry.
import { PostgrestClient } from '@supabase/postgrest-js';
import type { FinanceDb } from '../data/supabase-repository';
import type { AccountConfig } from './config';

/** The error message a request gets when there is no signed-in token. */
export const SIGNED_OUT_MESSAGE = 'signed out';

/**
 * Signed out answers locally with a 401 instead of throwing: postgrest-js retries a thrown fetch
 * error on reads (with backoff), and a missing token will not fix itself on retry. No request leaves
 * the device; the repository's error check turns the 401 into a rejection.
 */
function signedOutResponse(): Response {
  return new Response(JSON.stringify({ message: SIGNED_OUT_MESSAGE, code: 'signed_out' }), {
    status: 401,
    headers: { 'content-type': 'application/json' },
  });
}

export function createFinanceDb(
  config: Pick<AccountConfig, 'supabaseUrl' | 'anonKey'>,
  getAccessToken: () => Promise<string | null>,
  baseFetch: typeof fetch = (...args) => fetch(...args),
): FinanceDb {
  const authedFetch: typeof fetch = async (input, init) => {
    const token = await getAccessToken();
    if (!token) return signedOutResponse();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return baseFetch(input, { ...init, headers });
  };
  return new PostgrestClient(`${config.supabaseUrl}/rest/v1`, {
    headers: { apikey: config.anonKey },
    schema: 'finance',
    fetch: authedFetch,
  });
}
