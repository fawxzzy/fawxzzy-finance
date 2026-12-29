// IndexedDB repository: one object store per collection (keyPath `id`) plus a `settings` store.
// Stays on this device until the Supabase adapter lands; it is the real-user default today.
import type { FinanceData, Settings } from '../domain';
import type { FinanceRepository } from './repository';
import { COLLECTION_NAMES, cloneData, emptyFinanceData, type CollectionItem, type CollectionName } from './mutations';

export const DB_NAME = 'fawxzzy-finance';
export const DB_VERSION = 1;
const SETTINGS_STORE = 'settings';
const SETTINGS_KEY = 'settings';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of COLLECTION_NAMES) db.createObjectStore(name, { keyPath: 'id' });
      db.createObjectStore(SETTINGS_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
  });
}

export function createIndexedDbRepository(factory: IDBFactory = indexedDB): FinanceRepository {
  const opened = open(factory);
  return {
    async load() {
      const db = await opened;
      const tx = db.transaction([...COLLECTION_NAMES, SETTINGS_STORE], 'readonly');
      const data = emptyFinanceData();
      const lists = await Promise.all(COLLECTION_NAMES.map((name) => request(tx.objectStore(name).getAll())));
      COLLECTION_NAMES.forEach((name, index) => {
        (data[name] as unknown[]) = lists[index] ?? [];
      });
      const settings = (await request(tx.objectStore(SETTINGS_STORE).get(SETTINGS_KEY))) as Settings | undefined;
      if (settings) data.settings = settings;
      return data;
    },
    async upsert<K extends CollectionName>(collection: K, item: CollectionItem<K>) {
      const db = await opened;
      const tx = db.transaction(collection, 'readwrite');
      tx.objectStore(collection).put(cloneData(item));
      await done(tx);
    },
    async remove(collection: CollectionName, id: string) {
      const db = await opened;
      const tx = db.transaction(collection, 'readwrite');
      tx.objectStore(collection).delete(id);
      await done(tx);
    },
    async saveSettings(settings: Settings) {
      const db = await opened;
      const tx = db.transaction(SETTINGS_STORE, 'readwrite');
      tx.objectStore(SETTINGS_STORE).put(cloneData(settings), SETTINGS_KEY);
      await done(tx);
    },
    async replaceAll(data: FinanceData) {
      const db = await opened;
      const tx = db.transaction([...COLLECTION_NAMES, SETTINGS_STORE], 'readwrite');
      for (const name of COLLECTION_NAMES) {
        const store = tx.objectStore(name);
        store.clear();
        for (const item of data[name] as readonly object[]) store.put(cloneData(item));
      }
      const settings = tx.objectStore(SETTINGS_STORE);
      settings.clear();
      settings.put(cloneData(data.settings), SETTINGS_KEY);
      await done(tx);
    },
  };
}

/** IndexedDB can be missing or refuse to open (private modes, blocked storage). */
export function isIndexedDbAvailable(scope: { indexedDB?: IDBFactory } = globalThis): boolean {
  return typeof scope.indexedDB !== 'undefined' && scope.indexedDB !== null;
}
