import { describe, expect, it } from 'vitest';
import { cycleContaining } from '../cycles';
import { computeCycle } from '../math';
import { dayAllowance, newestFirst, spendBetween, spendByCategory, spentOn } from '../spending';
import type { SpendLog } from '../types';
import { goldenData, GOLDEN_TODAY } from './fixtures';

const log: SpendLog[] = [
  { id: 'a', date: '2027-01-16', amountCents: 6000, category: 'Groceries' },
  { id: 'b', date: '2027-01-18', amountCents: 1250, category: 'Gas' },
  { id: 'c', date: '2027-01-18', amountCents: 800 },
  { id: 'd', date: '2027-01-10', amountCents: 999, category: 'Groceries' },
];

describe('spendBetween', () => {
  it('includes both end days and keeps log order', () => {
    expect(spendBetween(log, '2027-01-16', '2027-01-18').map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(spendBetween(log, '2027-01-17', '2027-01-17')).toEqual([]);
  });
});

describe('newestFirst', () => {
  it('sorts by date descending and keeps same-day order, without changing the input', () => {
    expect(newestFirst(log).map((entry) => entry.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(log.map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('dayAllowance', () => {
  const settings = { ...goldenData().settings, allowanceEnabled: true, allowanceCents: 3000 };
  it('subtracts what was logged on the day from the daily amount', () => {
    expect(spentOn(log, '2027-01-18')).toBe(2050);
    expect(dayAllowance({ settings, spendLog: log }, '2027-01-18')).toEqual({ enabled: true, perDayCents: 3000, spentCents: 2050, leftCents: 950 });
  });
  it('goes negative when over', () => {
    const over = { ...log[0]!, id: 'o', date: '2027-01-18', amountCents: 5000 };
    expect(dayAllowance({ settings, spendLog: [over] }, '2027-01-18').leftCents).toBe(-2000);
  });
  it('is off, with nothing left to show, when the allowance is off', () => {
    expect(dayAllowance({ settings: { ...settings, allowanceEnabled: false }, spendLog: log }, '2027-01-18')).toMatchObject({ enabled: false, leftCents: 0, spentCents: 2050 });
  });
});

describe('spendByCategory', () => {
  it('groups, names the rest Uncategorized and puts the biggest first', () => {
    expect(spendByCategory(log)).toEqual([
      { category: 'Groceries', cents: 6999 },
      { category: 'Gas', cents: 1250 },
      { category: 'Uncategorized', cents: 800 },
    ]);
  });
  it('is empty with nothing logged', () => {
    expect(spendByCategory([])).toEqual([]);
  });
});

describe('computeCycle uses the same span rule', () => {
  it('counts exactly the spendBetween entries and names a line by note, then category', () => {
    const data = goldenData({
      settings: { ...goldenData().settings, allowanceEnabled: true, allowanceCents: 3000 },
      spendLog: [
        { id: 'n', date: '2027-01-16', amountCents: 6000, note: 'Test coffee', category: 'Treats' },
        { id: 'c', date: '2027-01-20', amountCents: 4000, category: 'Groceries' },
        { id: 'x', date: '2027-01-20', amountCents: 100 },
      ],
    });
    const cycle = cycleContaining(data, GOLDEN_TODAY);
    const result = computeCycle(data, cycle, GOLDEN_TODAY);
    expect(result.loggedSpendingCents).toBe(10100);
    expect(result.spending.map((line) => line.name)).toEqual(['Test coffee', 'Groceries', 'Everyday spending']);
  });
});
