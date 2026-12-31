// Schedule expansion: which calendar dates a repeating bill or paycheck lands on. Contract: DOMAIN-RULES section 2.
import {
  addDays,
  compare,
  daysInMonth,
  diffDays,
  isValidIsoDate,
  maxDate,
  minDate,
  monthIndex,
  parseIso,
  toIso,
} from './dates';
import type { BillRepeats, ContractInterval, IsoDate, Paycheck, PaycheckRepeats, Schedule } from './types';

type ConcreteRepeats = Exclude<BillRepeats | PaycheckRepeats, 'contract' | 'irregular'>;

const MAX_WINDOW_DAYS = 366 * 200;

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

function positiveMod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

/** Every `stepDays` days counted from `anchor`, in both directions, inside `[lo, hi]`. */
function stepFromAnchor(anchor: IsoDate, stepDays: number, lo: IsoDate, hi: IsoDate): IsoDate[] {
  const first = Math.ceil(diffDays(lo, anchor) / stepDays);
  const dates: IsoDate[] = [];
  for (let date = addDays(anchor, first * stepDays); compare(date, hi) <= 0; date = addDays(date, stepDays)) {
    dates.push(date);
  }
  return dates;
}

function dateInMonthIndex(index: number, day: number): IsoDate {
  const year = floorDiv(index, 12);
  const month = index - year * 12 + 1;
  return toIso(year, month, Math.min(day, daysInMonth(year, month)));
}

function monthlyDates(
  schedule: Schedule,
  days: readonly number[],
  everyMonths: number,
  lo: IsoDate,
  hi: IsoDate,
): IsoDate[] {
  const anchorIndex = monthIndex(schedule.anchor);
  const dates: IsoDate[] = [];
  for (let index = monthIndex(lo); index <= monthIndex(hi); index += 1) {
    if (positiveMod(index - anchorIndex, everyMonths) !== 0) continue;
    const inMonth = new Set(days.map((day) => dateInMonthIndex(index, day)));
    for (const date of [...inMonth].sort()) {
      if (compare(date, lo) >= 0 && compare(date, hi) <= 0) dates.push(date);
    }
  }
  return dates;
}

function yearlyDates(anchor: IsoDate, lo: IsoDate, hi: IsoDate): IsoDate[] {
  const { month, day } = parseIso(anchor);
  const dates: IsoDate[] = [];
  for (let year = parseIso(lo).year; year <= parseIso(hi).year; year += 1) {
    const date = toIso(year, month, Math.min(day, daysInMonth(year, month)));
    if (compare(date, lo) >= 0 && compare(date, hi) <= 0) dates.push(date);
  }
  return dates;
}

/**
 * Scheduled dates in `[from, to]` (inclusive), honouring the schedule's own `start`/`end`.
 * Jumps straight to the window, so it is cheap far before or after the anchor.
 * `irregular` generates nothing; `contract` needs both an `end` and a `contractInterval`, else nothing.
 * A restarted schedule (`previous` + `start`) takes the dates before `start` from `previous`.
 */
export function occurrencesBetween(
  schedule: Schedule,
  from: IsoDate,
  to: IsoDate,
  contractInterval?: ContractInterval,
): IsoDate[] {
  const current = ruleDates(schedule, from, to, contractInterval);
  if (schedule.previous === undefined || !schedule.start || compare(from, schedule.start) >= 0) return current;
  const earlier = occurrencesBetween(schedule.previous, from, minDate(to, addDays(schedule.start, -1)), contractInterval);
  return earlier.length === 0 ? current : [...earlier, ...current];
}

function ruleDates(schedule: Schedule, from: IsoDate, to: IsoDate, contractInterval?: ContractInterval): IsoDate[] {
  const lo = schedule.start ? maxDate(from, schedule.start) : from;
  const hi = schedule.end ? minDate(to, schedule.end) : to;
  if (compare(lo, hi) > 0) return [];
  if (diffDays(hi, lo) > MAX_WINDOW_DAYS) throw new RangeError('Window too large');

  let repeats = schedule.repeats as ConcreteRepeats | 'contract' | 'irregular';
  if (repeats === 'contract') {
    if (!schedule.end || !contractInterval) return [];
    repeats = contractInterval;
  }
  switch (repeats) {
    case 'irregular':
      return [];
    case 'one_time':
      return compare(schedule.anchor, lo) >= 0 && compare(schedule.anchor, hi) <= 0 ? [schedule.anchor] : [];
    case 'daily': {
      const dates: IsoDate[] = [];
      for (let date = maxDate(lo, schedule.start ?? schedule.anchor); compare(date, hi) <= 0; date = addDays(date, 1)) {
        dates.push(date);
      }
      return dates;
    }
    case 'weekly':
      return stepFromAnchor(schedule.anchor, 7, lo, hi);
    case 'biweekly':
      return stepFromAnchor(schedule.anchor, 14, lo, hi);
    case 'semimonthly':
      return monthlyDates(schedule, [schedule.dayOfMonth ?? 1, schedule.secondDayOfMonth ?? 15], 1, lo, hi);
    case 'monthly':
      return monthlyDates(schedule, [schedule.dayOfMonth ?? parseIso(schedule.anchor).day], 1, lo, hi);
    case 'every_n_months':
      return monthlyDates(
        schedule,
        [schedule.dayOfMonth ?? parseIso(schedule.anchor).day],
        Math.max(1, schedule.everyMonths ?? 1),
        lo,
        hi,
      );
    case 'yearly':
      return yearlyDates(schedule.anchor, lo, hi);
    default:
      return [];
  }
}

/** Scheduled dates of a paycheck (before any holiday shift), using its contract interval when needed. */
export function paycheckScheduledDates(paycheck: Paycheck, from: IsoDate, to: IsoDate): IsoDate[] {
  return occurrencesBetween(paycheck.schedule, from, to, paycheck.contractInterval);
}

/** Problems with a schedule, as plain sentences; empty when it is usable. */
export function validateSchedule(schedule: Schedule, contractInterval?: ContractInterval): string[] {
  const problems: string[] = [];
  if (!isValidIsoDate(schedule.anchor)) problems.push('Anchor date is not a valid date.');
  for (const [label, value] of [
    ['Start', schedule.start],
    ['End', schedule.end],
  ] as const) {
    if (value !== undefined && !isValidIsoDate(value)) problems.push(`${label} date is not a valid date.`);
  }
  if (
    schedule.start &&
    schedule.end &&
    isValidIsoDate(schedule.start) &&
    isValidIsoDate(schedule.end) &&
    compare(schedule.start, schedule.end) > 0
  ) {
    problems.push('Start date is after the end date.');
  }
  for (const day of [schedule.dayOfMonth, schedule.secondDayOfMonth]) {
    if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > 31)) {
      problems.push('Day of month must be 1 to 31.');
    }
  }
  if (schedule.repeats === 'every_n_months') {
    const n = schedule.everyMonths;
    if (n === undefined || !Number.isInteger(n) || n < 1) problems.push('Every N months needs N of 1 or more.');
  }
  if (schedule.repeats === 'contract') {
    if (!schedule.end) problems.push('A contract needs an end date.');
    if (!contractInterval) problems.push('A contract needs a pay interval.');
  }
  if (schedule.previous !== undefined) {
    if (!schedule.start) problems.push('A changed schedule needs the date it changed on.');
    for (const problem of validateSchedule(schedule.previous, contractInterval)) {
      if (!problems.includes(problem)) problems.push(problem);
    }
  }
  return problems;
}
