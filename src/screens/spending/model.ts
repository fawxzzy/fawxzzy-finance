// Everyday spending, no React: what the form's text turns into, the plain-sentence problems, and the numbers the
// screen shows. The sums come from the domain (`computeCycle`, `dayAllowance`, `spendBetween`); nothing is added
// up twice here. Money typed in dollars becomes integer cents in this file and in money-input.ts only.
import {
  addDays,
  computeCycle,
  cycleContaining,
  dayAllowance,
  formatShort,
  isValidIsoDate,
  compare,
  newestFirst,
  spendBetween,
  spendByCategory,
  type AllowanceResult,
  type Cents,
  type Cycle,
  type DayAllowance,
  type FinanceData,
  type IsoDate,
  type SpendLog,
} from '../../domain';
import { parseMoneyInput } from '../../shell/money-input';

export const MAX_SPEND_NOTE = 80;
export const MAX_SPEND_CATEGORY = 40;

export interface SpendForm {
  amount: string;
  date: string;
  category: string;
  note: string;
}

export function blankSpendForm(today: IsoDate): SpendForm {
  return { amount: '', date: today, category: '', note: '' };
}

export type SpendCheck = { ok: true; entry: Omit<SpendLog, 'id'> } | { ok: false; problems: string[] };

/**
 * Checks the quick-log form. The date can be today or earlier: you log what you already spent. When the cycle's
 * first day is given, an earlier day is refused: the list below the form only shows this cycle, so an entry
 * from before it could never be seen or deleted.
 */
export function checkSpendForm(form: SpendForm, today: IsoDate, cycleStart?: IsoDate): SpendCheck {
  const problems: string[] = [];
  const cents = parseMoneyInput(form.amount);
  if (cents === null) problems.push('Enter the amount like 12.50.');
  else if (cents <= 0) problems.push('The amount has to be more than $0.00.');
  if (!isValidIsoDate(form.date)) problems.push('Pick the day you spent it.');
  else if (compare(form.date, today) > 0) problems.push('Pick today or an earlier day. Log it after you spend it.');
  else if (cycleStart !== undefined && compare(form.date, cycleStart) < 0) {
    problems.push(`Pick a day in this cycle, ${formatShort(cycleStart)} or later. Earlier days are not shown here.`);
  }
  if (form.note.trim().length > MAX_SPEND_NOTE) problems.push(`Keep the note under ${MAX_SPEND_NOTE + 1} characters.`);
  if (form.category.trim().length > MAX_SPEND_CATEGORY) problems.push(`Keep the category under ${MAX_SPEND_CATEGORY + 1} characters.`);
  if (problems.length > 0 || cents === null) return { ok: false, problems };
  const note = form.note.trim();
  const category = form.category.trim();
  return {
    ok: true,
    entry: {
      date: form.date,
      amountCents: cents,
      ...(note !== '' ? { note } : {}),
      ...(category !== '' ? { category } : {}),
    },
  };
}

/** The daily allowance field: a plain dollar amount above $0. Null when it is not one. */
export function parseAllowance(text: string): Cents | null {
  const cents = parseMoneyInput(text);
  return cents !== null && cents > 0 ? cents : null;
}

export interface SpendingView {
  cycle: Cycle;
  today: DayAllowance;
  /** The cycle holding today: allowance against logged, from the domain. */
  allowance: AllowanceResult;
  /** Every logged amount in the cycle, newest first. */
  entries: SpendLog[];
  byCategory: Array<{ category: string; cents: Cents }>;
  loggedCents: Cents;
}

export function spendingView(data: FinanceData, today: IsoDate): SpendingView {
  const cycle = cycleContaining(data, today);
  const result = computeCycle(data, cycle, today);
  const entries = newestFirst(spendBetween(data.spendLog, cycle.start, addDays(cycle.end, -1)));
  return {
    cycle,
    today: dayAllowance(data, today),
    allowance: result.allowance,
    entries,
    byCategory: spendByCategory(entries),
    loggedCents: result.loggedSpendingCents,
  };
}
