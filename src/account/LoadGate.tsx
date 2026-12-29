// Signed in, the screens read the account over the network. This is what stands in for them when that fails or
// drags: a plain in-flow message with a 44 px retry, never a blank spinner and never an empty app that looks like
// the account has no data. Local-only and signed-out apps never render it.
import { useEffect, useState, type ReactNode } from 'react';
import { useFinanceState, useFinanceStore } from '../shell/FinanceProvider';
import { useAccountView } from './AccountContext';

/** A load that takes longer than this gets a "still trying" line. */
export const SLOW_LOAD_MS = 2500;

export function LoadFailed({ offline, onRetry, onSignOut }: { offline: boolean; onRetry: () => void; onSignOut: () => void }) {
  return (
    <div className="notice notice-warning load-gate" role="status" aria-live="polite" data-testid="account-load-failed">
      <p className="notice-text">
        {offline
          ? 'You are offline, so your bills cannot open yet. They are safe in your account, and this opens by itself when you are back online.'
          : 'Could not reach your account. Your bills are safe there and nothing was changed. Check your connection and try again.'}
      </p>
      <div className="notice-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
        <button type="button" className="btn btn-quiet" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </div>
  );
}

function SlowHint() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return null;
  return (
    <p className="group-note load-gate-slow" role="status" aria-live="polite" data-testid="account-load-slow">
      Still reaching your account. This is taking longer than usual; your bills are not lost.
    </p>
  );
}

/** Wraps a screen. Returns the failure panel instead of it when a signed-in load failed. */
export function AccountLoadGate({ children }: { children: ReactNode }) {
  const account = useAccountView();
  const store = useFinanceStore();
  const { status } = useFinanceState();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (account.kind !== 'signed-in') return <>{children}</>;
  if (status === 'error') return <LoadFailed offline={!online} onRetry={() => void store.init()} onSignOut={() => void account.signOut()} />;
  return (
    <>
      {status === 'loading' ? <SlowHint /> : null}
      {children}
    </>
  );
}
