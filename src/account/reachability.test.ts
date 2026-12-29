import { describe, expect, it } from 'vitest';
import { fakePostgrest } from '../data/fake-postgrest';
import { emptyFinanceData } from '../data/mutations';
import { createSupabaseRepository } from '../data/supabase-repository';
import { OfflineError, withReachability } from './reachability';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('withReachability', () => {
  it('refuses every method at once while offline and sends nothing', async () => {
    const server = fakePostgrest();
    const repo = withReachability(createSupabaseRepository({ db: server.db, userId: USER }), () => false);
    const data = emptyFinanceData();
    const attempts = [
      () => repo.load(),
      () => repo.upsert('accounts', { id: 'x', nickname: 'Fake', type: 'checking' }),
      () => repo.remove('accounts', 'x'),
      () => repo.saveSettings(data.settings),
      () => repo.replaceAll(data),
      () => repo.importData(data, { settings: false }),
      () => repo.hasSettings(),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toBeInstanceOf(OfflineError);
    expect(server.calls).toHaveLength(0);
  });

  it('passes straight through while online', async () => {
    const server = fakePostgrest();
    const repo = withReachability(createSupabaseRepository({ db: server.db, userId: USER }), () => true);
    await expect(repo.load()).resolves.toBeTruthy();
    expect(server.calls.length).toBeGreaterThan(0);
  });
});
