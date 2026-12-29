import type { ReactNode } from 'react';
import { AccountProvider, type AccountView } from './account/AccountContext';
import { AppShell } from './shell/AppShell';
import { FinanceProvider } from './shell/FinanceProvider';
import type { FinanceStore } from './shell/store';

export function App({
  store,
  banner,
  trackDeviceClock = true,
  account = { kind: 'local-only' },
}: {
  store: FinanceStore;
  banner?: ReactNode;
  trackDeviceClock?: boolean;
  account?: AccountView;
}) {
  return (
    <AccountProvider view={account}>
      <FinanceProvider store={store} trackDeviceClock={trackDeviceClock}>
        <AppShell banner={banner} />
      </FinanceProvider>
    </AccountProvider>
  );
}
