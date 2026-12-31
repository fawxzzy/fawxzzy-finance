// The add / edit form's logic, with no React: the draft a person is typing (everything is text until it is
// checked), the steps for each kind of item, the plain-sentence problems of each step, and the stored
// records a finished draft turns into. Money typed in dollars becomes integer cents here and nowhere else.
import {
  addDays,
  compare,
  isValidIsoDate,
  occurrencesBetween,
  isStoredBillColor,
  isBillIcon,
  isValidLast4,
  parseIso,
  validateSchedule,
  MAX_NOTES_LENGTH,
  cleanNotes,
  type Account,
  type Bill,
  type BillRepeats,
  type BillType,
  type ContractInterval,
  type FinanceData,
  type HolidayRule,
  type IsoDate,
  type Paycheck,
  type PaycheckRepeats,
  type Schedule,
} from '../../domain';
import { centsToInput, parseMoneyInput } from '../../shell/money-input';
import { billTypeOf } from '../bills/model';
import { MAX_CATEGORY_LENGTH } from '../settings/categories';

export type EditKind = 'bill' | 'paycheck';

export type StepId = 'kind' | 'name' | 'type' | 'amount' | 'repeats' | 'due' | 'dates' | 'account' | 'look' | 'category' | 'options' | 'notes' | 'payoff' | 'paycheck';

export const NEW_ACCOUNT = 'new';

export interface Draft {
  kind: EditKind;
  /** '' while adding; the stored id when editing. */
  id: string;
  name: string;
  billType: BillType;
  amount: string;
  repeats: BillRepeats | PaycheckRepeats;
  anchor: string;
  dayOfMonth: string;
  secondDayOfMonth: string;
  everyMonths: string;
  start: string;
  end: string;
  contractInterval: '' | ContractInterval;
  /** Paid from (bill) or deposits to (paycheck); '' for none. */
  accountId: string;
  category: string;
  /** A BILL_ICONS id, or '' for none. */
  icon: string;
  /** A BILL_COLOR_NAMES name, or '' for none (the calendar then picks one from the id). */
  color: string;
  notes: string;
  dateIsEstimate: boolean;
  autoMarkPaid: boolean;
  saveForIt: boolean;
  holidayRule: HolidayRule;
  isPrimary: boolean;
  /** Payoff: the loan or card this bill pays down, or NEW_ACCOUNT. */
  payAccountId: string;
  newAccountName: string;
  /** Last four digits only, optional. */
  newAccountLast4: string;
  balance: string;
  balanceAsOf: string;
  apr: string;
}

export const BILL_REPEATS: ReadonlyArray<{ value: BillRepeats; label: string }> = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'semimonthly', label: 'Twice a month' },
  { value: 'monthly', label: 'Every month' },
  { value: 'every_n_months', label: 'Every few months' },
  { value: 'yearly', label: 'Every year' },
  { value: 'one_time', label: 'One time only' },
];

export const PAYCHECK_REPEATS: ReadonlyArray<{ value: PaycheckRepeats; label: string }> = [
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'semimonthly', label: 'Twice a month' },
  { value: 'monthly', label: 'Every month' },
  { value: 'irregular', label: 'Irregular (I add each one when it lands)' },
  { value: 'contract', label: 'Contract (it ends on a date)' },
  { value: 'one_time', label: 'One time only' },
];

export const CONTRACT_INTERVALS: ReadonlyArray<{ value: ContractInterval; label: string }> = [
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Every month' },
];


export const PAUSE_REASONS: readonly string[] = ['cancelled', 'someone else pays'];

export const STEP_TITLE: Record<StepId, string> = {
  kind: 'What are you adding?',
  name: 'What is it called?',
  type: 'What kind of bill is it?',
  amount: 'How much is it?',
  repeats: 'How often does it repeat?',
  due: 'When is it due?',
  dates: 'Start and end dates',
  account: 'Which account?',
  look: 'Pick an icon and a color',
  category: 'Which category?',
  options: 'A few options',
  notes: 'Any notes?',
  payoff: 'About the balance',
  paycheck: 'Paycheck details',
};

