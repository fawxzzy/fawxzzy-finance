// The ONE door to stored data. Screens and the store only talk to this interface. Implementations:
// in-memory, IndexedDB, and Supabase schema `finance` per signed-in account (supabase-repository.ts).
import type { FinanceData, Settings } from '../domain';
import type { CollectionItem, CollectionName } from './mutations';

export interface FinanceRepository {
  /** Everything stored; an empty FinanceData when nothing was saved yet. */
  load(): Promise<FinanceData>;
  /** Insert or replace by `id`. */
  upsert<K extends CollectionName>(collection: K, item: CollectionItem<K>): Promise<void>;
  remove(collection: CollectionName, id: string): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  /** Replace everything (test mode sample loads, imports, resets). */
  replaceAll(data: FinanceData): Promise<void>;
}
