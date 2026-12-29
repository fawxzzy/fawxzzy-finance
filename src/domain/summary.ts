// Period summaries (day, week, cycle, month, year) and the monthly block. Contract: DOMAIN-RULES section 7.
import { cycleContaining, cyclesStartingIn, primaryPaycheck } from './cycles';
import { addDays, addMonthsClamped, endOfYear, startOfMonth, startOfWeek, startOfYear, compare } from './dates';
import { billLines, computeCycle, isCardPayment, paycheckLines, type CycleLine, type CycleResult } from './math';
import { scaleCents, sumCents } from './money';
import { billOccurrences, paycheckOccurrences } from './occurrences';
import type { Bill, BillRepeats, Cents, ContractInterval, FinanceData, IsoDate, Paycheck } from './types';

export type Period = 'day' | 'week' | 'cycle' | 'month' | 'year';

export const UNCATEGORIZED = 'Uncategorized';
export const NO_ACCOUNT = 'none';
export const MONTHLY_BLOCK_LABEL = 'before food and gas';

export interface PeriodSummary {
  period: Period;
  /** Half-open span `[start, end)`. */
  start: IsoDate;
  end: IsoDate;
  moneyInCents: Cents;
  /** Money in that is already Received. */
  receivedSoFarCents: Cents;
  /** Non-skipped paychecks in the period. */
  paycheckCount: number;
  billsOutCents: Cents;
  /** Bills Paid or AutoMarked. */
  paidSoFarCents: Cents;
  /** Bills Expected, EstimatedDate or Unconfirmed (overdue included). */
  stillDueCents: Cents;
  leftOverCents: Cents;
  /** Bills out by category (`Uncategorized` when none). */
  byCategory: Record<string, Cents>;
  /** Bills out by the account that pays them (`none` when unset). */
  byAccount: Record<string, Cents>;
}

type Totals = Omit<PeriodSummary, 'period' | 'start' | 'end'>;

function addToBucket(bucket: Record<string, Cents>, key: string, cents: Cents): void {
  bucket[key] = (bucket[key] ?? 0) + cents;
}

function totalsFromLines(paychecks: readonly CycleLine[], bills: readonly CycleLine[], leftOverCents?: Cents): Totals {
  const byCategory: Record<string, Cents> = {};
  const byAccount: Record<string, Cents> = {};
  let paidSoFarCents = 0;
  let stillDueCents = 0;
  for (const line of bills) {
    if (line.countedCents === 0) continue;
    addToBucket(byCategory, line.category ?? UNCATEGORIZED, line.countedCents);
    addToBucket(byAccount, line.accountId ?? NO_ACCOUNT, line.countedCents);
    if (line.status === 'Paid' || line.status === 'AutoMarked') paidSoFarCents += line.countedCents;
    else stillDueCents += line.countedCents;
  }
  const moneyInCents = sumCents(paychecks.map((line) => line.countedCents));
  const billsOutCents = paidSoFarCents + stillDueCents;
  return {
    moneyInCents,
    receivedSoFarCents: sumCents(paychecks.filter((line) => line.status === 'Received').map((line) => line.countedCents)),
    paycheckCount: paychecks.filter((line) => line.status !== 'Skipped').length,
    billsOutCents,
    paidSoFarCents,
    stillDueCents,
    leftOverCents: leftOverCents ?? moneyInCents - billsOutCents,
    byCategory,
    byAccount,
  };
}

function totalsFromCycle(result: CycleResult): Totals {
  return totalsFromLines(result.paychecks, [...result.overdue, ...result.due, ...result.cleared], result.leftOverCents);
}

function mergeBuckets(a: Record<string, Cents>, b: Record<string, Cents>): Record<string, Cents> {
  const merged = { ...a };
  for (const [key, cents] of Object.entries(b)) addToBucket(merged, key, cents);
  return merged;
}

function sumTotals(list: readonly Totals[]): Totals {
  return list.reduce<Totals>(
    (total, next) => ({
      moneyInCents: total.moneyInCents + next.moneyInCents,
      receivedSoFarCents: total.receivedSoFarCents + next.receivedSoFarCents,
      paycheckCount: total.paycheckCount + next.paycheckCount,
      billsOutCents: total.billsOutCents + next.billsOutCents,
      paidSoFarCents: total.paidSoFarCents + next.paidSoFarCents,
      stillDueCents: total.stillDueCents + next.stillDueCents,
      leftOverCents: total.leftOverCents + next.leftOverCents,
      byCategory: mergeBuckets(total.byCategory, next.byCategory),
      byAccount: mergeBuckets(total.byAccount, next.byAccount),
    }),
    totalsFromLines([], []),
  );
}

function nextMonthStart(date: IsoDate): IsoDate {
  return addMonthsClamped(startOfMonth(date), 1, 1);
}

/** Sums every cycle that starts in `[start, end)`: a 3-paycheck month shows its extra check. */
function totalsForCycleStarts(data: FinanceData, start: IsoDate, end: IsoDate, today: IsoDate): Totals {
  const cycles = cyclesStartingIn(data, start, addDays(end, -1));
  return sumTotals(cycles.map((cycle) => totalsFromCycle(computeCycle(data, cycle, today))));
}

