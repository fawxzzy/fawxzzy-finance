// Account settings from the build env: local-only unless both Supabase values are set. Fake values only.
import { describe, expect, it } from 'vitest';
import { FINANCE_OAUTH_CLIENT_ID, FINANCE_REDIRECT_URI, readAccountConfig } from './config';

const URL_OK = 'https://fake-project.example.test';
const KEY = 'fake-anon-key';

describe('readAccountConfig', () => {
  it('is null (local-only) when either Supabase value is missing or blank', () => {
    expect(readAccountConfig({})).toBeNull();
    expect(readAccountConfig({ VITE_SUPABASE_URL: URL_OK })).toBeNull();
    expect(readAccountConfig({ VITE_SUPABASE_ANON_KEY: KEY })).toBeNull();
    expect(readAccountConfig({ VITE_SUPABASE_URL: '  ', VITE_SUPABASE_ANON_KEY: KEY })).toBeNull();
    expect(readAccountConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: ' ' })).toBeNull();
  });

  it('trims spaces and trailing slashes and fills the public client id and redirect', () => {
    expect(readAccountConfig({ VITE_SUPABASE_URL: ` ${URL_OK}// `, VITE_SUPABASE_ANON_KEY: ` ${KEY} ` })).toEqual({
      supabaseUrl: URL_OK,
      anonKey: KEY,
      clientId: FINANCE_OAUTH_CLIENT_ID,
      redirectUri: FINANCE_REDIRECT_URI,
    });
  });

  it('lets the env override the client id and redirect', () => {
    const config = readAccountConfig({
      VITE_SUPABASE_URL: URL_OK,
      VITE_SUPABASE_ANON_KEY: KEY,
      VITE_OAUTH_CLIENT_ID: 'fake-client',
      VITE_OAUTH_REDIRECT_URI: 'http://localhost:5185/',
    });
    expect(config?.clientId).toBe('fake-client');
    expect(config?.redirectUri).toBe('http://localhost:5185/');
  });

  it('accepts plain http only for a loopback host (the local fake account server)', () => {
    expect(readAccountConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321/', VITE_SUPABASE_ANON_KEY: KEY })?.supabaseUrl).toBe('http://127.0.0.1:54321');
    expect(readAccountConfig({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_ANON_KEY: KEY })?.supabaseUrl).toBe('http://localhost:54321');
    expect(() => readAccountConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1.example.test', VITE_SUPABASE_ANON_KEY: KEY })).toThrow(/https origin/);
  });

  it('refuses a Supabase URL that is not a bare https origin', () => {
    for (const bad of ['http://fake-project.example.test', 'fake-project.example.test', `${URL_OK}/rest/v1`]) {
      expect(() => readAccountConfig({ VITE_SUPABASE_URL: bad, VITE_SUPABASE_ANON_KEY: KEY })).toThrow(/https origin/);
    }
  });
});
