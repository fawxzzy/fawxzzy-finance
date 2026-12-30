// Sync status: derived from what the account repository actually did, never guessed. Fake repository, fake clock.
import { describe, expect, it, vi } from 'vitest';
import { createMemoryRepository } from '../data/memory-repository';
import type { SupabaseRepository } from '../data/supabase-repository';
import { OfflineError, withReachability } from './reachability';
import { createSyncTracker, describeSync, formatWhen } from './sync-status';

function remote(overrides: Partial<SupabaseRepository> = {}): SupabaseRepository {
  return {
    ...createMemoryRepository(),
    importData: async () => ({ written: 0 }) as never,
    hasSettings: async () => false,
    ...overrides,
  };
}

describe('sync tracker', () => {
  it('starts as syncing (the first open is about to run), then synced with the time after a request lands', async () => {
    let clock = 1_000;
    const tracker = createSyncTracker({ isOnline: () => true, now: () => clock });
    expect(tracker.controller.getState()).toEqual({ kind: 'syncing' });
    const repo = tracker.wrap(remote());
    clock = 5_000;
    await repo.load();
    expect(tracker.controller.getState()).toEqual({ kind: 'synced', at: 5_000 });
  });

  it('is syncing while a request is in flight, and tells subscribers on each change only', async () => {
    let release: () => void = () => undefined;
    const tracker = createSyncTracker({ isOnline: () => true, now: () => 10 });
    const repo = tracker.wrap(remote({ load: () => new Promise((ok) => (release = () => ok({} as never))) }));
    const listener = vi.fn();
    tracker.controller.subscribe(listener);
    const pending = repo.load();
    expect(tracker.controller.getState()).toEqual({ kind: 'syncing' });
    release();
    await pending;
    expect(tracker.controller.getState()).toEqual({ kind: 'synced', at: 10 });
    expect(listener).toHaveBeenCalledTimes(1); // syncing was already the state, so only synced notified
  });

  it('a server failure while online is an error, and the next success clears it', async () => {
    let fail = true;
    let clock = 1;
    const tracker = createSyncTracker({ isOnline: () => true, now: () => clock });
    const repo = tracker.wrap(remote({ upsert: async () => { if (fail) throw new Error('boom'); } }));
    await repo.load();
    clock = 2;
    await expect(repo.upsert('accounts', { id: 'a', nickname: 'x', type: 'checking' })).rejects.toThrow('boom');
    expect(tracker.controller.getState()).toEqual({ kind: 'error', lastAt: 1 });
    fail = false;
    clock = 3;
    await repo.upsert('accounts', { id: 'a', nickname: 'x', type: 'checking' });
    expect(tracker.controller.getState()).toEqual({ kind: 'synced', at: 3 });
  });

  it('offline: the device says so (even with nothing sent), keeps the last sync time, and recovers on refresh when back online', async () => {
    let online = true;
    const tracker = createSyncTracker({ isOnline: () => online, now: () => 7 });
    const repo = tracker.wrap(withReachability(remote(), () => online));
    await repo.load();
    online = false;
    tracker.controller.refresh();
    expect(tracker.controller.getState()).toEqual({ kind: 'offline', lastAt: 7 });
    await expect(repo.load()).rejects.toBeInstanceOf(OfflineError);
    expect(tracker.controller.getState()).toEqual({ kind: 'offline', lastAt: 7 });
    online = true;
    tracker.controller.refresh();
    expect(tracker.controller.getState()).toEqual({ kind: 'synced', at: 7 });
  });

  it('a refused offline request does not turn into an error once the connection is back', async () => {
    let online = false;
    const tracker = createSyncTracker({ isOnline: () => online });
    const repo = tracker.wrap(withReachability(remote(), () => online));
    await expect(repo.load()).rejects.toBeInstanceOf(OfflineError);
    online = true;
    tracker.controller.refresh();
    expect(tracker.controller.getState().kind).toBe('syncing');
  });

  it('every repository method is watched (a sibling that skipped the wrapper would hide a failure)', async () => {
    const tracker = createSyncTracker({ isOnline: () => true });
    const failing = new Proxy({} as SupabaseRepository, { get: () => async () => { throw new Error('x'); } });
    const repo = tracker.wrap(failing);
    const calls: Array<() => Promise<unknown>> = [
      () => repo.load(),
      () => repo.upsert('accounts', { id: 'a', nickname: 'x', type: 'checking' }),
      () => repo.remove('accounts', 'a'),
      () => repo.saveSettings({} as never),
      () => repo.replaceAll({} as never),
      () => repo.importData({} as never, { settings: false }),
      () => repo.hasSettings(),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toThrow('x');
      expect(tracker.controller.getState().kind).toBe('error');
    }
    expect(calls).toHaveLength(Object.keys(createMemoryRepository()).length + 2);
  });
});

describe('describeSync', () => {
  const NOW = new Date(2027, 0, 18, 18, 0).getTime();
  const earlier = new Date(2027, 0, 18, 15, 42).getTime();

  it('says each state in plain words; only offline and error are warnings', () => {
    expect(describeSync({ kind: 'syncing' }, NOW)).toEqual({ text: 'Syncing with your account…', tone: 'ok' });
    expect(describeSync({ kind: 'synced', at: earlier }, NOW).text).toMatch(/^Synced at .*3:42/);
    expect(describeSync({ kind: 'synced', at: earlier }, NOW).tone).toBe('ok');
    expect(describeSync({ kind: 'offline', lastAt: null }, NOW)).toMatchObject({ tone: 'warning' });
    expect(describeSync({ kind: 'offline', lastAt: null }, NOW).text).not.toMatch(/Last synced/);
    expect(describeSync({ kind: 'offline', lastAt: earlier }, NOW).text).toMatch(/Last synced at/);
    expect(describeSync({ kind: 'error', lastAt: null }, NOW)).toMatchObject({ tone: 'warning' });
  });

  it('puts the date on a sync from an earlier day', () => {
    expect(formatWhen(new Date(2027, 0, 17, 9, 5).getTime(), NOW)).toMatch(/^on .*17.* at .*9:05/);
  });

  it('never prints a token, id or row (the state carries none)', () => {
    const text = JSON.stringify([describeSync({ kind: 'synced', at: 1 }), describeSync({ kind: 'error', lastAt: 1 })]);
    expect(text).not.toMatch(/token|Bearer|eyJ|[0-9a-f]{8}-[0-9a-f]{4}/i);
  });
});
