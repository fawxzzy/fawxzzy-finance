import { describe, expect, it } from 'vitest';
import { makeSampleData } from '../domain';
import { createMemoryRepository } from '../data/memory-repository';
import { createFinanceStore } from '../shell/store';
import { askedForTestMode, parseTestParams, testModeAllowed } from './gate';
import { createTestHooks } from './hooks';
import { runPlaythrough } from './playthrough';

describe('test mode gate', () => {
  it('needs both an allowing build and the query', () => {
    const base = { dev: false, buildFlag: undefined, search: '?test=1' };
    expect(testModeAllowed(base)).toBe(false); // production build, even with the query
    expect(testModeAllowed({ ...base, dev: true })).toBe(true);
    expect(testModeAllowed({ ...base, buildFlag: '1' })).toBe(true);
    expect(testModeAllowed({ ...base, buildFlag: '0' })).toBe(false);
    expect(testModeAllowed({ ...base, testerOk: true })).toBe(true);
    expect(testModeAllowed({ dev: true, buildFlag: '1', search: '' })).toBe(false); // build allows, page did not ask
    expect(testModeAllowed({ dev: true, buildFlag: '1', search: '?test=0' })).toBe(false);
  });
  it('accepts ?test=1 and ?testmode', () => {
    expect(askedForTestMode('?test=1')).toBe(true);
    expect(askedForTestMode('?testmode')).toBe(true);
    expect(askedForTestMode('?x=1')).toBe(false);
  });
  it('reads a start date and sample preset, ignoring bad values', () => {
    expect(parseTestParams('?test=1&today=2027-01-20&sample=busy')).toEqual({ today: '2027-01-20', preset: 'busy' });
    expect(parseTestParams('?today=2027-13-40&sample=evil')).toEqual({});
  });
});

describe('scripted playthrough (headless)', () => {
  it('passes every step against the same store the screens use', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18', sampleData: makeSampleData });
    await store.init();
    const report = await runPlaythrough(store);
    expect(report.steps.filter((step) => !step.ok)).toEqual([]);
    expect(report.steps.length).toBeGreaterThanOrEqual(10);
    expect(report.ok).toBe(true);
  });
  it('is reachable through the window hooks', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(), today: '2027-01-18', sampleData: makeSampleData });
    await store.init();
    const hooks = createTestHooks(store);
    hooks.setToday('2027-02-01');
    hooks.addDays(2);
    expect(hooks.state().today).toBe('2027-02-03');
    expect(await hooks.loadSample('overdue')).toBe(true);
    hooks.stepCycle(1);
    expect(hooks.state().viewDate).not.toBeNull();
    hooks.goToToday();
    expect(hooks.state().viewDate).toBeNull();
    expect((await hooks.playthrough()).ok).toBe(true);
  });
});
