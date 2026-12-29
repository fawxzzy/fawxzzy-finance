import { describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../data/memory-repository';
import type { FinanceRepository } from '../data/repository';
import { makeSampleData } from '../domain';
import { createFinanceStore, SETTINGS_TOO_BIG } from './store';

const TODAY = '2027-01-26';
async function ready(sample = true) {
  const repository = createMemoryRepository(makeSampleData('2027-01-18', 'basic'));
  const store = createFinanceStore({ repository, today: TODAY, sampleData: sample ? makeSampleData : undefined });
  await store.init();
  return { store, repository };
}

describe('store', () => {
  it('loads, then marks paid, skips and undoes through the repository', async () => {
    const { store, repository } = await ready();
    expect(store.getState().status).toBe('ready');
    const key = 'bill:sample-car:2027-01-20';
    expect(store.getState().data.records.some((r) => r.id === key)).toBe(false);
    expect(await store.markDone(key, { amountCents: 35000, date: '2027-01-21' })).toBe(true);
    expect((await repository.load()).records.find((r) => r.id === key)?.status).toBe('paid');
    await store.skip(key);
    expect(store.getState().data.records.find((r) => r.id === key)?.status).toBe('skipped');
    await store.unmark(key);
    expect(store.getState().data.records.some((r) => r.id === key)).toBe(false);
    expect((await repository.load()).records.some((r) => r.id === key)).toBe(false);
  });
  it('ignores keys that are not occurrences and unmarking nothing', async () => {
    const { store } = await ready();
    expect(await store.markDone('spend:x', { amountCents: 1, date: '2027-01-01' })).toBe(false);
    expect(await store.skip('nope')).toBe(false);
    expect(await store.unmark('bill:sample-car:2027-01-20')).toBe(false);
  });
  it('steps cycles, returns to today, and resets the view when today changes', async () => {
    const { store } = await ready();
    store.stepCycle(1);
    const next = store.getState().viewDate;
    expect(next).toBe('2027-01-29'); // the cycle after Jan 15 to Jan 28
    store.stepCycle(-1);
    expect(store.getState().viewDate).toBe('2027-01-15');
    store.stepCycle(-1);
    expect((store.getState().viewDate ?? '') < '2027-01-15').toBe(true);
    store.goToToday();
    expect(store.getState().viewDate).toBeNull();
    store.jumpToDate('2027-03-01');
    store.refreshToday(TODAY);
    expect(store.getState().viewDate).toBe('2027-03-01');
    store.refreshToday('2027-01-27');
    expect(store.getState().viewDate).toBeNull();
    store.jumpToDate('2027-03-01');
    store.setToday('2027-02-01');
    expect(store.getState().viewDate).toBeNull();
  });
  it('loads sample data only in sample (test) mode', async () => {
    const { store } = await ready(false);
    expect(await store.loadSample('busy')).toBe(false);
    const test = await ready(true);
    expect(await test.store.loadSample('busy')).toBe(true);
    expect(test.store.getState().data.bills.some((b) => b.id === 'sample-electric')).toBe(true);
  });
  it('keeps state unchanged and says so when a save fails', async () => {
    const base = createMemoryRepository();
    const failing: FinanceRepository = { ...base, upsert: () => Promise.reject(new Error('disk')) };
    const store = createFinanceStore({ repository: failing, today: TODAY });
    await store.init();
    expect(await store.upsert('bills', { id: 'x', name: 'Sample X', amountCents: 1, schedule: { repeats: 'one_time', anchor: TODAY } })).toBe(false);
    expect(store.getState().data.bills).toEqual([]);
    expect(store.getState().notice?.tone).toBe('warning');
    expect(store.getState().notice?.text).toMatch(/Nothing was changed/);
  });
  it('shows an in-flow notice with a retry when loading fails', async () => {
    let attempts = 0;
    const base = createMemoryRepository();
    const flaky: FinanceRepository = { ...base, load: () => (attempts++ === 0 ? Promise.reject(new Error('x')) : base.load()) };
    const store = createFinanceStore({ repository: flaky, today: TODAY });
    await store.init();
    expect(store.getState().status).toBe('error');
    store.getState().notice?.action?.run();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.getState().status).toBe('ready');
  });
  it('notifies subscribers and supports saving settings and removing', async () => {
    const { store } = await ready();
    let calls = 0;
    const off = store.subscribe(() => (calls += 1));
    await store.saveSettings({ ...store.getState().data.settings, allowanceEnabled: true, allowanceCents: 100 });
    await store.remove('bills', 'sample-rent');
    store.showNotice('info', 'hi');
    store.dismissNotice();
    off();
    store.setToday('2027-02-02');
    expect(calls).toBe(4);
    expect(store.getState().data.settings.allowanceEnabled).toBe(true);
    expect(store.getState().data.bills.some((b) => b.id === 'sample-rent')).toBe(false);
  });
});

describe('a save refused because the settings are too big', () => {
  it('says so, not "check your connection", and changes nothing', async () => {
    const repo = createMemoryRepository(makeSampleData('2027-01-18', 'basic'));
    const tooBig = Object.assign(new Error('settings are too big to store'), { name: 'SettingsTooBigError' });
    const store = createFinanceStore({ repository: { ...repo, saveSettings: async () => { throw tooBig; } }, today: '2027-01-18', saveFailedText: 'Check your connection and try again.' });
    await store.init();
    expect(await store.saveSettings({ ...store.getState().data.settings, categories: ['x'] })).toBe(false);
    expect(store.getState().notice?.text).toBe(SETTINGS_TOO_BIG);
    expect(SETTINGS_TOO_BIG).not.toMatch(/connection/i);
  });
});
