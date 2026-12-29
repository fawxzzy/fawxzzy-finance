// Fail fast when the device is offline. The account repository retries a failed read three times with
// backoff (about 7 s) before it gives up; offline that wait helps nobody, so a signed-in session whose
// device reports no connection refuses at once and the app shows its "cannot reach your account" state.
// Every method is guarded (reads, writes, import), so an edit made offline is refused visibly, never queued
// silently and never dropped.
import type { SupabaseRepository } from '../data/supabase-repository';

export class OfflineError extends Error {
  constructor() {
    super('offline');
    this.name = 'OfflineError';
  }
}

export function withReachability(repository: SupabaseRepository, isOnline: () => boolean): SupabaseRepository {
  const guard =
    <Args extends unknown[], R>(run: (...args: Args) => Promise<R>) =>
    async (...args: Args): Promise<R> => {
      if (!isOnline()) throw new OfflineError();
      return run(...args);
    };
  return {
    load: guard(() => repository.load()),
    upsert: guard((collection, item) => repository.upsert(collection, item)),
    remove: guard((collection, id) => repository.remove(collection, id)),
    saveSettings: guard((settings) => repository.saveSettings(settings)),
    replaceAll: guard((data) => repository.replaceAll(data)),
    importData: guard((data, options) => repository.importData(data, options)),
    hasSettings: guard(() => repository.hasSettings()),
  };
}
