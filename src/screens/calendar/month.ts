// Pure helpers for the Calendar: which days a month grid shows, what dots each day carries, and the rows
// for one tapped day. No money is added up here; amounts and statuses come from the domain's lines.
import {
  addDays,
  addMonthsClamped,
  billLines,
  billOccurrences,
  endOfMonth,
  parseIso,
  paycheckLines,
  paycheckOccurrences,
  startOfMonth,
  startOfWeek,
  weekday,
  type Bill,
  type CycleLine,
  type FinanceData,
  type IsoDate,
  type Occurrence,
} from '../../domain';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** Weeks start on Monday, the same as the Summary's week (DOMAIN-RULES section 1). */
export const GRID_HEADERS = [
  { short: 'Mon', long: 'Monday' },
  { short: 'Tue', long: 'Tuesday' },
  { short: 'Wed', long: 'Wednesday' },
  { short: 'Thu', long: 'Thursday' },
  { short: 'Fri', long: 'Friday' },
  { short: 'Sat', long: 'Saturday' },
  { short: 'Sun', long: 'Sunday' },
] as const;

/** At most this many dots are drawn in a day; the rest read as "+n". */
export const MAX_DOTS = 4;

/** Colours a bill can have, by name. Drawn from `--cal-<name>` in calendar.css. */
export const BILL_COLOR_NAMES = ['blue', 'green', 'amber', 'red', 'purple', 'teal', 'pink', 'slate'] as const;
export type BillColorName = (typeof BILL_COLOR_NAMES)[number];

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * The colour a bill is drawn in. A bill can carry its own `color` (a palette name or a #hex, set by the
 * bill form); without one, the colour is picked from the palette by the bill's id, so it is the same on
 * every visit and a given bill never changes colour.
 */
export function billColor(bill: Pick<Bill, 'id'> & { color?: unknown }): string {
  const own = typeof bill.color === 'string' ? bill.color.trim() : '';
  if ((BILL_COLOR_NAMES as readonly string[]).includes(own)) return `var(--cal-${own})`;
  if (HEX_COLOR.test(own)) return own;
  return `var(--cal-${BILL_COLOR_NAMES[hashText(bill.id) % BILL_COLOR_NAMES.length]})`;
}

export type DotState = 'open' | 'paid' | 'skipped';

export interface DayDot {
  key: string;
  name: string;
  kind: 'bill' | 'paycheck';
  /** A CSS colour. Paychecks are drawn as a diamond, not a dot, so they never rely on colour alone. */
  color: string;
  /** Paid or received (dimmed), skipped (dimmed, hollow) or still open. */
  state: DotState;
  /** Unconfirmed: the date passed and nobody marked it. */
  late: boolean;
}

export interface DayCell {
  date: IsoDate;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  isPayday: boolean;
  dots: DayDot[];
  /** Dots beyond MAX_DOTS. */
  extra: number;
  billCount: number;
  paidCount: number;
  /** What a screen reader hears for the day's button. */
  label: string;
}

export interface MonthGrid {
  monthStart: IsoDate;
  title: string;
  weeks: DayCell[][];
}

function dotState(occurrence: Occurrence): DotState {
  if (occurrence.status === 'Paid' || occurrence.status === 'AutoMarked' || occurrence.status === 'Received') return 'paid';
  if (occurrence.status === 'Skipped') return 'skipped';
  return 'open';
}

