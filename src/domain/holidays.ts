// US Federal Reserve bank holidays and payday shifting. Contract: DOMAIN-RULES section 3.
import { addDays, endOfMonth, parseIso, toIso, weekday } from './dates';
import type { HolidayRule, IsoDate } from './types';

const MONDAY = 1;
const THURSDAY = 4;
const SATURDAY = 6;
const SUNDAY = 0;

/** The `n`th (1-based) given weekday of a month. */
export function nthWeekday(year: number, month: number, day: number, n: number): IsoDate {
  const first = toIso(year, month, 1);
  const offset = (day - weekday(first) + 7) % 7;
  return toIso(year, month, 1 + offset + (n - 1) * 7);
}

export function lastWeekday(year: number, month: number, day: number): IsoDate {
  const last = endOfMonth(toIso(year, month, 1));
  return addDays(last, -((weekday(last) - day + 7) % 7));
}

/** Fixed-date holiday: Sunday is observed Monday; Saturday is not observed (the Fed is open Friday). */
function observedFixed(year: number, month: number, day: number): IsoDate | undefined {
  const date = toIso(year, month, day);
  const dow = weekday(date);
  if (dow === SATURDAY) return undefined;
  return dow === SUNDAY ? addDays(date, 1) : date;
}

/** Observed bank holidays of a year as `date -> name`. */
export function bankHolidays(year: number): Record<IsoDate, string> {
  const holidays: Record<IsoDate, string> = {};
  const add = (date: IsoDate | undefined, name: string): void => {
    if (date) holidays[date] = name;
  };
  add(observedFixed(year, 1, 1), "New Year's Day");
  add(nthWeekday(year, 1, MONDAY, 3), 'Martin Luther King Jr. Day');
  add(nthWeekday(year, 2, MONDAY, 3), "Presidents' Day");
  add(lastWeekday(year, 5, MONDAY), 'Memorial Day');
  add(observedFixed(year, 6, 19), 'Juneteenth');
  add(observedFixed(year, 7, 4), 'Independence Day');
  add(nthWeekday(year, 9, MONDAY, 1), 'Labor Day');
  add(nthWeekday(year, 10, MONDAY, 2), 'Columbus Day');
  add(observedFixed(year, 11, 11), 'Veterans Day');
  add(nthWeekday(year, 11, THURSDAY, 4), 'Thanksgiving Day');
  add(observedFixed(year, 12, 25), 'Christmas Day');
  return holidays;
}

/** Name of the bank holiday observed on `date`, if any. */
export function bankHolidayName(date: IsoDate): string | undefined {
  return bankHolidays(parseIso(date).year)[date];
}

export function isBankHoliday(date: IsoDate): boolean {
  return bankHolidayName(date) !== undefined;
}

/** Monday to Friday and not an observed bank holiday. */
export function isBusinessDay(date: IsoDate): boolean {
  const dow = weekday(date);
  return dow !== SATURDAY && dow !== SUNDAY && !isBankHoliday(date);
}

export function previousBusinessDay(date: IsoDate): IsoDate {
  let day = date;
  while (!isBusinessDay(day)) day = addDays(day, -1);
  return day;
}

export function nextBusinessDay(date: IsoDate): IsoDate {
  let day = date;
  while (!isBusinessDay(day)) day = addDays(day, 1);
  return day;
}

/** A payday on a weekend or bank holiday moves to the business day before (default) or after. */
export function shiftPayday(date: IsoDate, rule: HolidayRule = 'before'): IsoDate {
  return rule === 'after' ? nextBusinessDay(date) : previousBusinessDay(date);
}