const dayOf = (date: string): string => (isValidIsoDate(date) ? String(parseIso(date).day) : '');

export function blankDraft(kind: EditKind, today: IsoDate, data: FinanceData): Draft {
  return {
    kind,
    id: '',
    name: '',
    billType: 'fixed',
    amount: '',
    repeats: kind === 'bill' ? 'monthly' : 'biweekly',
    anchor: today,
    dayOfMonth: dayOf(today),
    secondDayOfMonth: '15',
    everyMonths: '3',
    start: '',
    end: '',
    contractInterval: '',
    accountId: '',
    category: '',
    icon: '',
    color: '',
    notes: '',
    dateIsEstimate: false,
    autoMarkPaid: false,
    saveForIt: false,
    holidayRule: 'before',
    isPrimary: kind === 'paycheck' && data.paychecks.length === 0,
    payAccountId: '',
    newAccountName: '',
    newAccountLast4: '',
    balance: '',
    balanceAsOf: today,
    apr: '',
  };
}

const ROLLS_FORWARD: ReadonlySet<string> = new Set(['daily', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'every_n_months', 'yearly', 'contract']);

/** The dates a stored schedule really lands on: a bill never exists before its start (or, without one, its anchor). */
function landsOn(schedule: Schedule, kind: EditKind, from: IsoDate, to: IsoDate, contractInterval?: ContractInterval): IsoDate[] {
  const effective = kind === 'bill' ? { ...schedule, start: schedule.start ?? schedule.anchor } : schedule;
  return occurrencesBetween(effective, from, to, contractInterval);
}

/**
 * The form asks for the NEXT due date (or a payday it counts from), but the stored anchor is often the first
 * one, long past. A repeating schedule whose anchor is before today is re-anchored on its first date on or after
 * today, and a bill keeps its old anchor as its start, so the dates it lands on are exactly the same. A candidate
 * that would change any date (a month-end or Feb 29 clamp) is skipped; when none fits, the stored anchor stays.
 */
export function rollAnchorForward(schedule: Schedule, kind: EditKind, today: IsoDate, contractInterval?: ContractInterval): Schedule {
  if (!isValidIsoDate(schedule.anchor) || compare(schedule.anchor, today) >= 0 || !ROLLS_FORWARD.has(schedule.repeats)) return schedule;
  const months = schedule.repeats === 'every_n_months' ? Math.max(1, schedule.everyMonths ?? 1) : 12;
  const horizon = addDays(today, Math.min(366 * 50, Math.max(1500, months * 32 + 32)));
  const lo = addDays(compare(schedule.start ?? schedule.anchor, schedule.anchor) < 0 ? (schedule.start as IsoDate) : schedule.anchor, -800);
  const hi = addDays(horizon, 800);
  let before: IsoDate[];
  let candidates: IsoDate[];
  try {
    before = landsOn(schedule, kind, lo, hi, contractInterval);
    candidates = landsOn(schedule, kind, today, horizon, contractInterval).slice(0, 60);
  } catch {
    return schedule; // an anchor centuries back: too wide to prove, so it is left as stored
  }
  const keepStart = kind === 'bill' && schedule.start === undefined ? { start: schedule.anchor } : {};
  for (const anchor of candidates) {
    const rolled: Schedule = { ...schedule, ...keepStart, anchor };
    // A month day that came from the old anchor stays explicit, so the clamp of a short month cannot move it.
    if ((schedule.repeats === 'monthly' || schedule.repeats === 'every_n_months') && schedule.dayOfMonth === undefined) {
      rolled.dayOfMonth = parseIso(schedule.anchor).day;
    }
    const after = landsOn(rolled, kind, lo, hi, contractInterval);
    if (after.length === before.length && after.every((date, index) => date === before[index])) return rolled;
  }
  return schedule;
}

