import { describe, expect, it } from 'vitest';
import { cycleContainsDate, cycleContaining, cyclesStartingIn, nextCycle, prevCycle, primaryPaycheck } from '../cycles';
import type { Paycheck } from '../types';
import { biweeklyPaycheck, emptyData, goldenData } from './fixtures';

const irregular: Paycheck = {
  id: 'gig',
  name: 'Test gig',
  amountCents: 10000,
  schedule: { repeats: 'irregular', anchor: '2027-01-01' },
  holidayRule: 'before',
  isPrimary: true,
};

describe('primaryPaycheck', () => {
  it('is the one flagged primary', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('a', '2027-01-15'), biweeklyPaycheck('b', '2027-01-22', 100000, { isPrimary: true })],
    });
    expect(primaryPaycheck(data)?.id).toBe('b');
  });

  it('falls back to the first scheduled paycheck when none is flagged', () => {
    const data = emptyData({ paychecks: [biweeklyPaycheck('a', '2027-01-15'), biweeklyPaycheck('b', '2027-01-22')] });
    expect(primaryPaycheck(data)?.id).toBe('a');
  });

  it('never picks an irregular paycheck, even when flagged', () => {
    const data = emptyData({ paychecks: [irregular, biweeklyPaycheck('a', '2027-01-15')] });
    expect(primaryPaycheck(data)?.id).toBe('a');
    expect(primaryPaycheck(emptyData({ paychecks: [irregular] }))).toBeUndefined();
    expect(primaryPaycheck(emptyData())).toBeUndefined();
  });
});

describe('cycleContaining with a primary paycheck', () => {
  const data = goldenData();

  it('is [payday, nextPayday) with a labelled range', () => {
    expect(cycleContaining(data, '2027-01-20')).toEqual({
      start: '2027-01-15',
      end: '2027-01-29',
      label: 'Jan 15 – Jan 28',
      isMonthFallback: false,
    });
  });

  it('a payday belongs to the cycle it starts, the day before to the previous one', () => {
    expect(cycleContaining(data, '2027-01-15').start).toBe('2027-01-15');
    expect(cycleContaining(data, '2027-01-14').end).toBe('2027-01-15');
    expect(cycleContaining(data, '2027-01-28').end).toBe('2027-01-29');
    expect(cycleContaining(data, '2027-01-29').start).toBe('2027-01-29');
  });

  it('uses the shifted payday as the boundary (Jan 1 holiday pays Dec 31)', () => {
    const cycle = cycleContaining(data, '2027-01-01');
    expect(cycle.start).toBe('2026-12-31');
    expect(cycle.end).toBe('2027-01-15');
  });

  it('works years away from the anchor', () => {
    const far = cycleContaining(data, '2034-06-10');
    expect(far.isMonthFallback).toBe(false);
    expect(far.start <= '2034-06-10' && '2034-06-10' < far.end).toBe(true);
  });

  it('nextCycle and prevCycle are contiguous', () => {
    const cycle = cycleContaining(data, '2027-01-20');
    expect(nextCycle(data, cycle).start).toBe(cycle.end);
    expect(prevCycle(data, cycle).end).toBe(cycle.start);
    expect(prevCycle(data, cycle).start).toBe('2026-12-31');
  });
});

describe('cycleContaining month fallback', () => {
  it('uses the calendar month when there is no paycheck', () => {
    expect(cycleContaining(emptyData(), '2027-02-10')).toEqual({
      start: '2027-02-01',
      end: '2027-03-01',
      label: 'Month cycle',
      isMonthFallback: true,
    });
  });

  it('uses the calendar month when only irregular paychecks exist', () => {
    expect(cycleContaining(emptyData({ paychecks: [irregular] }), '2028-02-10')).toMatchObject({
      start: '2028-02-01',
      end: '2028-03-01',
      isMonthFallback: true,
    });
  });

  it('trims the month before the first payday of a bounded paycheck', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('a', '2027-01-15', 200000, { schedule: { repeats: 'biweekly', anchor: '2027-01-15', start: '2027-01-15' } })],
    });
    expect(cycleContaining(data, '2027-01-05')).toMatchObject({ start: '2027-01-01', end: '2027-01-15', isMonthFallback: true });
  });

  it('trims the month after a contract ends so cycles never overlap', () => {
    const data = emptyData({
      paychecks: [
        {
          id: 'c',
          name: 'Test contract',
          amountCents: 100000,
          schedule: { repeats: 'contract', anchor: '2027-01-08', start: '2027-01-08', end: '2027-02-05' },
          holidayRule: 'before',
          contractInterval: 'biweekly',
          isPrimary: true,
        },
      ],
    });
    const after = cycleContaining(data, '2027-02-10');
    expect(after).toMatchObject({ start: '2027-02-05', end: '2027-03-01', isMonthFallback: true });
    expect(cycleContaining(data, '2027-02-04')).toMatchObject({ start: '2027-01-22', end: '2027-02-05', isMonthFallback: false });
  });
});

describe('cyclesStartingIn', () => {
  const data = goldenData();

  it('lists cycles that start in the window, inclusive of both edges', () => {
    const cycles = cyclesStartingIn(data, '2027-01-15', '2027-02-12');
    expect(cycles.map((c) => c.start)).toEqual(['2027-01-15', '2027-01-29', '2027-02-12']);
  });

  it('skips a cycle that started before the window', () => {
    expect(cyclesStartingIn(data, '2027-01-16', '2027-02-11').map((c) => c.start)).toEqual(['2027-01-29']);
  });

  it('a year of cycles is contiguous', () => {
    const cycles = cyclesStartingIn(data, '2027-01-01', '2027-12-31');
    expect(cycles.length).toBeGreaterThanOrEqual(25);
    for (let i = 1; i < cycles.length; i += 1) expect(cycles[i]?.start).toBe(cycles[i - 1]?.end);
  });

  it('works with month fallback cycles', () => {
    expect(cyclesStartingIn(emptyData(), '2027-01-01', '2027-03-31').map((c) => c.start)).toEqual([
      '2027-01-01',
      '2027-02-01',
      '2027-03-01',
    ]);
  });

  it('returns nothing for an inverted window', () => {
    expect(cyclesStartingIn(data, '2027-02-01', '2027-01-01')).toEqual([]);
  });
});

describe('cycleContainsDate', () => {
  const cycle = cycleContaining(goldenData(), '2027-01-20');

  it('is half-open', () => {
    expect(cycleContainsDate(cycle, '2027-01-15')).toBe(true);
    expect(cycleContainsDate(cycle, '2027-01-28')).toBe(true);
    expect(cycleContainsDate(cycle, '2027-01-29')).toBe(false);
    expect(cycleContainsDate(cycle, '2027-01-14')).toBe(false);
  });
});
