// Sync status for a signed-in account: what Settings says about the link between this screen and the account.
// The account repository is the only door to account data, so watching its calls is enough to know the truth:
//   syncing  a request is in flight, or nothing has been tried yet (the first open is about to run)
//   synced   the last request reached the account; `at` is when
//   offline  the device reports no connection (nothing is sent; edits are refused, never queued)
//   error    the last request failed while the device is online (the account answered badly or not at all)
// The status never carries a token, an id or a row. Signed out / local-only builds have no controller; the screen
// says "this device only" for them.
import type { SupabaseRepository } from '../data/supabase-repository';
import { OfflineError } from './reachability';

export type SyncState =
  | { kind: 'syncing' }
  | { kind: 'synced'; at: number }
  | { kind: 'offline'; /** When the last request reached the account, if one did. */ lastAt: number | null }
  | { kind: 'error'; lastAt: number | null };

export interface SyncController {
  getState(): SyncState;
  subscribe(listener: () => void): () => void;
  /** Re-reads the connection (call on the browser's online / offline events). */
  refresh(): void;
}

export interface SyncTracker {
  controller: SyncController;
  /** The same repository, with every call reported to the controller. */
  wrap(repository: SupabaseRepository): SupabaseRepository;
}

export function createSyncTracker(options: { isOnline: () => boolean; now?: () => number }): SyncTracker {
  const now = options.now ?? Date.now;
  let pending = 0;
  let lastOk: number | null = null;
  let lastFailure: { at: number; offline: boolean } | null = null;
  const listeners = new Set<() => void>();

  const compute = (): SyncState => {
    if (pending > 0) return { kind: 'syncing' };
    if (!options.isOnline()) return { kind: 'offline', lastAt: lastOk };
    if (lastFailure && !lastFailure.offline && (lastOk === null || lastFailure.at >= lastOk)) return { kind: 'error', lastAt: lastOk };
    if (lastOk !== null) return { kind: 'synced', at: lastOk };
    return { kind: 'syncing' };
  };

  // A stable snapshot: React reads it between notifications, so it only changes through `publish`.
  let snapshot: SyncState = compute();
  const same = (a: SyncState, b: SyncState): boolean => JSON.stringify(a) === JSON.stringify(b);
  const publish = (): void => {
    const next = compute();
    if (same(next, snapshot)) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const watch =
    <Args extends unknown[], R>(run: (...args: Args) => Promise<R>) =>
    async (...args: Args): Promise<R> => {
      pending += 1;
      publish();
      try {
        const result = await run(...args);
        lastOk = now();
        return result;
      } catch (error) {
        lastFailure = { at: now(), offline: error instanceof OfflineError };
        throw error;
      } finally {
        pending -= 1;
        publish();
      }
    };

  return {
    controller: {
      getState: () => snapshot,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      refresh: publish,
    },
    wrap: (repository) => ({
      load: watch(() => repository.load()),
      upsert: watch((collection, item) => repository.upsert(collection, item)),
      remove: watch((collection, id) => repository.remove(collection, id)),
      saveSettings: watch((settings) => repository.saveSettings(settings)),
      replaceAll: watch((data) => repository.replaceAll(data)),
      importData: watch((data, options) => repository.importData(data, options)),
      hasSettings: watch(() => repository.hasSettings()),
    }),
  };
}

/** The status line Settings shows, in plain words. `tone` says whether it is a warning (never red text: an in-flow notice). */
export function describeSync(state: SyncState, now: number = Date.now()): { text: string; tone: 'ok' | 'warning' } {
  switch (state.kind) {
    case 'syncing':
      return { text: 'Syncing with your account…', tone: 'ok' };
    case 'synced':
      return { text: `Synced ${formatWhen(state.at, now)}. Changes save to your account as you make them.`, tone: 'ok' };
    case 'offline':
      return {
        text: `You are offline, so your bills cannot open or save until you are back online.${state.lastAt !== null ? ` Last synced ${formatWhen(state.lastAt, now)}.` : ''}`,
        tone: 'warning',
      };
    case 'error':
      return { text: 'Your account did not answer the last request, so that change was not saved. Check your connection and try again.', tone: 'warning' };
  }
}

/** "at 3:42 PM" today, "on Jan 17 at 3:42 PM" before. */
export function formatWhen(at: number, now: number): string {
  const when = new Date(at);
  const time = when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay = when.toDateString() === new Date(now).toDateString();
  return sameDay ? `at ${time}` : `on ${when.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`;
}
