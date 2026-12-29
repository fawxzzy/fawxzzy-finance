// The PostgREST client for schema `finance`. The anon key goes in `apikey` (it is public and grants
// nothing in `finance`: anon has no schema usage); every request carries the signed-in user's access
// token from the shared app-kit account client, refreshed by the kit when it is near expiry.
import { PostgrestClient } from '@supabase/postgrest-js';
import type { FinanceDb } from '../data/supabase-repository';
import type { AccountConfig } from './config';

export class SignedOutError extends Error {
  constructor() {
    super('signed out');
    this.name = 'SignedOutError';
  }
}

export function createFinanceDb(
  config: Pick<AccountConfig, 'supabaseUrl' | 'anonKey'>,
  getAccessToken: () => Promise<string | null>,
  baseFetch: typeof fetch = (...args) => fetch(...args),
): FinanceDb {
  const authedFetch: typeof fetch = async (input, init) => {
    const token = await getAccessToken();
    if (!token) throw new SignedOutError();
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
