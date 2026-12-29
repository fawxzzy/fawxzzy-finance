// Pay cycles: the stretch from one primary payday to the next. Contract: DOMAIN-RULES section 5.
import { addDays, compare, endOfMonth, formatShort, maxDate, minDate, startOfMonth } from './dates';
import { paycheckOccurrences } from './occurrences';
import type { Cycle, FinanceData, IsoDate, Paycheck } from './types';

/** How far either side of a date to look for the paydays that bound its cycle. */
const BOUNDARY_SEARCH_DAYS = 400;
/** Safety stop when stepping through cycles. */
const MAX_CYCLES = 1000;

/**
 * The primary paycheck sets the cycle boundaries. Irregular paychecks never do.
 * The one flagged `isPrimary` wins, otherwise the first paycheck in the list.
 */
export function primaryPaycheck(data: FinanceData): Paycheck | undefined {
  const scheduled = data.paychecks.filter((paycheck) => paycheck.schedule.repeats !== 'irregular');
  return scheduled.find((paycheck) => paycheck.isPrimary) ?? scheduled[0];
}

function monthCycle(start: IsoDate, end: IsoDate): Cycle {
  return { start, end, label: 'Month cycle', isMonthFallback: true };
}

/**
 * The cycle containing `date`. Between two primary paydays it is `[payday, nextPayday)`.
 * Without a payday on one side (no primary paycheck, before its start, after a contract ends)
 * it is the calendar month, trimmed so cycles never overlap a neighbouring payday cycle.
 */
export function cycleContaining(data: FinanceData, date: IsoDate): Cycle {
  const primary = primaryPaycheck(data);
  const paydays = primary
    ? paycheckOccurrences(
        data,
        addDays(date, -BOUNDARY_SEARCH_DAYS),
        addDays(date, BOUNDARY_SEARCH_DAYS),
        date,
        primary.id,
      ).map((occurrence) => occurrence.date)
    : [];
  let previous: IsoDate | undefined;
  let next: IsoDate | undefined;
  for (const payday of paydays) {
    if (compare(payday, date) <= 0) {
      previous = previous === undefined ? payday : maxDate(previous, payday);
    } else {
      next = next === undefined ? payday : minDate(next, payday);
    }
  }
  if (previous !== undefined && next !== undefined) {
    return {
      start: previous,
      end: next,
      label: `${formatShort(previous)} – ${formatShort(addDays(next, -1))}`,
      isMonthFallback: false,
    };
  }
  const monthStart = startOfMonth(date);
  const monthEnd = addDays(endOfMonth(date), 1);
  return monthCycle(
    previous === undefined ? monthStart : maxDate(previous, monthStart),
    next === undefined ? monthEnd : minDate(next, monthEnd),
  );
}

export function nextCycle(data: FinanceData, cycle: Cycle): Cycle {
  return cycleContaining(data, cycle.end);
}

export function prevCycle(data: FinanceData, cycle: Cycle): Cycle {
  return cycleContaining(data, addDays(cycle.start, -1));
}

/** Every cycle whose start date is in `[from, to]`, in order. */
export function cyclesStartingIn(data: FinanceData, from: IsoDate, to: IsoDate): Cycle[] {
  const cycles: Cycle[] = [];
  let cycle = cycleContaining(data, from);
  if (compare(cycle.start, from) < 0) cycle = nextCycle(data, cycle);
  while (compare(cycle.start, to) <= 0 && cycles.length < MAX_CYCLES) {
    cycles.push(cycle);
    cycle = nextCycle(data, cycle);
  }
  return cycles;
}

export function cycleContainsDate(cycle: Cycle, date: IsoDate): boolean {
  return compare(date, cycle.start) >= 0 && compare(date, cycle.end) < 0;
}