function scheduleFields(
  stored: Schedule,
  today: IsoDate,
  kind: EditKind,
  contractInterval?: ContractInterval,
): Pick<Draft, 'anchor' | 'dayOfMonth' | 'secondDayOfMonth' | 'everyMonths' | 'start' | 'end'> {
  const schedule = rollAnchorForward(stored, kind, today, contractInterval);
  const anchor = schedule.anchor || today;
  // The domain's own defaults: a month day comes from the anchor, the twice-a-month days are the 1st and 15th.
  const firstDay = schedule.repeats === 'semimonthly' ? '1' : dayOf(anchor) || '1';
  return {
    anchor,
    dayOfMonth: String(schedule.dayOfMonth ?? firstDay),
    secondDayOfMonth: String(schedule.secondDayOfMonth ?? 15),
    everyMonths: String(schedule.everyMonths ?? 3),
    start: schedule.start ?? '',
    end: schedule.end ?? '',
  };
}

export function draftFromBill(bill: Bill, data: FinanceData, today: IsoDate): Draft {
  const pays = data.accounts.find((account) => account.id === bill.paysAccountId);
  return {
    ...blankDraft('bill', today, data),
    id: bill.id,
    name: bill.name,
    billType: billTypeOf(bill),
    amount: centsToInput(bill.amountCents),
    repeats: bill.schedule.repeats,
    ...scheduleFields(bill.schedule, today, 'bill'),
    accountId: bill.accountId ?? '',
    category: bill.category ?? '',
    icon: bill.icon ?? '',
    color: bill.color ?? '',
    notes: bill.notes ?? '',
    dateIsEstimate: bill.dateIsEstimate === true,
    autoMarkPaid: bill.autoMarkPaid === true,
    saveForIt: bill.saveForIt === true,
    payAccountId: bill.paysAccountId ?? '',
    balance: pays?.balanceCents !== undefined ? centsToInput(pays.balanceCents) : '',
    balanceAsOf: pays?.balanceAsOf ?? today,
    apr: bill.apr !== undefined ? String(bill.apr) : '',
  };
}

export function draftFromPaycheck(paycheck: Paycheck, data: FinanceData, today: IsoDate): Draft {
  return {
    ...blankDraft('paycheck', today, data),
    id: paycheck.id,
    name: paycheck.name,
    amount: centsToInput(paycheck.amountCents),
    repeats: paycheck.schedule.repeats,
    ...scheduleFields(paycheck.schedule, today, 'paycheck', paycheck.contractInterval),
    contractInterval: paycheck.contractInterval ?? '',
    accountId: paycheck.depositAccountId ?? '',
    holidayRule: paycheck.holidayRule,
    isPrimary: paycheck.isPrimary === true,
    icon: paycheck.icon ?? '',
    color: paycheck.color ?? '',
  };
}

/** The repeat rule changes what else is asked, and a one-time bill is its own type. */
export function withRepeats(draft: Draft, repeats: Draft['repeats']): Draft {
  if (draft.kind === 'paycheck') return { ...draft, repeats };
  const billType: BillType = repeats === 'one_time' ? 'one_time' : draft.billType === 'one_time' ? 'fixed' : draft.billType;
  return { ...draft, repeats, billType };
}

export function withBillType(draft: Draft, billType: BillType): Draft {
  const repeats: Draft['repeats'] = billType === 'one_time' ? 'one_time' : draft.repeats === 'one_time' ? 'monthly' : draft.repeats;
  return { ...draft, billType, repeats };
}

/** A new due date carries the day of the month along, unless the person had set a different day. */
export function withAnchor(draft: Draft, anchor: string): Draft {
  const follows = draft.dayOfMonth === '' || draft.dayOfMonth === dayOf(draft.anchor);
  return { ...draft, anchor, dayOfMonth: follows && dayOf(anchor) ? dayOf(anchor) : draft.dayOfMonth };
}

export function hasSchedule(draft: Draft): boolean {
  return draft.repeats !== 'irregular';
}

