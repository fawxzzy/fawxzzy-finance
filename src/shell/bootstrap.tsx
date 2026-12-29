// Decides what the app starts with: the real IndexedDB-backed store, or (only when the build and the
// page both allow it) the throwaway test-mode store.
import type { ReactNode } from 'react';
import { createIndexedDbRepository, isIndexedDbAvailable } from '../data/indexeddb-repository';
import { createMemoryRepository } from '../data/memory-repository';
import { testModeAllowed } from '../testmode/gate';
import { localToday } from './clock';
import { createFinanceStore, type FinanceStore } from './store';

export interface Boot {
  store: FinanceStore;
  banner?: ReactNode;
  /** False in test mode, where the date is whatever the tester set. */
  trackDeviceClock: boolean;
}

export async function createBoot(): Promise<Boot> {
  // Literal build checks so a production build (no flag) drops the test-mode chunk entirely.
  if (import.meta.env.DEV || import.meta.env.VITE_TEST_MODE === '1') {
    if (testModeAllowed({ dev: import.meta.env.DEV, buildFlag: import.meta.env.VITE_TEST_MODE, search: window.location.search })) {
      const { bootTestMode } = await import('../testmode/boot');
      return bootTestMode(window.location.search);
    }
  }
  const persistent = isIndexedDbAvailable();
  const store = createFinanceStore({
    repository: persistent ? createIndexedDbRepository() : createMemoryRepository(),
    today: localToday(),
  });
  if (!persistent) {
    store.showNotice('info', 'This browser cannot keep data between visits, so changes last until you close the page.');
  }
  return { store, trackDeviceClock: true };
}
