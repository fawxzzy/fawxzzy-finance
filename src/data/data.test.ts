import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { Bill, FinanceData, OccurrenceRecord } from '../domain';
import { makeSampleData } from '../domain';
import { createIndexedDbRepository, isIndexedDbAvailable } from './indexeddb-repository';
import { createMemoryRepository } from './memory-repository';
import { emptyFinanceData, removeItem, upsertItem, withSettings } from './mutations';
import type { FinanceRepository } from './repository';

const bill = (id: string, amountCents: number): Bill => ({
  id,
  name: `Sample ${id}`,
  amountCents,
  schedule: { repeats: 'monthly', anchor: '2027-01-05', dayOfMonth: 5 },
});
const record: OccurrenceRecord = {
  id: 'bill:b1:2027-01-05',
  kind: 'bill',
  templateId: 'b1',
  scheduledDate: '2027-01-05',
  status: 'paid',
  actualAmountCents: 1234,
  actualDate: '2027-01-06',
};

describe('mutations', () => {
  it('upserts by id, keeping position, and removes', () => {
    let data = upsertItem(emptyFinanceData(), 'bills', bill('a', 100));
    data = upsertItem(data, 'bills', bill('b', 200));
    data = upsertItem(data, 'bills', bill('a', 150));
    expect(data.bills.map((b) => [b.id, b.amountCents])).toEqual([['a', 150], ['b', 200]]);
    expect(removeItem(data, 'bills', 'a').bills.map((b) => b.id)).toEqual(['b']);
    expect(removeItem(data, 'bills', 'zzz')).toEqual(data);
  });
  it('does not mutate its input and swaps settings', () => {
    const before = emptyFinanceData();
    upsertItem(before, 'bills', bill('a', 1));
    expect(before.bills).toEqual([]);
    expect(withSettings(before, { ...before.settings, allowanceEnabled: true }).settings.allowanceEnabled).toBe(true);
  });
});

function contract(name: string, make: () => FinanceRepository) {
  describe(`${name} repository`, () => {
    it('starts empty', async () => {
      expect(await make().load()).toEqual(emptyFinanceData());
    });
    it('round-trips upsert, replace, remove and settings', async () => {
      const repo = make();
      await repo.upsert('bills', bill('b1', 500));
      await repo.upsert('bills', bill('b1', 700));
      await repo.upsert('records', record);
      await repo.saveSettings({ ...emptyFinanceData().settings, allowanceEnabled: true, allowanceCents: 2500 });
      let loaded = await repo.load();
      expect(loaded.bills).toHaveLength(1);
      expect(loaded.bills[0]?.amountCents).toBe(700);
      expect(loaded.records).toEqual([record]);
      expect(loaded.settings.allowanceCents).toBe(2500);
      await repo.remove('records', record.id);
      loaded = await repo.load();
      expect(loaded.records).toEqual([]);
    });
    it('replaceAll swaps everything and load returns copies', async () => {
      const repo = make();
      await repo.upsert('bills', bill('old', 1));
      const sample: FinanceData = makeSampleData('2027-01-18', 'busy');
      await repo.replaceAll(sample);
      const loaded = await repo.load();
      expect(loaded.bills.map((b) => b.id).sort()).toEqual(sample.bills.map((b) => b.id).sort());
      expect(loaded.records).toHaveLength(sample.records.length);
      expect(loaded.settings).toEqual(sample.settings);
      loaded.bills.length = 0;
      expect((await repo.load()).bills.length).toBe(sample.bills.length);
    });
  });
}

contract('memory', () => createMemoryRepository());
contract('IndexedDB', () => createIndexedDbRepository(new IDBFactory()));

describe('IndexedDB availability', () => {
  it('detects a missing factory', () => {
    expect(isIndexedDbAvailable({})).toBe(false);
    expect(isIndexedDbAvailable({ indexedDB: new IDBFactory() })).toBe(true);
  });
  it('keeps data across repository instances on the same database', async () => {
    const factory = new IDBFactory();
    await createIndexedDbRepository(factory).upsert('bills', bill('keep', 9));
    expect((await createIndexedDbRepository(factory).load()).bills.map((b) => b.id)).toEqual(['keep']);
  });
});
