// Payoff: balance left on a loan or card and the estimated payoff date. Contract: DOMAIN-RULES section 9.
import { addDays, addMonthsClamped } from './dates';
import { roundHalfAway } from './money';
import { billOccurrences } from './occurrences';
import { occurrencesBetween } from './schedule';
import type { Bill, BillRepeats, Cents, FinanceData, IsoDate } from './types';

/** Estimates stop after this many years. */
export const PAYOFF_CAP_YEARS = 50;

export type PayoffEstimate =
  | { kind: 'unknown' }
  | { kind: 'paid_off' }
  | { kind: 'never' }
  | { kind: 'date'; date: IsoDate; payments: number; balanceCents: Cents };

/** Interest periods per year; monthly bills give the contract's APR/12 per payment. */
function periodsPerYear(repeats: BillRepeats, everyMonths: number | undefined): number {
  switch (repeats) {
    case 'daily':
      return 365;
    case 'weekly':
      return 52;
    case 'biweekly':
      return 26;
    case 'semimonthly':
      return 24;
    case 'monthly':
      return 12;
    case 'every_n_months':
      return 12 / Math.max(1, everyMonths ?? 1);
    default:
      return 1;
  }
}

/**
 * The typed balance of the account this bill pays, minus every Paid or AutoMarked payment dated
 * after the balance's as-of date and before today. Undefined without an account balance and date.
 */
export function balanceLeft(data: FinanceData, bill: Bill, today: IsoDate): Cents | undefined {
  const account = data.accounts.find((candidate) => candidate.id === bill.paysAccountId);
  if (account?.balanceCents === undefined || account.balanceAsOf === undefined) return undefined;
  const paid = billOccurrences(data, addDays(account.balanceAsOf, 1), addDays(today, -1), today)
    .filter(
      (occurrence) =>
        occurrence.templateId === bill.id && (occurrence.status === 'Paid' || occurrence.status === 'AutoMarked'),
    )
    .reduce((total, occurrence) => total + occurrence.amountCents, 0);
  return account.balanceCents - paid;
}

/**
 * Steps the bill's schedule from today, charging APR over the payment period on the balance before each
 * payment. `never` when a payment does not beat the interest or the balance outlasts 50 years.
 */
export function estimatePayoff(data: FinanceData, bill: Bill, today: IsoDate): PayoffEstimate {
  const start = balanceLeft(data, bill, today);
  if (start === undefined || bill.paused) return { kind: 'unknown' };
  if (start <= 0) return { kind: 'paid_off' };
  const perYear = periodsPerYear(bill.schedule.repeats, bill.schedule.everyMonths);
  const dates = occurrencesBetween(
    { ...bill.schedule, start: bill.schedule.start ?? bill.schedule.anchor },
    today,
    addMonthsClamped(today, PAYOFF_CAP_YEARS * 12),
  );
  let balance = start;
  let payments = 0;
  for (const date of dates) {
    const interest = roundHalfAway((balance * (bill.apr ?? 0)) / (100 * perYear));
    if (bill.amountCents <= interest) return { kind: 'never' };
    balance += interest - bill.amountCents;
    payments += 1;
    if (balance <= 0) return { kind: 'date', date, payments, balanceCents: start };
  }
  return { kind: 'never' };
}
