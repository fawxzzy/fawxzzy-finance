// Pure updates of FinanceData. Every repository applies these, so memory, IndexedDB and a later
// Supabase adapter agree on what an upsert or a remove means. Money is integer cents, dates YYYY-MM-DD.
import type { FinanceData, Settings } from '../domain';

/** The lists inside FinanceData that hold items with an `id`. */
export type CollectionName = 'accounts' | 'bills' | 'paychecks' | 'setAsides' | 'records' | 'spendLog';
export type CollectionItem<K extends CollectionName> = FinanceData[K][number];

export const COLLECTION_NAMES: readonly CollectionName[] = [
  'accounts',
  'bills',
  'paychecks',
  'setAsides',
  'records',
  'spendLog',
];

export const DEFAULT_SETTINGS: Settings = {
  allowanceEnabled: false,
  allowanceCents: 0,
  reminderDaysBefore: 2,
  remindersEnabled: true,
};

export function emptyFinanceData(): FinanceData {
  return {
    accounts: [],
    bills: [],
    paychecks: [],
    setAsides: [],
    records: [],
    settings: { ...DEFAULT_SETTINGS },
    spendLog: [],
  };
}

/** Deep copy; FinanceData is plain JSON, so this is exact. */
export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Insert or replace by `id`, keeping the position of an existing item. */
export function upsertItem<K extends CollectionName>(
  data: FinanceData,
  collection: K,
  item: CollectionItem<K>,
): FinanceData {
  const list = data[collection] as readonly CollectionItem<K>[];
  const at = list.findIndex((existing) => existing.id === item.id);
  const next = at === -1 ? [...list, item] : list.map((existing, index) => (index === at ? item : existing));
  return { ...data, [collection]: next };
}

export function removeItem(data: FinanceData, collection: CollectionName, id: string): FinanceData {
  const list = data[collection] as readonly { id: string }[];
  return { ...data, [collection]: list.filter((item) => item.id !== id) };
}

export function withSettings(data: FinanceData, settings: Settings): FinanceData {
  return { ...data, settings };
}
