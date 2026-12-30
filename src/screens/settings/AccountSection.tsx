// Settings > Your account: sign in with the shared Fawxzzy account, see who is signed in and how the link to the
// account is doing, move this device's earlier data into the account (once), open the portal (Manage account),
// sign out. Renders nothing in local-only builds (no sign-in exists there). Account management itself (email,
// password, sign out everywhere, delete) lives on account.fawxzzy.com, the way Fitness and Mazer do it.
import { useState } from 'react';
import { SIGN_IN_PROBLEM } from '../../account/boot';
import { useAccountView, useImportState, useSyncState } from '../../account/AccountContext';
import { describeSync, type SyncController } from '../../account/sync-status';
import { describeCounts, totalOf, type ImportController, type ImportState } from '../../account/local-import';
import { useFinanceStore } from '../../shell/FinanceProvider';
import { InlineNotice } from '../../ui/Notice';

function ImportOffer({ state, importer }: { state: Extract<ImportState, { phase: 'offer' }>; importer: ImportController }) {
  const device = describeCounts(state.device);
  const account = totalOf(state.account) === 0 ? null : describeCounts(state.account);
  return (
    <div className="set-import" role="group" aria-labelledby="set-import-title">
      <h3 id="set-import-title" className="set-import-title">
        Bring this device&apos;s bills along?
      </h3>
      <p className="group-note">
        Before you signed in, this device kept {device || 'your settings'}
        {device && state.settings ? ' and your settings' : ''}. You can move it into your account now, or start fresh with only what your account
        holds.
      </p>
      <p className="group-note" data-testid="import-account-counts">
        {account === null ? 'Your account is empty so far, so nothing there will be mixed in.' : `Your account already holds ${account}. Moving adds to it and could overwrite an item that has the same id.`}
        {state.settings && state.accountHasSettings ? ' Your account keeps its own settings.' : ''}
      </p>
      <p className="group-note">Either way the copy on this device stays where it is.</p>
      {state.problem ? <InlineNotice>{state.problem}</InlineNotice> : null}
      <div className="set-import-actions">
        <button type="button" className="btn btn-primary" onClick={() => void importer.move()}>
          {state.problem ? 'Try moving again' : 'Move this device’s data into my account'}
        </button>
        <button type="button" className="btn" onClick={() => importer.startFresh()}>
          Start fresh
        </button>
      </div>
    </div>
  );
}

function ImportStatus({ importer }: { importer: ImportController }) {
  const state = useImportState(importer);
  if (state.phase === 'checking') return <p className="group-note">Looking at what this device holds…</p>;
  if (state.phase === 'working') return <p className="group-note" role="status">Moving your data into your account…</p>;
  if (state.phase === 'moved') {
    return (
      <InlineNotice tone="info">
        {`Moved ${state.moved} ${state.moved === 1 ? 'item' : 'items'} into your account.${state.kept > 0 ? ` ${state.kept} set-aside${state.kept === 1 ? '' : 's'} without a target account stayed on this device only.` : ''} The copy on this device is untouched.`}
      </InlineNotice>
    );
  }
  if (state.phase === 'offer') return <ImportOffer state={state} importer={importer} />;
  return null;
}

const SIGN_OUT_FAILED = 'Could not sign out. Nothing changed, so you are still signed in. Please try again.';

function SyncLine({ sync }: { sync: SyncController | null | undefined }) {
  const state = useSyncState(sync);
  const line = describeSync(state);
  // A warning is an in-flow notice (never red text); a calm status is a plain note.
  if (line.tone === 'warning') return <InlineNotice>{line.text}</InlineNotice>;
  return (
    <p className="group-note" role="status" data-testid="sync-status" data-sync-state={state.kind}>
      {line.text}
    </p>
  );
}

export function AccountSection() {
  const account = useAccountView();
  const store = useFinanceStore();
  const [busy, setBusy] = useState(false);
  if (account.kind === 'local-only') return null;

  async function run(start: () => Promise<void>, failed?: string) {
    setBusy(true);
    try {
      await start();
    } catch (error) {
      const category = (error as { category?: keyof typeof SIGN_IN_PROBLEM }).category;
      store.showNotice('warning', failed ?? SIGN_IN_PROBLEM[category ?? 'authorization_unavailable']);
      setBusy(false);
    }
  }

  if (account.kind === 'signed-out') {
    return (
      <section className="group" aria-labelledby="set-account-title">
        <h2 id="set-account-title" className="group-title">
          Your account
        </h2>
        <p className="group-note" role="status" data-testid="sync-status" data-sync-state="local-only">
          Saved on this device only.
        </p>
        <p className="group-note">
          Sign in with your Fawxzzy account to keep your bills safe in one place and open them on any phone. Until you do, everything stays on
          this device, exactly as it is now.
        </p>
        <button type="button" className="btn btn-primary set-add" disabled={busy} onClick={() => void run(account.signIn)}>
          Sign in with Fawxzzy account
        </button>
      </section>
    );
  }

  return (
    <section className="group" aria-labelledby="set-account-title">
      <h2 id="set-account-title" className="group-title">
        Your account
      </h2>
      <p className="group-note" data-testid="account-email">
        {account.email ? `Signed in as ${account.email}.` : 'Signed in.'} Your bills live in your account and open while you are online.
      </p>
      <SyncLine sync={account.sync} />
      {account.importer ? <ImportStatus importer={account.importer} /> : null}
      <div className="set-account-actions">
        <a className="btn set-link" href={account.portalUrl}>
          Manage account
        </a>
        <button type="button" className="btn" disabled={busy} onClick={() => void run(account.signOut, SIGN_OUT_FAILED)}>
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
      <p className="group-note">
        Manage account opens account.fawxzzy.com, where your email, password and sign-out-everywhere live. Signing out takes your account&apos;s
        bills off this screen. What this device kept on its own is still here.
      </p>
    </section>
  );
}
