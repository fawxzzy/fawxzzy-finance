// Pure helpers for the Summary screen: step to the previous or next period and name a period in words.
// The totals themselves come only from `summarize` in src/domain/summary.ts.
import {
  addDays,
  addMonthsClamped,
  cycleContaining,
  nextCycle,
  parseIso,
  prevCycle,
  startOfMonth,
  startOfWeek,
  startOfYear,
  type FinanceData,
  type IsoDate,
  type Period,
  type PeriodSummary,
  formatShort,
} from '../../domain';
import { longDate, MONTH_NAMES } from '../calendar/month';

export const PERIODS: readonly { id: Period; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'cycle', label: 'Cycle' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

/** A date inside the period before (-1) or after (+1) the one holding `date`. */
export function shiftPeriod(data: FinanceData, period: Period, date: IsoDate, direction: 1 | -1): IsoDate {
  switch (period) {
    case 'day':
      return addDays(date, direction);
    case 'week':
      return addDays(startOfWeek(date), 7 * direction);
    case 'cycle': {
      const cycle = cycleContaining(data, date);
      return (direction === 1 ? nextCycle(data, cycle) : prevCycle(data, cycle)).start;
    }
    case 'month':
      return addMonthsClamped(startOfMonth(date), direction, 1);
    case 'year':
      return addMonthsClamped(startOfYear(date), 12 * direction, 1);
  }
}

/** The heading for a summary: "Mon, January 18", "Jan 18 – Jan 24", "January 2027", "2027". */
export function periodTitle(summary: Pick<PeriodSummary, 'period' | 'start' | 'end'>): string {
  const last = addDays(summary.end, -1);
  switch (summary.period) {
    case 'day':
      return longDate(summary.start);
    case 'week':
    case 'cycle':
      return `${formatShort(summary.start)} – ${formatShort(last)}`;
    case 'month': {
      const { year, month } = parseIso(summary.start);
      return `${MONTH_NAMES[month - 1]} ${year}`;
    }
    case 'year':
      return String(parseIso(summary.start).year);
  }
}

export function periodNoun(period: Period): string {
  return PERIODS.find((entry) => entry.id === period)?.label.toLowerCase() ?? period;
}

export type TimeRelation = 'past' | 'current' | 'future';

export function relationToToday(summary: Pick<PeriodSummary, 'start' | 'end'>, today: IsoDate): TimeRelation {
  if (summary.end <= today) return 'past';
  if (summary.start > today) return 'future';
  return 'current';
}

export interface SplitRow {
  key: string;
  label: string;
  cents: number;
  /** 0 to 100, of the largest row, for the bar. */
  share: number;
}

/** Turns a domain bucket (`byCategory` / `byAccount`) into rows, biggest first, names resolved for display. */
export function splitRows(bucket: Record<string, number>, nameOf: (key: string) => string): SplitRow[] {
  const entries = Object.entries(bucket).filter(([, cents]) => cents !== 0);
  const biggest = Math.max(1, ...entries.map(([, cents]) => Math.abs(cents)));
  return entries
    .map(([key, cents]) => ({ key, label: nameOf(key), cents, share: Math.round((Math.abs(cents) / biggest) * 100) }))
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
}
