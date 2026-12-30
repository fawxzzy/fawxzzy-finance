// window.__finance: the handle Claude (or a Playwright script) uses to drive test mode on any device.
import { addDays, SAMPLE_PRESETS, type IsoDate, type SamplePreset } from '../domain';
import type { FinanceStore } from '../shell/store';
import type { TestAccount, TestAccountState } from './account-states';
import { TEST_ACCOUNT_STATES } from './account-states';
import { runPlaythrough, type PlaythroughReport } from './playthrough';

export interface TestHooks {
  state(): ReturnType<FinanceStore['getState']>;
  setToday(date: IsoDate): void;
  addDays(days: number): void;
  loadSample(preset: SamplePreset): Promise<boolean>;
  stepCycle(direction: 1 | -1): void;
  goToToday(): void;
  playthrough(): Promise<PlaythroughReport>;
  presets: readonly SamplePreset[];
  /** Settings > Your account in any state (no server, no token). */
  setAccount(state: TestAccountState): void;
  accountState(): TestAccountState;
  accountStates: readonly TestAccountState[];
}

export function createTestHooks(store: FinanceStore, account?: TestAccount): TestHooks {
  return {
    state: () => store.getState(),
    setToday: (date) => store.setToday(date),
    addDays: (days) => store.setToday(addDays(store.getState().today, days)),
    loadSample: (preset) => store.loadSample(preset),
    stepCycle: (direction) => store.stepCycle(direction),
    goToToday: () => store.goToToday(),
    playthrough: () => runPlaythrough(store),
    presets: SAMPLE_PRESETS,
    setAccount: (state) => account?.set(state),
    accountState: () => account?.state() ?? 'local-only',
    accountStates: TEST_ACCOUNT_STATES,
  };
}
