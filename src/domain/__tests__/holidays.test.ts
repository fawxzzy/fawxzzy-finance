import { describe, expect, it } from 'vitest';
import {
  bankHolidayName,
  bankHolidays,
  isBankHoliday,
  isBusinessDay,
  lastWeekday,
  nextBusinessDay,
  nthWeekday,
  previousBusinessDay,
  shiftPayday,
} from '../holidays';

describe('weekday helpers', () => {
  it('nthWeekday finds the nth weekday of a month', () => {
    expect(nthWeekday(2027, 1, 1, 3)).toBe('2027-01-18');
    expect(nthWeekday(2026, 11, 4, 4)).toBe('2026-11-26');
    expect(nthWeekday(2028, 10, 1, 2)).toBe('2028-10-09');
  });

  it('lastWeekday finds the last weekday of a month', () => {
    expect(lastWeekday(2026, 5, 1)).toBe('2026-05-25');
    expect(lastWeekday(2027, 5, 1)).toBe('2027-05-31');
  });
});

describe('bankHolidays', () => {
  it('2026 has ten observed holidays and no Independence Day (Saturday)', () => {
    const dates = Object.keys(bankHolidays(2026)).sort();
    expect(dates).toEqual([
      '2026-01-01',
      '2026-01-19',
      '2026-02-16',
      '2026-05-25',
      '2026-06-19',
      '2026-09-07',
      '2026-10-12',
      '2026-11-11',
      '2026-11-26',
      '2026-12-25',
    ]);
    expect(isBankHoliday('2026-07-04')).toBe(false);
    expect(isBankHoliday('2026-07-03')).toBe(false);
  });

  it('2027 observes Independence Day on Monday Jul 5 and skips Saturday Juneteenth and Christmas', () => {
    const dates = Object.keys(bankHolidays(2027)).sort();
    expect(dates).toEqual([
      '2027-01-01',
      '2027-01-18',
      '2027-02-15',
      '2027-05-31',
      '2027-07-05',
      '2027-09-06',
      '2027-10-11',
      '2027-11-11',
      '2027-11-25',
    ]);
    expect(bankHolidayName('2027-07-05')).toBe('Independence Day');
    expect(isBankHoliday('2027-06-19')).toBe(false);
    expect(isBankHoliday('2027-12-25')).toBe(false);
    expect(isBankHoliday('2027-12-24')).toBe(false);
  });

  it('2028 skips Saturday New Year and Veterans Day', () => {
    const dates = Object.keys(bankHolidays(2028)).sort();
    expect(dates).toEqual([
      '2028-01-17',
      '2028-02-21',
      '2028-05-29',
      '2028-06-19',
      '2028-07-04',
      '2028-09-04',
      '2028-10-09',
      '2028-11-23',
      '2028-12-25',
    ]);
  });

  it('observes a Sunday holiday on Monday', () => {
    expect(bankHolidayName('2023-01-02')).toBe("New Year's Day");
    expect(bankHolidayName('2022-12-26')).toBe('Christmas Day');
    expect(isBankHoliday('2023-01-01')).toBe(false);
  });

  it('names the holidays', () => {
    expect(bankHolidayName('2027-01-18')).toBe('Martin Luther King Jr. Day');
    expect(bankHolidayName('2027-11-25')).toBe('Thanksgiving Day');
    expect(bankHolidayName('2027-01-19')).toBeUndefined();
  });
});

describe('business days and payday shifting', () => {
  it('weekends and observed holidays are not business days', () => {
    expect(isBusinessDay('2027-01-16')).toBe(false);
    expect(isBusinessDay('2027-01-17')).toBe(false);
    expect(isBusinessDay('2027-01-18')).toBe(false);
    expect(isBusinessDay('2027-01-19')).toBe(true);
  });

  it('finds the neighbouring business days', () => {
    expect(previousBusinessDay('2027-01-17')).toBe('2027-01-15');
    expect(previousBusinessDay('2027-01-15')).toBe('2027-01-15');
    expect(nextBusinessDay('2027-01-16')).toBe('2027-01-19');
    expect(nextBusinessDay('2027-01-19')).toBe('2027-01-19');
  });

  it('shifts a Saturday payday back to Friday by default', () => {
    expect(shiftPayday('2026-01-17')).toBe('2026-01-16');
    expect(shiftPayday('2026-01-17', 'before')).toBe('2026-01-16');
  });

  it('shifts forward with the after rule', () => {
    expect(shiftPayday('2026-01-17', 'after')).toBe('2026-01-20');
  });

  it('a Friday payday on Jan 1 shifts back over the holiday', () => {
    expect(shiftPayday('2027-01-01')).toBe('2026-12-31');
  });

  it('a Monday holiday shifts before to the previous Friday and after to Tuesday', () => {
    expect(shiftPayday('2027-01-18')).toBe('2027-01-15');
    expect(shiftPayday('2027-01-18', 'after')).toBe('2027-01-19');
  });

  it('a business day does not move', () => {
    expect(shiftPayday('2027-01-20')).toBe('2027-01-20');
  });
});
