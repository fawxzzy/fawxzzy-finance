import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { computeCycle, billsDueByNextPay, cycleContaining, cycleContainsDate, type BillsDueByNextPay, type CycleResult } from '../domain';
import type { Cycle } from '../domain';
import { localToday } from './clock';
import type { FinanceState, FinanceStore } from './store';

const StoreContext = createContext<FinanceStore | null>(null);

export function FinanceProvider({
  store,
  trackDeviceClock = true,
  children,
}: {
  store: FinanceStore;
  /** False in test mode, where the date is whatever the tester set. */
  trackDeviceClock?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    void store.init();
  }, [store]);

  useEffect(() => {
    if (!trackDeviceClock) return;
    // A tab left open overnight must not keep showing yesterday's cycle.
    const refresh = () => {
      if (document.visibilityState === 'visible') store.refreshToday(localToday());
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [store, trackDeviceClock]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useFinanceStore(): FinanceStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useFinanceStore needs a FinanceProvider');
  return store;
}

export function useFinanceState(): FinanceState {
  const store = useFinanceStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export interface CycleView {
  cycle: Cycle;
  result: CycleResult;
  /** True when the cycle on screen holds today. */
  isCurrent: boolean;
  /** The main number; only for the cycle that holds today. */
  billsDue: BillsDueByNextPay | null;
}

/** The cycle on screen and its numbers, all computed by the domain. */
export function useCycleView(): CycleView {
  const { data, today, viewDate } = useFinanceState();
  return useMemo(() => {
    const cycle = cycleContaining(data, viewDate ?? today);
    const isCurrent = cycleContainsDate(cycle, today);
    return {
      cycle,
      result: computeCycle(data, cycle, today),
      isCurrent,
      billsDue: isCurrent ? billsDueByNextPay(data, today) : null,
    };
  }, [data, today, viewDate]);
}
