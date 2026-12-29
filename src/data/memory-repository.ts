// In-memory repository: used by test mode (nothing is ever saved) and by unit tests.
import type { FinanceData, Settings } from '../domain';
import type { FinanceRepository } from './repository';
import {
  cloneData,
  emptyFinanceData,
  removeItem,
  upsertItem,
  withSettings,
  type CollectionItem,
  type CollectionName,
} from './mutations';

export function createMemoryRepository(initial?: FinanceData): FinanceRepository {
  let data: FinanceData = initial ? cloneData(initial) : emptyFinanceData();
  return {
    load: () => Promise.resolve(cloneData(data)),
    upsert<K extends CollectionName>(collection: K, item: CollectionItem<K>) {
      data = upsertItem(data, collection, cloneData(item));
      return Promise.resolve();
    },
    remove(collection: CollectionName, id: string) {
      data = removeItem(data, collection, id);
      return Promise.resolve();
    },
    saveSettings(settings: Settings) {
      data = withSettings(data, cloneData(settings));
      return Promise.resolve();
    },
    replaceAll(next: FinanceData) {
      data = cloneData(next);
      return Promise.resolve();
    },
  };
}
