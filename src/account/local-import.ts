// The one-time offer to move the data this device kept before sign-in (IndexedDB) into the signed-in account.
// Rules (design rules 2 to 4 and 7 of the sign-in lane):
//   - Offered once per account and device: the answer ("imported" or "fresh") is stored under the account's id.
//   - Idempotent and resumable: PR A's importData upserts rows by per-account ids, so an interrupted move simply runs
//     again; nothing is marked until the account has been read back and holds every item.
//   - Never overwrites quietly: the offer shows what the device holds AND what the account already holds; the
//     account's own settings are left alone when it has any.
//   - The device copy is kept. It is only marked imported, never deleted by this app.
//   - Id mapping is PR A's (importData / remoteId); this file does not invent a second one.
import { cloneData, COLLECTION_NAMES, DEFAULT_SETTINGS, type CollectionName } from '../data/mutations';
import type { FinanceRepository } from '../data/repository';
import type { SupabaseRepository } from '../data/supabase-repository';
import { isStorableSetAside, remoteId } from '../data/supabase-rows';
import type { FinanceData, OccurrenceRecord } from '../domain';

export type ImportMark = 'imported' | 'fresh';
export type Counts = Record<CollectionName, number>;

/** Per account, so account A's answer never decides for account B on the same device. */
export function importKey(userId: string): string {
  return `fawxzzy.finance.import.v1.${userId}`;
}

export function readMark(storage: Pick<Storage, 'getItem'>, userId: string): ImportMark | null {
  try {
    const value = storage.getItem(importKey(userId));
    return value === 'imported' || value === 'fresh' ? value : null;
  } catch {
    return null;
  }
}

export function countsOf(data: FinanceData): Counts {
  return Object.fromEntries(COLLECTION_NAMES.map((name) => [name, data[name].length])) as Counts;
}

export function totalOf(counts: Counts): number {
  return COLLECTION_NAMES.reduce((sum, name) => sum + counts[name], 0);
}

const LABELS: Record<CollectionName, [one: string, many: string]> = {
  accounts: ['account', 'accounts'],
  bills: ['bill', 'bills'],
  paychecks: ['paycheck', 'paychecks'],
  setAsides: ['set-aside', 'set-asides'],
  records: ['payment record', 'payment records'],
  spendLog: ['spending entry', 'spending entries'],
};