/** Steps in order for this draft (the review screen comes after the last one). */
export function stepsFor(draft: Draft, isNew: boolean): StepId[] {
  const steps: StepId[] = [];
  if (isNew) steps.push('kind');
  steps.push('name');
  if (draft.kind === 'bill') steps.push('type');
  steps.push('amount');
  if (!(draft.kind === 'bill' && draft.billType === 'one_time')) steps.push('repeats');
  if (hasSchedule(draft)) steps.push('due');
  if (hasSchedule(draft) && draft.repeats !== 'one_time') steps.push('dates');
  steps.push('account');
  if (draft.kind === 'bill') {
    steps.push('look', 'category', 'options', 'notes');
    if (draft.billType === 'payoff') steps.push('payoff');
  } else {
    steps.push('look', 'paycheck');
  }
  return steps;
}

/** The end date applies to fixed-term bills and to paychecks; other bills run until stopped. */
export function usesEndDate(draft: Draft): boolean {
  if (draft.kind === 'paycheck') return draft.repeats !== 'one_time' && draft.repeats !== 'irregular';
  return draft.billType === 'fixed_term';
}

export function endIsRequired(draft: Draft): boolean {
  return draft.kind === 'paycheck' ? draft.repeats === 'contract' : draft.billType === 'fixed_term';
}

export function canSaveForIt(draft: Draft): boolean {
  return draft.kind === 'bill' && (draft.repeats === 'yearly' || draft.repeats === 'every_n_months');
}

function wholeNumber(text: string): number | null {
  return /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : null;
}

/** The one APR grammar: 0 to 100 with at most 2 decimals. The database keeps basis points (apr_bps), so a 3rd decimal could not be stored as typed. */
export function parseApr(text: string): number | null {
  const cleaned = text.trim().replace(/%$/, '').trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value <= 100 ? value : null;
}

/** The schedule a draft describes. Only the fields the repeat rule uses are kept. */
export function buildSchedule(draft: Draft): Schedule {
  const schedule: Schedule = { repeats: draft.repeats, anchor: draft.anchor };
  const day = wholeNumber(draft.dayOfMonth);
  switch (draft.repeats) {
    case 'monthly':
      if (day !== null) schedule.dayOfMonth = day;
      break;
    case 'every_n_months': {
      if (day !== null) schedule.dayOfMonth = day;
      const n = wholeNumber(draft.everyMonths);
      if (n !== null) schedule.everyMonths = n;
      break;
    }
    case 'semimonthly': {
      const first = wholeNumber(draft.dayOfMonth);
      const second = wholeNumber(draft.secondDayOfMonth);
      if (first !== null) schedule.dayOfMonth = first;
      if (second !== null) schedule.secondDayOfMonth = second;
      break;
    }
    default:
      break;
  }
  if (draft.repeats !== 'one_time') {
    if (draft.start !== '') schedule.start = draft.start;
    if (draft.end !== '' && usesEndDate(draft)) schedule.end = draft.end;
  }
  return schedule;
}

function interval(draft: Draft): ContractInterval | undefined {
  return draft.repeats === 'contract' && draft.contractInterval !== '' ? draft.contractInterval : undefined;
}

const MONEY_HINT = 'Enter the amount like 900.00.';

