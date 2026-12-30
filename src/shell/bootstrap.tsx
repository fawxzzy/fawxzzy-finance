// Decides what the app starts with: the real IndexedDB-backed store, or (only when the build and the
// page both allow it) the throwaway test-mode store.
import type { ReactNode } from 'react';
import { createIndexedDbRepository, isIndexedDbAvailable } from '../data/indexeddb-repository';
import { createMemoryRepository } from '../data/memory-repository';
import { readAccountConfig, type AccountConfig } from '../account/config';
import type { AccountSource, AccountView } from '../account/AccountContext';
import { captureAndScrubReturnNotice } from '../account/returnNotice';
import type { LaunchContext } from '../account/signedOutLaunch';
import { isAuthCallback } from '../install/gatePolicy';
import { testModeAllowed } from '../testmode/gate';
import { localToday } from './clock';
import { createFinanceStore, type FinanceStore } from './store';

export interface Boot {
  store: FinanceStore;
  banner?: ReactNode;
  /** False in test mode, where the date is whatever the tester set. */
  trackDeviceClock: boolean;
  /** Absent in local-only builds and test mode: no sign-in UI at all. */
  account?: AccountView;
  /** Test mode only: an account view that can change while the app runs (the Test tools account switcher). */
  accountSource?: AccountSource;
  /** The boot started the automatic sign-in hand-off (installed app, signed out): the page is leaving for the account host. */
  leaving?: boolean;
}

/** What createBoot needs to know about this launch beyond the URL; main.tsx reads it from the kit install controller. */
export interface LaunchInput {
  standalone: boolean;
}

const safeStorage = (read: () => Storage): Storage | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

/**
 * This launch, read once from the first URL before the account client consumes a sign-in return. The account host's
 * `?notice=` (a stopped sign-in) is read and stripped here, before anything else runs (Mazer reads it the same way,
 * before its boot); a sign-in return on the same URL wins, so then the key is only stripped.
 */
export function readLaunchContext({ standalone }: LaunchInput): LaunchContext {
  const search = window.location.search;
  return {
    standalone,
    search,
    returnNotice: captureAndScrubReturnNotice(window.location, window.history, { ignore: isAuthCallback(search) }),
    origin: window.location.origin,
    path: window.location.pathname,
    local: safeStorage(() => window.localStorage),
    session: safeStorage(() => window.sessionStorage),
    now: () => Date.now(),
  };
}

/** Null (local-only) unless the build carries both Supabase values; a malformed value also means local-only. */
function accountConfig(): AccountConfig | null {
  try {
    return readAccountConfig(import.meta.env);
  } catch {
    return null;
  }
}

/**
 * The device-only app with no account at all: what "Continue without an account" on the boot recovery screen opens
 * when the normal boot hung or failed (src/boot/start.ts). Same local store as a signed-out boot.
 */
export function createLocalBoot(): Boot {
  return { store: localBootParts().localStore(), trackDeviceClock: true };
}

function localBootParts() {
  const persistent = isIndexedDbAvailable();
  const localRepository = persistent ? createIndexedDbRepository() : createMemoryRepository();
  const localStore = (): FinanceStore => {
    const store = createFinanceStore({ repository: localRepository, today: localToday() });
    if (!persistent) {
      store.showNotice('info', 'This browser cannot keep data between visits, so changes last until you close the page.');
    }
    return store;
  };
  return { persistent, localRepository, localStore };
}

export async function createBoot(launchInput: LaunchInput = { standalone: false }): Promise<Boot> {
  // Literal build checks so a production build (no flag) drops the test-mode chunk entirely.
  if (import.meta.env.DEV || import.meta.env.VITE_TEST_MODE === '1') {
    if (testModeAllowed({ dev: import.meta.env.DEV, buildFlag: import.meta.env.VITE_TEST_MODE, search: window.location.search })) {
      const { bootTestMode } = await import('../testmode/boot');
      return bootTestMode(window.location.search);
    }
  }
  const launch = readLaunchContext(launchInput);
  const { persistent, localRepository, localStore } = localBootParts();
  const config = accountConfig();
  if (config) {
    // Loaded only when the build has sign-in, so a local-only build carries none of it at run time.
    const { bootWithAccount } = await import('../account/boot');
    const started = await bootWithAccount(config, { localStore, local: persistent ? localRepository : null, today: localToday(), launch });
    return { store: started.store, trackDeviceClock: true, account: started.view, leaving: started.leaving };
  }
  return { store: localStore(), trackDeviceClock: true };
}
