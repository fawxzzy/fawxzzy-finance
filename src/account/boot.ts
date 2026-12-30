// Start-up when the build has sign-in: finish a pending account.fawxzzy.com redirect, then either run the
// app on this device (nobody signed in: today's behaviour, the very same local store) or on the signed-in
// account (every read and write through the per-account Supabase repository; RLS scopes it).
//
// Switching accounts is a page reload, never an in-memory swap: the account's data lives only in memory and in
// Supabase (never in IndexedDB or any cache), so a reload leaves nothing of one account visible to the next.
import { AccountAuthError, createAccountClient, type AccountAuthErrorCategory, type AccountClient, type AccountClientOptions } from '@fawxzzy/app-kit/auth';
import { hasPendingSignIn } from '../install/bypass';
import { isAuthCallback } from '../install/gatePolicy';
import { RETURN_NOTICE_CATEGORY } from './returnNotice';
import { recordExplicitSignOut, runSignedOutLaunch, type LaunchContext } from './signedOutLaunch';
import type { FinanceRepository } from '../data/repository';
import { createSupabaseRepository, type FinanceDb } from '../data/supabase-repository';
import { navigate } from '../shell/router';
import { createFinanceStore, type FinanceStore } from '../shell/store';
import type { AccountView } from './AccountContext';
import type { AccountConfig } from './config';
import { createImportController } from './local-import';
import { withReachability } from './reachability';
import { createFinanceDb } from './remote';
import { createSyncTracker } from './sync-status';

/** Plain words for every way a sign-in can end without a session. */
export const SIGN_IN_PROBLEM: Record<AccountAuthErrorCategory, string> = {
  storage_unavailable: 'This browser is blocking site storage, so it cannot keep you signed in. Allow site data or leave private mode, then try again.',
  authorization_unavailable: 'The account service did not answer. Check your connection and try again.',
  callback_malformed: 'Could not finish signing in. Please try again.',
  callback_rejected: 'Sign-in was cancelled or refused, so you are still using this device only. Try again whenever you like.',
  state_mismatch: 'That sign-in was started in another tab or window, so it was ignored. Please sign in again here.',
  pending_expired: 'That sign-in took too long and expired. Please sign in again.',
  exchange_failed: 'Could not finish signing in. Check your connection and try again; the sign-in code only works once.',
};

/** A sign-in return with no record of the sign-in in this window (see bootWithAccount). */
export const SIGN_IN_LOST = 'Signing in did not finish in this window, so you are still using this device only. Tap Sign in to try again.';
export const SIGNED_OUT_ELSEWHERE = 'You were signed out, so changes made after that were not saved. Sign in again to carry on.';
export const LOAD_FAILED = 'Could not open your bills from your account.';
export const SAVE_FAILED_ACCOUNT = 'Could not save that to your account, so nothing was changed. Check your connection and try again.';
export const IMPORT_OFFER_NOTICE = 'This device holds bills from before you signed in. Settings lets you move them into your account or start fresh.';
export const SIGNED_OUT_FLAG = 'fawxzzy.finance.signed-out-elsewhere.v1';

/** Where sign-in sends people back to: Settings, where the import offer and the account section live. */
export const SIGN_IN_RETURN_PATH = '/settings';

export interface AccountBootDeps {
  /** Builds the same-as-today local store; called only when nobody is signed in. */
  localStore(): FinanceStore;
  /** The device's own repository, for the import offer; null when this browser has no IndexedDB. */
  local: FinanceRepository | null;
  today: string;
  /** Injection points for tests; each defaults to the real browser object. */
  account?: AccountClient;
  db?: FinanceDb;
  location?: Pick<Location, 'reload'>;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  isOnline?: () => boolean;
  events?: Pick<Window, 'addEventListener'>;
  /**
   * This launch (installed or not, first URL, storage), from src/shell/bootstrap.tsx. With it a signed-out launch of
   * the installed app leaves for the account host by itself (src/account/signedOutLaunch.ts); without it (unit tests
   * of other paths) the boot never navigates on its own.
   */
  launch?: LaunchContext;
}

export interface AccountBoot {
  store: FinanceStore;
  view: AccountView;
  /** True when the boot started the automatic sign-in hand-off: the page is on its way to the account host. */
  leaving: boolean;
}

/** The one place Finance's account client is built: the app id, the registered client and redirect, the project. */
export function createFinanceAccountClient(config: AccountConfig, runtime?: AccountClientOptions['runtime']): AccountClient {
  return createAccountClient({ appId: 'finance', clientId: config.clientId, redirectUri: config.redirectUri, supabaseUrl: config.supabaseUrl, runtime });
}

