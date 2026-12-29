// Account sign-in settings. Sign-in (and the Supabase repository) is on only when the build carries
// both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY; without them the app stays local-only (IndexedDB),
// which is what CI, previews and emulation builds use. The OAuth client id is public (a PKCE client
// with no secret), so it has a default here; the env value wins when set.

/** Public PKCE client registered for https://finance.fawxzzy.com/ (account.fawxzzy.com OAuth). */
export const FINANCE_OAUTH_CLIENT_ID = '0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e';
/** The exact redirect URI the OAuth client allows. */
export const FINANCE_REDIRECT_URI = 'https://finance.fawxzzy.com/';

export interface AccountEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_OAUTH_CLIENT_ID?: string;
  VITE_OAUTH_REDIRECT_URI?: string;
}

export interface AccountConfig {
  /** `https://<ref>.supabase.co`, no trailing slash. */
  supabaseUrl: string;
  anonKey: string;
  clientId: string;
  redirectUri: string;
}

const filled = (value: string | undefined): string => (value ?? '').trim();

/** Null means local-only: no sign-in, data stays in this browser. */
export function readAccountConfig(env: AccountEnv): AccountConfig | null {
  const supabaseUrl = filled(env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = filled(env.VITE_SUPABASE_ANON_KEY);
  if (supabaseUrl === '' || anonKey === '') return null;
  // https always; plain http only for a loopback host, so the local fake account server (scripts/fake-account-server.mjs)
  // can stand in for the real project in browser proofs. A real project is never reachable over http on loopback.
  if (!/^(https:\/\/[^/]+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/.test(supabaseUrl)) throw new Error('VITE_SUPABASE_URL must be an https origin');
  return {
    supabaseUrl,
    anonKey,
    clientId: filled(env.VITE_OAUTH_CLIENT_ID) || FINANCE_OAUTH_CLIENT_ID,
    redirectUri: filled(env.VITE_OAUTH_REDIRECT_URI) || FINANCE_REDIRECT_URI,
  };
}
