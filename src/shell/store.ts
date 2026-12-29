// The app's single state holder. React reads it with useSyncExternalStore; tests, the test-mode
// playthrough and window.__finance drive the very same object, so there is one path for every change.
// All money math lives in src/domain. This file only decides what to save and which cycle is shown.
import {
  cycleContaining,
  nextCycle,
  prevCycle,
  type Cents,
  type FinanceData,
  type IsoDate,
  type Settings,
} from '../domain';
import { emptyFinanceData, removeItem, upsertItem, withSettings, type CollectionItem, type CollectionName } from '../data/mutations';
import { clearedRecord, doneRecord, parseOccurrenceId, skippedRecord, type OccurrenceRef } from '../data/records';
import type { FinanceRepository } from '../data/repository';
import type { SamplePreset } from '../domain';

export type NoticeTone = 'info' | 'warning';

export interface Notice {
  id: number;
  tone: NoticeTone;
  text: string;
  /** Shown as a button next to the text, e.g. "Undo". */
  action?: { label: string; run: () => void };
}

export interface FinanceState {
  status: 'loading' | 'ready' | 'error';
  data: FinanceData;
  today: IsoDate;
  /** A date inside the cycle on screen; null means the cycle that holds today. */
  viewDate: IsoDate | null;
  notice: Notice | null;
  /** True when the data is a throwaway sample in memory (test mode). */
  sample: boolean;
}

export interface DoneInput {
  amountCents: Cents;
  date: IsoDate;
}

export interface FinanceStore {
  getState(): FinanceState;
  subscribe(listener: () => void): () => void;
  init(): Promise<void>;
  setToday(date: IsoDate): void;
  /** Re-read the device clock (tab came back to the front); keeps the view when the day is unchanged. */
  refreshToday(date: IsoDate): void;
  stepCycle(direction: 1 | -1): void;
  goToToday(): void;
  jumpToDate(date: IsoDate): void;
  /** Marked paid (bill) or received (paycheck). `key` is the occurrence id. */
  markDone(key: string, input: DoneInput): Promise<boolean>;
  skip(key: string): Promise<boolean>;
  unmark(key: string): Promise<boolean>;
  upsert<K extends CollectionName>(collection: K, item: CollectionItem<K>): Promise<boolean>;
  remove(collection: CollectionName, id: string): Promise<boolean>;
  saveSettings(settings: Settings): Promise<boolean>;
  /** Test mode only: replace everything with deterministic sample data for the current `today`. */
  loadSample(preset: SamplePreset): Promise<boolean>;
  showNotice(tone: NoticeTone, text: string, action?: Notice['action']): void;
  dismissNotice(): void;
}

export interface CreateStoreOptions {
  repository: FinanceRepository;
  today: IsoDate;
  /**
   * Test mode only: builds the made-up sample data. Passed in (not imported here) so the production
   * bundle carries no sample data; its presence is what turns `sample` on.
   */
  sampleData?: (today: IsoDate, preset: SamplePreset) => FinanceData;
  /** Signed in: what a failed first load says (the default speaks of this device). */
  loadFailedText?: string;
  /** Signed in: what a refused save says (the default speaks of this device). */
  saveFailedText?: string;
}

const SAVE_FAILED = 'Could not save that. Nothing was changed.';
export const SETTINGS_TOO_BIG = 'Your settings are too big to store. Nothing was changed. Remove some categories or accounts and try again.';

export function createFinanceStore(options: CreateStoreOptions): FinanceStore {
  const { repository } = options;
  let nextNoticeId = 1;
  let state: FinanceState = {
    status: 'loading',
    data: emptyFinanceData(),
    today: options.today,
    viewDate: null,
    notice: null,
    sample: options.sampleData !== undefined,
  };
  const listeners = new Set<() => void>();

  function set(patch: Partial<FinanceState>): void {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  function showNotice(tone: NoticeTone, text: string, action?: Notice['action']): void {
    set({ notice: { id: nextNoticeId++, tone, text, ...(action ? { action } : {}) } });
  }

  /** Runs a repository write; the in-memory state only changes once the write succeeded. */
  async function write(save: () => Promise<void>, apply: (data: FinanceData) => FinanceData): Promise<boolean> {
    try {
      await save();
    } catch (error) {
      showNotice('warning', error instanceof Error && error.name === 'SettingsTooBigError' ? SETTINGS_TOO_BIG : (options.saveFailedText ?? SAVE_FAILED));
      return false;
    }
    set({ data: apply(state.data) });
    return true;
  }

  function recordFor(key: string): { ref: OccurrenceRef; existing: FinanceData['records'][number] | undefined } | null {
    const ref = parseOccurrenceId(key);
    if (!ref) return null;
    return { ref, existing: state.data.records.find((record) => record.id === key) };
  }

  const store: FinanceStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async init() {
      set({ status: 'loading' });
      try {
        const data = await repository.load();
        set({ status: 'ready', data });
      } catch {
        set({ status: 'error' });
        showNotice('warning', options.loadFailedText ?? 'Could not open your saved bills on this device.', {
          label: 'Try again',
          run: () => void store.init(),
        });
      }
    },
    setToday(date) {
      set({ today: date, viewDate: null });
    },
    refreshToday(date) {
      if (date !== state.today) set({ today: date, viewDate: null });
    },
    stepCycle(direction) {
      const shown = cycleContaining(state.data, state.viewDate ?? state.today);
      const target = direction === 1 ? nextCycle(state.data, shown) : prevCycle(state.data, shown);
      set({ viewDate: target.start });
    },
    goToToday() {
      set({ viewDate: null });
    },
    jumpToDate(date) {
      set({ viewDate: date });
    },
    async markDone(key, input) {
      const found = recordFor(key);
      if (!found) return false;
      const record = doneRecord(found.ref, found.existing, { amountCents: input.amountCents, date: input.date });
      return write(() => repository.upsert('records', record), (data) => upsertItem(data, 'records', record));
    },
    async skip(key) {
      const found = recordFor(key);
      if (!found) return false;
      const record = skippedRecord(found.ref, found.existing);
      return write(() => repository.upsert('records', record), (data) => upsertItem(data, 'records', record));
    },
    async unmark(key) {
      const found = recordFor(key);
      if (!found?.existing) return false;
      const cleared = clearedRecord(found.existing);
      if (cleared === null) {
        return write(() => repository.remove('records', key), (data) => removeItem(data, 'records', key));
      }
      return write(() => repository.upsert('records', cleared), (data) => upsertItem(data, 'records', cleared));
    },
    upsert(collection, item) {
      return write(() => repository.upsert(collection, item), (data) => upsertItem(data, collection, item));
    },
    remove(collection, id) {
      return write(() => repository.remove(collection, id), (data) => removeItem(data, collection, id));
    },
    saveSettings(settings) {
      return write(() => repository.saveSettings(settings), (data) => withSettings(data, settings));
    },
    async loadSample(preset) {
      if (!options.sampleData) return false;
      const sample = options.sampleData(state.today, preset);
      const ok = await write(() => repository.replaceAll(sample), () => sample);
      if (ok) set({ viewDate: null });
      return ok;
    },
    showNotice,
    dismissNotice() {
      set({ notice: null });
    },
  };
  return store;
}
