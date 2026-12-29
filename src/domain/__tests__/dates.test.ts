import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  compare,
  daysInMonth,
  diffDays,
  endOfMonth,
  endOfYear,
  formatShort,
  formatWithWeekday,
  isLeapYear,
  isValidIsoDate,
  maxDate,
  minDate,
  monthIndex,
  parseIso,
  startOfMonth,
  startOfWeek,
  startOfYear,
  toIso,
  weekday,
} from '../dates';

describe('validation and parsing', () => {
  it.each([
    ['2024-02-29', true],
    ['2000-02-29', true],
    ['2023-02-29', false],
    ['2100-02-29', false],
    ['2027-13-01', false],
    ['2027-00-10', false],
    ['2027-04-31', false],
    ['2027-1-1', false],
    ['not a date', false],
  ])('isValidIsoDate(%s) is %s', (value, expected) => {
    expect(isValidIsoDate(value)).toBe(expected);
  });

  it('parses and rebuilds a date', () => {
    expect(parseIso('2027-01-05')).toEqual({ year: 2027, month: 1, day: 5 });
    expect(toIso(2027, 1, 5)).toBe('2027-01-05');
    expect(toIso(999, 12, 31)).toBe('0999-12-31');
  });

  it('throws on an invalid date', () => {
    expect(() => parseIso('2027-02-30')).toThrow(RangeError);
    expect(() => toIso(2027, 2, 30)).toThrow(RangeError);
  });

  it('knows month lengths and leap years', () => {
    expect([1, 2, 3, 4, 6, 9, 11].map((m) => daysInMonth(2027, m))).toEqual([31, 28, 31, 30, 30, 30, 30]);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });
});

describe('day arithmetic', () => {
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2023-02-28', 1)).toBe('2023-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-15', -15)).toBe('2026-12-31');
    expect(addDays('2027-01-15', 0)).toBe('2027-01-15');
    expect(addDays('2027-01-15', 14)).toBe('2027-01-29');
  });

  it('diffs days, positive when the first is later', () => {
    expect(diffDays('2027-01-29', '2027-01-15')).toBe(14);
    expect(diffDays('2027-01-15', '2027-01-29')).toBe(-14);
    expect(diffDays('2024-03-01', '2024-02-01')).toBe(29);
    expect(diffDays('2027-01-01', '2026-01-01')).toBe(365);
  });

  it('round-trips every day across several years', () => {
    let date = '2023-12-25';
    for (let i = 0; i < 1500; i += 1) {
      const next = addDays(date, 1);
      expect(diffDays(next, date)).toBe(1);
      expect(addDays(next, -1)).toBe(date);
      date = next;
    }
    expect(date).toBe('2028-02-02');
  });

  it('knows the weekday', () => {
    expect(weekday('1970-01-01')).toBe(4);
    expect(weekday('2000-01-01')).toBe(6);
    expect(weekday('2027-01-15')).toBe(5);
    expect(weekday('2026-12-29')).toBe(2);
    expect(weekday('1969-12-31')).toBe(3);
    expect(weekday('2027-01-17')).toBe(0);
  });
});

describe('comparison', () => {
  it('compares, mins and maxes', () => {
    expect(compare('2027-01-01', '2027-01-02')).toBe(-1);
    expect(compare('2027-01-02', '2027-01-01')).toBe(1);
    expect(compare('2027-01-01', '2027-01-01')).toBe(0);
    expect(minDate('2027-01-02', '2027-01-01')).toBe('2027-01-01');
    expect(minDate('2027-01-01', '2027-01-02')).toBe('2027-01-01');
    expect(maxDate('2027-01-02', '2027-01-01')).toBe('2027-01-02');
    expect(maxDate('2027-01-01', '2027-01-02')).toBe('2027-01-02');
  });
});

describe('addMonthsClamped', () => {
  it('clamps day 31 into shorter months', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2027-01-31', 3)).toBe('2027-04-30');
  });

  it('uses the requested day of month and steps back across years', () => {
    expect(addMonthsClamped('2027-04-10', 0, 31)).toBe('2027-04-30');
    expect(addMonthsClamped('2027-01-31', 13, 31)).toBe('2028-02-29');
    expect(addMonthsClamped('2027-01-15', -1)).toBe('2026-12-15');
    expect(addMonthsClamped('2027-01-15', -13)).toBe('2025-12-15');
    expect(addMonthsClamped('2027-01-15', 12)).toBe('2028-01-15');
  });

  it('numbers months consecutively', () => {
    expect(monthIndex('2027-01-15') - monthIndex('2026-12-31')).toBe(1);
  });
});

describe('period starts and ends', () => {
  it('finds the Monday of the week', () => {
    expect(startOfWeek('2027-01-17')).toBe('2027-01-11');
    expect(startOfWeek('2027-01-11')).toBe('2027-01-11');
    expect(startOfWeek('2027-01-15')).toBe('2027-01-11');
  });

  it('finds month and year edges', () => {
    expect(startOfMonth('2027-02-17')).toBe('2027-02-01');
    expect(endOfMonth('2027-02-17')).toBe('2027-02-28');
    expect(endOfMonth('2028-02-17')).toBe('2028-02-29');
    expect(startOfYear('2027-06-30')).toBe('2027-01-01');
    expect(endOfYear('2027-06-30')).toBe('2027-12-31');
  });
});

describe('formatting', () => {
  it('formats short dates', () => {
    expect(formatShort('2027-01-15')).toBe('Jan 15');
    expect(formatShort('2027-12-05')).toBe('Dec 5');
    expect(formatWithWeekday('2027-01-15')).toBe('Fri Jan 15');
  });
});
