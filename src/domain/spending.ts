// Everyday spending helpers: which logged amounts fall in a span, and what one day's allowance has left.
// The cycle totals ("allowance against logged", over or under) stay in `computeCycle` (math.ts), which uses
// `spendBetween` too, so there is one way to say "the entries in this span". Logged spending is never a bill.
import { compare } from './dates';
import { sumCents } from './money';
import type { Cents, FinanceData, IsoDate, SpendLog } from './types';

/** Entries dated from `first` to `last`, both days included, in log order. */
export function spendBetween(log: readonly SpendLog[], first: IsoDate, last: IsoDate): SpendLog[] {
  return log.filter((entry) => compare(entry.date, first) >= 0 && compare(entry.date, last) <= 0);
}

/** Newest date first; entries of one day keep their log order. */
export function newestFirst(entries: readonly SpendLog[]): SpendLog[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => compare(b.entry.date, a.entry.date) || a.index - b.index)
    .map(({ entry }) => entry);
}

export function spentOn(log: readonly SpendLog[], date: IsoDate): Cents {
  return sumCents(log.filter((entry) => entry.date === date).map((entry) => entry.amountCents));
}

export interface DayAllowance {
  enabled: boolean;
  perDayCents: Cents;
  spentCents: Cents;
  /** Allowance minus spent on that day: negative means over. 0 when the allowance is off. */
  leftCents: Cents;
}

export function dayAllowance(data: Pick<FinanceData, 'settings' | 'spendLog'>, date: IsoDate): DayAllowance {
  const { allowanceEnabled, allowanceCents } = data.settings;
  const spentCents = spentOn(data.spendLog, date);
  return {
    enabled: allowanceEnabled,
    perDayCents: allowanceCents,
    spentCents,
    leftCents: allowanceEnabled ? allowanceCents - spentCents : 0,
  };
}

/** Logged spending of a span grouped by category (`Uncategorized` when none), biggest first. */
export function spendByCategory(entries: readonly SpendLog[]): Array<{ category: string; cents: Cents }> {
  const totals = new Map<string, Cents>();
  for (const entry of entries) {
    const name = entry.category?.trim() || 'Uncategorized';
    totals.set(name, (totals.get(name) ?? 0) + entry.amountCents);
  }
  return [...totals.entries()].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category));
}
