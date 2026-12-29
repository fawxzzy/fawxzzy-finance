// Calendar-date arithmetic on `YYYY-MM-DD` strings. No `Date`, so no timezone or DST behaviour.
import type { IsoDate } from './types';

const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function isValidIsoDate(value: string): boolean {
  const match = ISO_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function parseIso(date: IsoDate): DateParts {
  if (!isValidIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}

export function toIso(year: number, month: number, day: number): IsoDate {
  const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (!isValidIsoDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return date;
}

/** Days since 1970-01-01 (proleptic Gregorian; Howard Hinnant's civil-days algorithm). */
function toEpochDays(date: IsoDate): number {
  const { year, month, day } = parseIso(date);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

function fromEpochDays(epochDays: number): IsoDate {
  const z = epochDays + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthIndexFromMarch = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthIndexFromMarch + 2) / 5) + 1;
  const month = monthIndexFromMarch < 10 ? monthIndexFromMarch + 3 : monthIndexFromMarch - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return toIso(year, month, day);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromEpochDays(toEpochDays(date) + days);
}

/** `a - b` in whole days (positive when `a` is later). */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return toEpochDays(a) - toEpochDays(b);
}

/** 0 = Sunday .. 6 = Saturday. */
export function weekday(date: IsoDate): number {
  return (((toEpochDays(date) + 4) % 7) + 7) % 7;
}

export function compare(a: IsoDate, b: IsoDate): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function minDate(a: IsoDate, b: IsoDate): IsoDate {
  return compare(a, b) <= 0 ? a : b;
}

export function maxDate(a: IsoDate, b: IsoDate): IsoDate {
  return compare(a, b) >= 0 ? a : b;
}

/** Month number counted from year 0, for comparing and stepping whole months. */
export function monthIndex(date: IsoDate): number {
  const { year, month } = parseIso(date);
  return year * 12 + (month - 1);
}

/** Adds `months`, landing on `dayOfMonth` (default: the date's own day) clamped to the month's length. */
export function addMonthsClamped(date: IsoDate, months: number, dayOfMonth?: number): IsoDate {
  const parts = parseIso(date);
  const index = monthIndex(date) + months;
  const year = Math.floor(index / 12);
  const month = (index - year * 12) + 1;
  return toIso(year, month, Math.min(dayOfMonth ?? parts.day, daysInMonth(year, month)));
}

/** Monday of the week containing `date`. */
export function startOfWeek(date: IsoDate): IsoDate {
  return addDays(date, -((weekday(date) + 6) % 7));
}

export function startOfMonth(date: IsoDate): IsoDate {
  const { year, month } = parseIso(date);
  return toIso(year, month, 1);
}

export function endOfMonth(date: IsoDate): IsoDate {
  const { year, month } = parseIso(date);
  return toIso(year, month, daysInMonth(year, month));
}

export function startOfYear(date: IsoDate): IsoDate {
  return toIso(parseIso(date).year, 1, 1);
}

export function endOfYear(date: IsoDate): IsoDate {
  return toIso(parseIso(date).year, 12, 31);
}

/** "Jan 15" */
export function formatShort(date: IsoDate): string {
  const { month, day } = parseIso(date);
  return `${MONTH_NAMES[month - 1]} ${day}`;
}

/** "Fri Jan 15" */
export function formatWithWeekday(date: IsoDate): string {
  return `${WEEKDAY_NAMES[weekday(date)]} ${formatShort(date)}`;
}