/** Day and week: just the occurrences dated in the period (no allowance, set-asides or reserves, so save-for-it bills count in full). */
function totalsForOccurrences(data: FinanceData, start: IsoDate, end: IsoDate, today: IsoDate): Totals {
  const last = addDays(end, -1);
  const paychecks = paycheckLines(data, paycheckOccurrences(data, start, last, today));
  return totalsFromLines(paychecks, billLines(data, billOccurrences(data, start, last, today), false));
}

/**
 * Totals for the period containing `date`.
 * Month = sum of cycles starting in the month; year = sum of its months; day and week = occurrences dated in it.
 */
export function summarize(data: FinanceData, period: Period, date: IsoDate, today: IsoDate): PeriodSummary {
  switch (period) {
    case 'day':
      return { period, start: date, end: addDays(date, 1), ...totalsForOccurrences(data, date, addDays(date, 1), today) };
    case 'week': {
      const start = startOfWeek(date);
      const end = addDays(start, 7);
      return { period, start, end, ...totalsForOccurrences(data, start, end, today) };
    }
    case 'cycle': {
      const cycle = cycleContaining(data, date);
      return { period, start: cycle.start, end: cycle.end, ...totalsFromCycle(computeCycle(data, cycle, today)) };
    }
    case 'month': {
      const start = startOfMonth(date);
      const end = nextMonthStart(date);
      return { period, start, end, ...totalsForCycleStarts(data, start, end, today) };
    }
    case 'year': {
      const start = startOfYear(date);
      const end = addDays(endOfYear(date), 1);
      return { period, start, end, ...totalsForCycleStarts(data, start, end, today) };
    }
  }
}

export interface MonthlyBlock {
  takeHomeCents: Cents;
  billsCents: Cents;
  savingsTargetCents: Cents;
  leftPerMonthCents: Cents;
  leftPerWeekCents: Cents;
  label: typeof MONTHLY_BLOCK_LABEL;
}

type EquivalentRepeats = BillRepeats | Paycheck['schedule']['repeats'];

/** A steady-state monthly equivalent of one payment; one-time and irregular amounts are not recurring. */
export function monthlyEquivalentCents(
  amountCents: Cents,
  repeats: EquivalentRepeats,
  options: { everyMonths?: number; contractInterval?: ContractInterval } = {},
): Cents {
  switch (repeats) {
    case 'daily':
      return scaleCents(amountCents, 365, 12);
    case 'weekly':
      return scaleCents(amountCents, 52, 12);
    case 'biweekly':
      return scaleCents(amountCents, 26, 12);
    case 'semimonthly':
      return amountCents * 2;
    case 'monthly':
      return amountCents;
    case 'every_n_months':
      return scaleCents(amountCents, 1, Math.max(1, options.everyMonths ?? 1));
    case 'yearly':
      return scaleCents(amountCents, 1, 12);
    case 'contract':
      return options.contractInterval
        ? monthlyEquivalentCents(amountCents, options.contractInterval)
        : 0;
    default:
      return 0;
  }
}

function paycheckMonthlyCents(paycheck: Paycheck, isPrimary: boolean, today: IsoDate): Cents {
  if (paycheck.schedule.end !== undefined && compare(paycheck.schedule.end, today) < 0) return 0;
  const repeats = paycheck.schedule.repeats === 'contract' ? paycheck.contractInterval : paycheck.schedule.repeats;
  if (isPrimary && (repeats === 'weekly' || repeats === 'biweekly')) return paycheck.amountCents * 2;
  return monthlyEquivalentCents(paycheck.amountCents, paycheck.schedule.repeats, {
    ...(paycheck.contractInterval ? { contractInterval: paycheck.contractInterval } : {}),
  });
}

function billMonthlyCents(data: FinanceData, bill: Bill, today: IsoDate): Cents {
  if (bill.paused || isCardPayment(data, bill)) return 0;
  if (bill.schedule.end !== undefined && compare(bill.schedule.end, today) < 0) return 0;
  return monthlyEquivalentCents(bill.amountCents, bill.schedule.repeats, {
    ...(bill.schedule.everyMonths ? { everyMonths: bill.schedule.everyMonths } : {}),
  });
}

/**
 * Take-home for a 2-paycheck month, minus monthly-equivalent bills, minus the savings target:
 * what is left per month and per week (52/12 weeks a month), before food and gas.
 */
export function monthlyBlock(data: FinanceData, today: IsoDate): MonthlyBlock {
  const primaryId = primaryPaycheck(data)?.id;
  const takeHomeCents = sumCents(data.paychecks.map((paycheck) => paycheckMonthlyCents(paycheck, paycheck.id === primaryId, today)));
  const billsCents = sumCents(data.bills.map((bill) => billMonthlyCents(data, bill, today)));
  const savingsTargetCents = data.settings.savingsTargetCents ?? 0;
  const leftPerMonthCents = takeHomeCents - billsCents - savingsTargetCents;
  return {
    takeHomeCents,
    billsCents,
    savingsTargetCents,
    leftPerMonthCents,
    leftPerWeekCents: scaleCents(leftPerMonthCents, 12, 52),
    label: MONTHLY_BLOCK_LABEL,
  };
}