export function stepProblems(draft: Draft, step: StepId): string[] {
  const problems: string[] = [];
  switch (step) {
    case 'name':
      if (draft.name.trim() === '') problems.push('Give it a name so you can find it later.');
      else if (draft.name.trim().length > 80) problems.push('Keep the name under 80 characters.');
      break;
    case 'amount': {
      const cents = parseMoneyInput(draft.amount);
      if (cents === null) problems.push(MONEY_HINT);
      else if (cents <= 0) problems.push('The amount has to be more than $0.00.');
      break;
    }
    case 'due': {
      if (draft.repeats === 'irregular') break;
      if (!isValidIsoDate(draft.anchor)) {
        problems.push('Pick a due date.');
        break;
      }
      if (draft.repeats === 'monthly' || draft.repeats === 'every_n_months') {
        if (wholeNumber(draft.dayOfMonth) === null) problems.push('Day of the month must be a number from 1 to 31.');
      }
      if (draft.repeats === 'semimonthly') {
        const first = wholeNumber(draft.dayOfMonth);
        const second = wholeNumber(draft.secondDayOfMonth);
        if (first === null || second === null) problems.push('Both days of the month must be numbers from 1 to 31.');
        else if (first === second) problems.push('Pick two different days of the month.');
      }
      if (draft.repeats === 'every_n_months' && wholeNumber(draft.everyMonths) === null) {
        problems.push('Every N months needs N of 1 or more.');
      }
      const extra = validateSchedule({ ...buildSchedule(draft), start: undefined, end: undefined }, interval(draft)).filter(
        (text) => !problems.includes(text) && !/contract/i.test(text),
      );
      problems.push(...extra);
      break;
    }
    case 'dates': {
      if (draft.start !== '' && !isValidIsoDate(draft.start)) problems.push('The start date is not a valid date.');
      if (usesEndDate(draft)) {
        if (draft.end !== '' && !isValidIsoDate(draft.end)) problems.push('The end date is not a valid date.');
        if (endIsRequired(draft) && draft.end === '') {
          problems.push(draft.kind === 'paycheck' ? 'A contract needs an end date.' : 'A fixed-term bill needs an end date.');
        }
      }
      if (draft.repeats === 'contract' && draft.contractInterval === '') problems.push('A contract needs a pay interval.');
      if (draft.start !== '' && draft.end !== '' && usesEndDate(draft) && isValidIsoDate(draft.start) && isValidIsoDate(draft.end)) {
        if (compare(draft.start, draft.end) > 0) problems.push('The start date is after the end date.');
      }
      break;
    }
    case 'category':
      if (draft.category.trim().length > MAX_CATEGORY_LENGTH) problems.push(`Keep the category under ${MAX_CATEGORY_LENGTH + 1} characters.`);
      break;
    case 'look':
      if (draft.icon !== '' && !isBillIcon(draft.icon)) problems.push('Pick an icon from the list, or choose none.');
      if (draft.color !== '' && !isStoredBillColor(draft.color)) problems.push('Pick a color from the list, or choose none.');
      break;
    case 'notes':
      if (draft.notes.length > MAX_NOTES_LENGTH) problems.push(`Keep the notes under ${MAX_NOTES_LENGTH + 1} characters.`);
      break;
    case 'payoff': {
      if (draft.payAccountId === '') problems.push('Pick the loan or card this pays down, or add a new one.');
      if (draft.payAccountId === NEW_ACCOUNT) {
        if (draft.newAccountName.trim() === '') problems.push('Give the loan a nickname, like "Car loan".');
        if (draft.newAccountLast4 !== '' && !isValidLast4(draft.newAccountLast4)) {
          problems.push('Use only the last 4 digits of the account, numbers only. Never the full number.');
        }
      }
      const balance = parseMoneyInput(draft.balance);
      if (balance === null) problems.push('Enter the balance left like 12000.00.');
      if (!isValidIsoDate(draft.balanceAsOf)) problems.push('Pick the date that balance was true.');
      if (draft.apr.trim() !== '' && parseApr(draft.apr) === null) problems.push('The interest rate is a number from 0 to 100 with at most 2 decimals, like 6.5.');
      break;
    }
    default:
      break;
  }
  return problems;
}

export interface FoundProblem {
  step: StepId;
  text: string;
}

/** Every problem across the steps that apply, first step first. */
export function allProblems(draft: Draft, isNew: boolean): FoundProblem[] {
  const found: FoundProblem[] = [];
  for (const step of stepsFor(draft, isNew)) {
    for (const text of stepProblems(draft, step)) found.push({ step, text });
  }
  return found;
}

export interface SavePlan {
  /** Saved first (a payoff bill's loan account, with the typed balance). */
  account?: Account;
  bill?: Bill;
  paycheck?: Paycheck;
  /** Other paychecks that lose the "sets my cycles" flag. */
  unflagged: Paycheck[];
}

function omit<T extends object>(value: T | undefined, keys: readonly string[]): Partial<T> {
  const copy: Record<string, unknown> = { ...(value ?? {}) };
  for (const key of keys) delete copy[key];
  return copy as Partial<T>;
}

