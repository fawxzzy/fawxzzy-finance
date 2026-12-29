// What the screens may know about the account. Without a provider (local-only builds, test mode, unit
// tests of the screens) the answer is `local-only`, and no sign-in UI renders anywhere.
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { ImportController, ImportState } from './local-import';

export type AccountView =
  /** This build has no sign-in (no Supabase values): everything stays on this device. */
  | { kind: 'local-only' }
  /** Sign-in is available; nobody is signed in. The app works on this device exactly as before. */
  | { kind: 'signed-out'; signIn(): Promise<void> }
  | {
      kind: 'signed-in';
      email: string | null;
      /** account.fawxzzy.com settings for this account. */
      portalUrl: string;
      signOut(): Promise<void>;
      /** Null when this browser has no device data to move (no IndexedDB). */
      importer: ImportController | null;
    };

const LOCAL_ONLY: AccountView = { kind: 'local-only' };
const AccountContext = createContext<AccountView>(LOCAL_ONLY);

export function AccountProvider({ view, children }: { view: AccountView; children: ReactNode }) {
  return <AccountContext.Provider value={view}>{children}</AccountContext.Provider>;
}

export function useAccountView(): AccountView {
  return useContext(AccountContext);
}

const IDLE: ImportState = { phase: 'idle' };
const NEVER = (): (() => void) => () => undefined;

/** The import offer's state; `idle` when there is no importer. */
export function useImportState(importer: ImportController | null): ImportState {
  return useSyncExternalStore(
    importer ? importer.subscribe : NEVER,
    importer ? importer.getState : () => IDLE,
    () => IDLE,
  );
}