/** "3 bills, 2 paychecks and 1 account"; empty text for nothing. */
export function describeCounts(counts: Counts): string {
  const parts = COLLECTION_NAMES.filter((name) => counts[name] > 0).map((name) => `${counts[name]} ${LABELS[name][counts[name] === 1 ? 0 : 1]}`);
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function settingsChanged(data: FinanceData): boolean {
  return JSON.stringify({ ...DEFAULT_SETTINGS, ...data.settings }) !== JSON.stringify(DEFAULT_SETTINGS);
}

export type ImportState =
  /** Not looked at yet. */
  | { phase: 'idle' }
  | { phase: 'checking' }
  /** Nothing to offer: already answered for this account, or the device holds nothing. */
  | { phase: 'none' }
  | { phase: 'offer'; device: Counts; account: Counts; settings: boolean; accountHasSettings: boolean; problem?: string }
  | { phase: 'working' }
  /** Done in this visit. `kept` items could not be stored in the account and stay on the device only. */
  | { phase: 'moved'; moved: number; kept: number };

export interface ImportDeps {
  /** The device's own repository (IndexedDB). */
  local: FinanceRepository;
  /** The signed-in account's repository (the one the app itself uses). */
  remote: SupabaseRepository;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  userId: string;
  /** Runs after a successful move so the screens re-read the account. */
  onMoved?: () => void;
}

export interface ImportController {
  getState(): ImportState;
  subscribe(listener: () => void): () => void;
  /** Looks at the device and the account and decides whether to offer. Safe to call again. */
  inspect(): Promise<void>;
  /** Moves the device's data into the account. A failure keeps the offer (with a reason) so it can be retried. */
  move(): Promise<void>;
  /** The person chose not to move it. The device copy stays where it is. */
  startFresh(): void;
}

const MOVE_FAILED = 'Could not finish moving your data into your account. Nothing was lost and nothing was removed from this device. Try again when you are online.';
export const MOVE_SETTINGS_TOO_BIG = 'Your settings are too big to store in an account, so the move stopped. Some bills may already be in your account. Nothing was removed from this device. Choose Start fresh to keep using your account as it is.';
const READBACK_FAILED = 'Your account did not hold everything after the move, so it was not marked as moved. Nothing was removed from this device. Try again.';

/** Row ids an account already owns, the same lowercase form PR A's repository uses to decide whether a uuid is its own. */
function ownIds(account: FinanceData): Set<string> {
  const ids = new Set<string>();
  for (const name of ['accounts', 'bills', 'paychecks', 'setAsides', 'spendLog'] as const) for (const item of account[name]) ids.add(item.id.toLowerCase());
  return ids;
}

/**
 * Read-back: every device item that the database can hold is in the account now. Device ids are mapped with PR A's
 * `remoteId`, given the ids the account owned BEFORE the move (exactly what importData used to decide what to remap).
 */
export async function accountHoldsEverything(userId: string, device: FinanceData, before: FinanceData, after: FinanceData): Promise<boolean> {
  const own = ownIds(before);
  const isOwn = (id: string): boolean => own.has(id);
  const map = (id: string): Promise<string> => remoteId(userId, id, globalThis.crypto.subtle, isOwn);
  const have = (name: Exclude<CollectionName, 'records'>): Set<string> => new Set(after[name].map((item) => item.id.toLowerCase()));
  for (const name of ['accounts', 'bills', 'paychecks', 'spendLog'] as const) {
    const there = have(name);
    for (const item of device[name]) if (!there.has(await map(item.id))) return false;
  }
  const setAsides = have('setAsides');
  for (const item of device.setAsides) if (isStorableSetAside(item) && !setAsides.has(await map(item.id))) return false;
  const recordKey = (record: OccurrenceRecord, templateId: string): string => `${record.kind}:${templateId.toLowerCase()}:${record.scheduledDate}`;
  const records = new Set(after.records.map((record) => recordKey(record, record.templateId)));
  for (const record of device.records) if (!records.has(recordKey(record, await map(record.templateId)))) return false;
  return true;
}

export function createImportController(deps: ImportDeps): ImportController {
  const { local, remote, storage, userId } = deps;
  let state: ImportState = { phase: 'idle' };
  const listeners = new Set<() => void>();
  const set = (next: ImportState): void => {
    state = next;
    for (const listener of [...listeners]) listener();
  };
  const mark = (value: ImportMark): void => {
    try {
      storage.setItem(importKey(userId), value);
    } catch {
      // Storage refused: the offer simply shows again next visit; importing again is harmless.
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async inspect() {
      if (state.phase === 'checking' || state.phase === 'working') return;
      if (readMark(storage, userId) !== null) return set({ phase: 'none' });
      set({ phase: 'checking' });
      try {
        const device = await local.load();
        const deviceCounts = countsOf(device);
        if (totalOf(deviceCounts) === 0 && !settingsChanged(device)) return set({ phase: 'none' });
        const account = await remote.load();
        set({
          phase: 'offer',
          device: deviceCounts,
          account: countsOf(account),
          settings: settingsChanged(device),
          accountHasSettings: await remote.hasSettings(),
        });
      } catch {
        // The account cannot be read right now (the app already says so); look again on the next visit or retry.
        set({ phase: 'idle' });
      }
    },

    async move() {
      const offer = state.phase === 'offer' ? state : null;
      if (!offer) return;
      set({ phase: 'working' });
      try {
        const device = cloneData(await local.load());
        const before = await remote.load();
        const result = await remote.importData(device, { settings: settingsChanged(device) && !(await remote.hasSettings()) });
        const after = await remote.load();
        if (!(await accountHoldsEverything(userId, device, before, after))) {
          return set({ ...offer, problem: READBACK_FAILED });
        }
        mark('imported');
        set({ phase: 'moved', moved: totalOf(countsOf(device)) - result.skipped, kept: result.skipped });
        deps.onMoved?.();
      } catch (error) {
        set({ ...offer, problem: error instanceof Error && error.name === 'SettingsTooBigError' ? MOVE_SETTINGS_TOO_BIG : MOVE_FAILED });
      }
    },

    startFresh() {
      if (state.phase !== 'offer') return;
      mark('fresh');
      set({ phase: 'none' });
    },
  };
}