const BILL_FIELDS = ['name', 'amountCents', 'schedule', 'category', 'accountId', 'paysAccountId', 'autoMarkPaid', 'dateIsEstimate', 'saveForIt', 'apr', 'billType', 'icon', 'color', 'notes'];
const PAYCHECK_FIELDS = ['name', 'amountCents', 'schedule', 'holidayRule', 'contractInterval', 'depositAccountId', 'isPrimary', 'icon', 'color'];

/** Turns a checked draft into stored records. Fields the form does not ask about (paused, pay split) are kept as they were. */
export function planSave(draft: Draft, data: FinanceData, newId: (prefix: string) => string): SavePlan {
  const amountCents = parseMoneyInput(draft.amount) ?? 0;
  const schedule = buildSchedule(draft);
  if (draft.kind === 'paycheck') {
    const original = data.paychecks.find((paycheck) => paycheck.id === draft.id);
    const contract = interval(draft);
    const paycheck: Paycheck = {
      ...omit(original, PAYCHECK_FIELDS),
      id: draft.id || newId('paycheck'),
      name: draft.name.trim(),
      amountCents,
      schedule: schedule as Paycheck['schedule'],
      holidayRule: draft.holidayRule,
      ...(contract ? { contractInterval: contract } : {}),
      ...(draft.accountId !== '' ? { depositAccountId: draft.accountId } : {}),
      ...(draft.isPrimary ? { isPrimary: true } : {}),
      ...(isBillIcon(draft.icon) ? { icon: draft.icon } : {}),
      ...(isStoredBillColor(draft.color) ? { color: draft.color.trim() } : {}),
    };
    const unflagged = draft.isPrimary
      ? data.paychecks.filter((other) => other.id !== paycheck.id && other.isPrimary).map((other) => omit(other, ['isPrimary']) as Paycheck)
      : [];
    return { paycheck, unflagged };
  }

  const original = data.bills.find((bill) => bill.id === draft.id);
  const payoff = draft.billType === 'payoff';
  let account: Account | undefined;
  let paysAccountId: string | undefined;
  if (payoff) {
    const balanceCents = parseMoneyInput(draft.balance) ?? 0;
    if (draft.payAccountId === NEW_ACCOUNT) {
      paysAccountId = newId('account');
      account = {
        id: paysAccountId,
        nickname: draft.newAccountName.trim(),
        type: 'loan',
        ...(draft.newAccountLast4 !== '' ? { last4: draft.newAccountLast4 } : {}),
        balanceCents,
        balanceAsOf: draft.balanceAsOf,
      };
    } else {
      paysAccountId = draft.payAccountId;
      const existing = data.accounts.find((candidate) => candidate.id === paysAccountId);
      if (existing) account = { ...existing, balanceCents, balanceAsOf: draft.balanceAsOf };
    }
  }
  const apr = payoff ? parseApr(draft.apr) : null;
  const bill: Bill = {
    ...omit(original, BILL_FIELDS),
    id: draft.id || newId('bill'),
    name: draft.name.trim(),
    amountCents,
    schedule: schedule as Bill['schedule'],
    billType: draft.billType,
    ...(draft.category.trim() !== '' ? { category: draft.category.trim() } : {}),
    ...(isBillIcon(draft.icon) ? { icon: draft.icon } : {}),
    ...(isStoredBillColor(draft.color) ? { color: draft.color.trim() } : {}),
    ...(cleanNotes(draft.notes) !== undefined ? { notes: cleanNotes(draft.notes) } : {}),
    ...(draft.accountId !== '' ? { accountId: draft.accountId } : {}),
    ...(paysAccountId ? { paysAccountId } : {}),
    ...(draft.autoMarkPaid ? { autoMarkPaid: true } : {}),
    ...(draft.dateIsEstimate ? { dateIsEstimate: true } : {}),
    ...(draft.saveForIt && canSaveForIt(draft) ? { saveForIt: true } : {}),
    ...(apr !== null ? { apr } : {}),
  };
  return { account, bill, unflagged: [] };
}