export function monthTitle(date: IsoDate): string {
  const { year, month } = parseIso(date);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

export function longDate(date: IsoDate): string {
  const { month, day } = parseIso(date);
  return `${WEEKDAY_LONG[weekday(date)]}, ${MONTH_NAMES[month - 1]} ${day}`;
}

/** The first of the month `n` months from the month holding `date`. */
export function shiftMonth(date: IsoDate, n: number): IsoDate {
  return addMonthsClamped(startOfMonth(date), n, 1);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function cellLabel(date: IsoDate, isToday: boolean, isPayday: boolean, bills: number, paid: number): string {
  const parts = [longDate(date)];
  if (isToday) parts.push('today');
  if (isPayday) parts.push('payday');
  if (bills === 0) parts.push('no bills');
  else parts.push(plural(bills, 'bill', 'bills'), paid > 0 ? `${paid} paid` : 'none paid');
  return parts.join(', ');
}

/** The weeks of a month, Monday first, padded with the neighbouring months' days to fill whole weeks. */
export function buildMonthGrid(data: FinanceData, dateInMonth: IsoDate, today: IsoDate): MonthGrid {
  const monthStart = startOfMonth(dateInMonth);
  const gridStart = startOfWeek(monthStart);
  const gridEnd = addDays(startOfWeek(endOfMonth(dateInMonth)), 6);
  const names = new Map(data.bills.map((bill) => [bill.id, bill]));
  const paycheckNames = new Map(data.paychecks.map((paycheck) => [paycheck.id, paycheck.name]));
  const byDate = new Map<IsoDate, DayDot[]>();
  const push = (date: IsoDate, dot: DayDot) => byDate.set(date, [...(byDate.get(date) ?? []), dot]);

  for (const occurrence of paycheckOccurrences(data, gridStart, gridEnd, today)) {
    push(occurrence.date, {
      key: occurrence.id,
      name: paycheckNames.get(occurrence.templateId) ?? 'Paycheck',
      kind: 'paycheck',
      color: 'rgb(var(--fx-accent))',
      state: dotState(occurrence),
      late: occurrence.status === 'Unconfirmed',
    });
  }
  for (const occurrence of billOccurrences(data, gridStart, gridEnd, today)) {
    const bill = names.get(occurrence.templateId);
    if (!bill) continue;
    push(occurrence.date, {
      key: occurrence.id,
      name: bill.name,
      kind: 'bill',
      color: billColor(bill),
      state: dotState(occurrence),
      late: occurrence.status === 'Unconfirmed',
    });
  }

  const weeks: DayCell[][] = [];
  for (let weekStart = gridStart; weekStart <= gridEnd; weekStart = addDays(weekStart, 7)) {
    const week: DayCell[] = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(weekStart, offset);
      const all = byDate.get(date) ?? [];
      const bills = all.filter((dot) => dot.kind === 'bill');
      const paid = bills.filter((dot) => dot.state === 'paid').length;
      const isToday = date === today;
      const isPayday = all.some((dot) => dot.kind === 'paycheck' && dot.state !== 'skipped');
      // Paydays first, so the diamond is never the dot that gets cut off.
      const ordered = [...all].sort((a, b) => Number(b.kind === 'paycheck') - Number(a.kind === 'paycheck'));
      week.push({
        date,
        day: parseIso(date).day,
        inMonth: startOfMonth(date) === monthStart,
        isToday,
        isPayday,
        dots: ordered.slice(0, MAX_DOTS),
        extra: Math.max(0, ordered.length - MAX_DOTS),
        billCount: bills.length,
        paidCount: paid,
        label: cellLabel(date, isToday, isPayday, bills.length, paid),
      });
    }
    weeks.push(week);
  }
  return { monthStart, title: monthTitle(monthStart), weeks };
}

export interface DayDetail {
  date: IsoDate;
  paychecks: CycleLine[];
  bills: CycleLine[];
}

/** The rows for one tapped day: paychecks, then bills, as the same lines the Cycle screen shows. */
export function dayDetail(data: FinanceData, date: IsoDate, today: IsoDate): DayDetail {
  return {
    date,
    paychecks: paycheckLines(data, paycheckOccurrences(data, date, date, today)),
    bills: billLines(data, billOccurrences(data, date, date, today)),
  };
}

/** The colour for a row in the day list: the bill's own colour, or the accent for a paycheck. */
export function lineColor(data: FinanceData, line: CycleLine): string {
  const bill = data.bills.find((candidate) => candidate.id === line.templateId);
  return bill ? billColor(bill) : 'rgb(var(--fx-accent))';
}