export async function bootWithAccount(config: AccountConfig, deps: AccountBootDeps): Promise<AccountBoot> {
  const account = deps.account ?? createFinanceAccountClient(config);
  const location = deps.location ?? window.location;
  const session$ = deps.sessionStorage ?? window.sessionStorage;
  const isOnline = deps.isOnline ?? (() => navigator.onLine);
  const events = deps.events ?? window;

  let problem: string | undefined;
  // Read before the kit consumes the return: a sign-in return that arrives with NO pending record at all means this
  // window lost its sessionStorage on the way (suspected for iOS home-screen apps; device-only, unverified), which the
  // kit reports as a state mismatch. Say what actually happened instead of "started in another tab".
  // The launch context carries the same sessionStorage the kit writes its pending record to; without it, no claim.
  const hadPending = deps.launch ? hasPendingSignIn(deps.launch.session ?? undefined) : true;
  try {
    const result = await account.handleRedirect();
    if (result.status === 'signed-in') window.history.replaceState(null, '', result.returnPath);
    if (result.status === 'failed') problem = result.category === 'state_mismatch' && !hadPending ? SIGN_IN_LOST : SIGN_IN_PROBLEM[result.category];
  } catch {
    problem = SIGN_IN_PROBLEM.authorization_unavailable;
  }
  // The account host stopped this sign-in and sent the person back with ?notice= (src/account/returnNotice.ts, read
  // and stripped in readLaunchContext). A sign-in return on the same URL wins: it was already ignored there.
  const returnNotice = deps.launch?.returnNotice ?? null;
  if (problem === undefined && returnNotice !== null) problem = SIGN_IN_PROBLEM[RETURN_NOTICE_CATEGORY[returnNotice]];

  const signIn = async (): Promise<void> => {
    await account.signIn(SIGN_IN_RETURN_PATH);
  };

  const session = account.getSession();
  const launch = deps.launch;
  if (launch) {
    // A signed-out launch of the installed app: hand off to the account host, the same call as the Settings button.
    const handoff = await runSignedOutLaunch({
      launch,
      hasSession: session !== null,
      oauthCallback: isAuthCallback(launch.search),
      signInProblem: problem !== undefined,
      redirectUri: config.redirectUri,
      begin: (returnPath) => account.signIn(returnPath),
    });
    if (handoff.status === 'navigating') {
      // The page is leaving; main.tsx keeps the splash up (and opens the app if the navigation never happens).
      return { store: deps.localStore(), view: { kind: 'signed-out', signIn }, leaving: true };
    }
    if (handoff.status === 'failed') {
      problem = SIGN_IN_PROBLEM[handoff.error instanceof AccountAuthError ? handoff.error.category : 'authorization_unavailable'];
    }
  }
  if (!session) {
    const store = deps.localStore();
    let ended: string | null = null;
    try {
      ended = session$.getItem(SIGNED_OUT_FLAG);
      session$.removeItem(SIGNED_OUT_FLAG);
    } catch {
      ended = null;
    }
    const text = problem ?? (ended !== null ? SIGNED_OUT_ELSEWHERE : undefined);
    if (text) store.showNotice('warning', text, { label: 'Sign in', run: () => void signIn().catch(() => undefined) });
    // Signed in later in another tab: this tab starts over on the account.
    account.onChange((next) => {
      if (next) location.reload();
    });
    return { store, view: { kind: 'signed-out', signIn }, leaving: false };
  }

  const userId = session.user.id;
  const tracker = createSyncTracker({ isOnline });
  const remote = tracker.wrap(withReachability(createSupabaseRepository({ db: deps.db ?? createFinanceDb(config, account.getAccessToken), userId }), isOnline));
  const store = createFinanceStore({ repository: remote, today: deps.today, loadFailedText: LOAD_FAILED, saveFailedText: SAVE_FAILED_ACCOUNT });

  const importer = deps.local
    ? createImportController({ local: deps.local, remote, storage: deps.storage ?? window.localStorage, userId, onMoved: () => void store.init() })
    : null;

  // Look at the device's own data once the account has loaded, and say so where people will see it.
  if (importer) {
    let looked = false;
    store.subscribe(() => {
      if (looked || store.getState().status !== 'ready') return;
      looked = true;
      void importer.inspect().then(() => {
        if (importer.getState().phase === 'offer') {
          store.showNotice('info', IMPORT_OFFER_NOTICE, {
            label: 'Choose',
            run: () => navigate(SIGN_IN_RETURN_PATH),
          });
        }
      });
    });
  }

  // Once the offer is answered (moved, started fresh) its reminder must not linger.
  importer?.subscribe(() => {
    if (importer.getState().phase !== 'offer' && store.getState().notice?.text === IMPORT_OFFER_NOTICE) store.dismissNotice();
  });

  // Back online after a failed open: try once more by itself.
  events.addEventListener('online', () => {
    tracker.controller.refresh();
    if (store.getState().status === 'error') void store.init();
  });
  events.addEventListener('offline', () => tracker.controller.refresh());

  // Signed out here, signed out in another tab, or a different account signed in: start over from the top.
  let signingOut = false;
  account.onChange((next) => {
    if (next?.user.id === userId) return;
    if (!signingOut && next === null) {
      try {
        session$.setItem(SIGNED_OUT_FLAG, '1');
      } catch {
        // The notice is a courtesy; the reload below still ends the session on screen.
      }
    }
    location.reload();
  });

  return {
    store,
    leaving: false,
    view: {
      kind: 'signed-in',
      email: session.user.email,
      portalUrl: account.getPortalUrl('account'),
      importer,
      sync: tracker.controller,
      async signOut() {
        signingOut = true;
        // Chosen here: the next launches stay in the app (no automatic sign-in) until this person signs in again.
        recordExplicitSignOut(launch?.local, launch?.now() ?? Date.now());
        await account.signOut();
      },
    },
  };
}
