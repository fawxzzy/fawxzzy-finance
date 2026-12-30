// Test-mode startup: an in-memory repository seeded with made-up sample bills, a visible banner,
// and window.__finance. This file is only ever loaded through a dynamic import behind the build gate.
import { createMemoryRepository } from '../data/memory-repository';
import { makeSampleData } from '../domain';
import { localToday } from '../shell/clock';
import { createFinanceStore } from '../shell/store';
import type { Boot } from '../shell/bootstrap';
import { parseTestParams } from './gate';
import { createTestAccount, parseAccountState } from './account-states';
import { createTestHooks } from './hooks';
import { TestBanner } from './TestBanner';

export function bootTestMode(search: string): Boot {
  const params = parseTestParams(search);
  const today = params.today ?? localToday();
  const repository = createMemoryRepository(makeSampleData(today, params.preset ?? 'basic'));
  const store = createFinanceStore({ repository, today, sampleData: makeSampleData });
  const account = createTestAccount(store, parseAccountState(search));
  (window as unknown as { __finance: unknown }).__finance = createTestHooks(store, account);
  return { store, banner: <TestBanner account={account} />, trackDeviceClock: false, accountSource: account };
}
