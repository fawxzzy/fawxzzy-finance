import type { ReactNode } from 'react';
import { AppShell } from './shell/AppShell';
import { FinanceProvider } from './shell/FinanceProvider';
import type { FinanceStore } from './shell/store';

export function App({ store, banner, trackDeviceClock = true }: { store: FinanceStore; banner?: ReactNode; trackDeviceClock?: boolean }) {
  return (
    <FinanceProvider store={store} trackDeviceClock={trackDeviceClock}>
      <AppShell banner={banner} />
    </FinanceProvider>
  );
}
