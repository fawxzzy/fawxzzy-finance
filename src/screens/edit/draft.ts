// The add / edit form's logic, with no React: the draft a person is typing (everything is text until it is
// checked), the steps for each kind of item, the plain-sentence problems of each step, and the stored
// records a finished draft turns into. Money typed in dollars becomes integer cents here and nowhere else.
import {
  addDays,
  billScheduledDates,
  compare,
  formatShort,
  maxDate,
  daysInMonth,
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
  /**
   * Editing: the day the form itself put in the date field (today, for an item whose old date lends no weekday or month
   * day, see `anchorForRepeats`); '' once the person types a date, and while nothing was put there. Only a date the form
   * put there is taken back when the stored rule is chosen again (review round 9: a typed today is the person's own).
   */
  lentAnchor: string;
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
  /** Editing only: what the form started from, so saving an untouched schedule changes nothing. Null while adding. */
  base: ScheduleBase | null;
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
    lentAnchor: '',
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
    base: null,
  };
}

/** The dates a stored schedule really lands on: a bill never exists before its start (or, without one, its anchor). */
function landsOn(schedule: Schedule, kind: EditKind, from: IsoDate, to: IsoDate, contractInterval?: ContractInterval): IsoDate[] {
  return kind === 'bill' ? billScheduledDates(schedule, from, to) : occurrencesBetween(schedule, from, to, contractInterval);
}

/**
 * The real next date a stored schedule lands on (today or later), for the form's "Next due date" field: the stored
 * anchor is often the first date, long past. Month-end and Feb 29 clamps are honoured (a 31st bill shows Feb 28).
 * Only the window from today on is computed, so an anchor years back costs nothing. With no date ahead (one time,
 * irregular, an ended contract) the stored anchor stays. This is for showing only: `savedSchedule` decides what is
 * stored, and saving with the date left as shown keeps the stored anchor.
 */
export function nextScheduledDate(schedule: Schedule, kind: EditKind, today: IsoDate, contractInterval?: ContractInterval): IsoDate {
  const ahead = dateAhead(schedule, kind, today, contractInterval);
  return ahead === undefined || ahead === 'none' ? schedule.anchor : ahead;
}

/**
 * The first date a repeating schedule lands on from today on; 'none' when it has none ahead (ended), undefined when
 * that cannot be said (one time, irregular, an invalid anchor, an unusable stored schedule).
 */
function dateAhead(schedule: Schedule, kind: EditKind, today: IsoDate, contractInterval?: ContractInterval): IsoDate | 'none' | undefined {
  if (!isValidIsoDate(schedule.anchor)) return undefined;
  if (schedule.repeats === 'one_time' || schedule.repeats === 'irregular') return undefined;
  // A future anchor is not always the next date: a later start, or a month day other than the anchor's, moves it.
  const months = schedule.repeats === 'every_n_months' ? Math.max(1, schedule.everyMonths ?? 1) : 12;
  try {
    for (const days of [62, Math.min(366 * 50, Math.max(1500, months * 32 + 32))]) {
      const next = landsOn(schedule, kind, today, addDays(today, days), contractInterval)[0];
      if (next !== undefined) return next;
    }
  } catch {
    // an unusable stored schedule: leave the date as stored
    return undefined;
  }
  return 'none';
}

/**
 * The end of a repeating schedule that has no date left from today on (its end passed, or no date is left before
 * it); undefined while a date is ahead, or without an end. Such an item has no next date: its anchor, often the
 * first date and long past, is never shown as "next" (review round 7).
 */
export function endWithNoDateAhead(schedule: Schedule, kind: EditKind, today: IsoDate, contractInterval?: ContractInterval): IsoDate | undefined {
  if (schedule.end === undefined || !isValidIsoDate(schedule.end)) return undefined;
  return dateAhead(schedule, kind, today, contractInterval) === 'none' ? schedule.end : undefined;
}

/**
 * Editing: the end of the STORED schedule when it has no date left from the day the form was opened (the form's
 * date field then holds the stored anchor, which is not a next date). Undefined for a new item or one still running.
 */
export function endedWithNoNext(draft: Draft): IsoDate | undefined {
  const base = draft.base;
  return base ? endWithNoDateAhead(base.stored, draft.kind, base.today, base.storedInterval) : undefined;
}

/** What an edit started from: the stored schedule, the schedule the untouched form describes, and a start kept out of the form. */
export interface ScheduleBase {
  stored: Schedule;
  prefill: Schedule;
  /**
   * The stored start when the form does not show it ('' otherwise): a past start (the form never shows a past date), or
   * the date a changed schedule restarted on (it belongs to the kept earlier rule, not to the person). Saving keeps it.
   */
  hiddenStart: string;
  /** A stored contract paycheck's pay interval, so its dates can be kept as the earlier rule. */
  storedInterval?: ContractInterval;
  /** The day the form was opened: a moved date may not be before it (the past stays as it is). */
  today: IsoDate;
  /** Scheduled dates of this item's records (paid, received, skipped, moved), oldest first: a save must keep every one. */
  marked: IsoDate[];
}

/**
 * Scheduled dates of the item's own records that its stored schedule lands on (a record left over from an older
 * schedule is already off it; a manual paycheck has no generated twin, so it never depends on the rule).
 */
function markedDates(data: FinanceData, kind: EditKind, id: string, stored: Schedule, contractInterval?: ContractInterval): IsoDate[] {
  const dates = data.records
    .filter((record) => record.kind === kind && record.templateId === id && record.manual !== true && isValidIsoDate(record.scheduledDate))
    .map((record) => record.scheduledDate)
    .sort(compare);
  const first = dates[0];
  const last = dates.at(-1);
  if (first === undefined || last === undefined) return [];
  try {
    const live = new Set(landsOn(stored, kind, first, last, contractInterval));
    return dates.filter((date) => live.has(date));
  } catch {
    return [];
  }
}

function scheduleFields(
  stored: Schedule,
  today: IsoDate,
  kind: EditKind,
  contractInterval?: ContractInterval,
): Pick<Draft, 'anchor' | 'dayOfMonth' | 'secondDayOfMonth' | 'everyMonths' | 'start' | 'end'> & { hiddenStart: string } {
  const anchor = nextScheduledDate(stored, kind, today, contractInterval) || today;
  // The month day comes from the STORED anchor (a 31st bill shown on Feb 28 is still due on the 31st); the
  // twice-a-month days default to the domain's own 1st and 15th.
  const firstDay = stored.repeats === 'semimonthly' ? '1' : dayOf(stored.anchor) || dayOf(anchor) || '1';
  const hidden =
    stored.start !== undefined && isValidIsoDate(stored.start) && (compare(stored.start, today) < 0 || stored.previous !== undefined);
  const hiddenStart = hidden ? (stored.start as string) : '';
  return {
    anchor,
    dayOfMonth: String(stored.dayOfMonth ?? firstDay),
    secondDayOfMonth: String(stored.secondDayOfMonth ?? 15),
    // A stored every-few-months schedule without a count is every 1 month in the domain; 3 is only the blank-form default.
    everyMonths: String(stored.everyMonths ?? (stored.repeats === 'every_n_months' ? 1 : 3)),
    start: hiddenStart !== '' ? '' : (stored.start ?? ''),
    end: stored.end ?? '',
    hiddenStart,
  };
}

function sameSchedule(a: Schedule, b: Schedule): boolean {
  const keys = ['repeats', 'anchor', 'dayOfMonth', 'secondDayOfMonth', 'everyMonths', 'start', 'end'] as const;
  return keys.every((key) => a[key] === b[key]);
}

function withBase(
  draft: Draft,
  stored: Schedule,
  hiddenStart: string,
  context: { today: IsoDate; marked: IsoDate[] },
  contractInterval?: ContractInterval,
): Draft {
  return {
    ...draft,
    base: { stored, prefill: buildSchedule(draft), hiddenStart, ...context, ...(contractInterval ? { storedInterval: contractInterval } : {}) },
  };
}

/**
 * The stored rule as the earlier part of a changed schedule: ended on `lastDay`, a contract as its concrete interval.
 * A bill keeps its own start (or none: a bill never has dates before its anchor, see `withBillStarts`). Undefined
 * when it would add no date (nothing of it before `lastDay`).
 */
function earlierRule(stored: Schedule, kind: EditKind, lastDay: IsoDate, storedInterval?: ContractInterval): Schedule | undefined {
  const rule: Schedule = { ...stored };
  if (rule.repeats === 'contract') {
    if (!rule.end || !storedInterval) return stored.previous;
    rule.repeats = storedInterval;
  }
  if (rule.end === undefined || compare(rule.end, lastDay) > 0) rule.end = lastDay;
  const firstPossible = kind === 'bill' ? (rule.start ?? rule.anchor) : rule.start;
  const empty =
    rule.repeats === 'irregular' ||
    (firstPossible !== undefined && compare(firstPossible, rule.end) > 0) ||
    (rule.repeats === 'one_time' && compare(rule.anchor, rule.end) > 0);
  // An earlier rule adding nothing is dropped; the rule before it (already ended earlier) stays.
  return empty ? stored.previous : rule;
}

/** The day a changed schedule restarts on: the new date, or a later start typed in the form. */
function restartDay(built: Schedule, draft: Draft): IsoDate {
  return isValidIsoDate(draft.start) && compare(draft.start, built.anchor) > 0 ? draft.start : built.anchor;
}

/** A one-time item's own date being corrected: the only change that may re-date the past (its one date). */
function correctsOneTime(draft: Draft, base: ScheduleBase): boolean {
  return draft.repeats === 'one_time' && base.stored.repeats === 'one_time';
}

/**
 * A changed schedule: the new rule from the new date on, the stored rule kept for everything before the date that was
 * shown as next, and on through the last marked date before the new one (a bill paid early stays paid). Nothing else of
 * the stored rule comes due in between. `stepProblems` refuses a new date before today, and any save that would leave
 * a marked date off the schedule, so past dates and their paid / received / skipped records stay.
 *
 * The shown date is the next one only when the stored schedule has a date ahead. An ended item (a fixed-term bill, a
 * contract), a past one-time item or an irregular one shows its stored anchor, long past: the cut is then today, so
 * the stored rule keeps every past date, and the new rule starts today at the earliest (left as shown, the past anchor
 * would restart the new rule in the past and re-date or bring back past dates). Only a one-time item's own date may be
 * corrected into the past.
 */
function restarted(built: Schedule, draft: Draft, base: ScheduleBase): Schedule {
  // A one-time date before today is refused unless it corrects a one-time item (`stepProblems`), so no floor there.
  const floor = draft.repeats === 'one_time' ? undefined : base.today;
  const asked = restartDay(built, draft);
  const startsOn = floor !== undefined ? maxDate(asked, floor) : asked;
  const shown = floor !== undefined && isValidIsoDate(base.prefill.anchor) ? maxDate(base.prefill.anchor, floor) : base.prefill.anchor;
  const shownNext = isValidIsoDate(shown) && compare(shown, startsOn) < 0 ? shown : startsOn;
  const markedBefore = base.marked.filter((date) => compare(date, startsOn) < 0).at(-1);
  const lastDay = markedBefore !== undefined ? maxDate(addDays(shownNext, -1), markedBefore) : addDays(shownNext, -1);
  const earlier = isValidIsoDate(base.stored.anchor) ? earlierRule(base.stored, draft.kind, lastDay, base.storedInterval) : undefined;
  if (earlier === undefined && draft.kind === 'bill' && draft.start === '' && startsOn === built.anchor) {
    // Nothing of the stored rule to keep: a bill already starts on its anchor (the new date), and leaving the start
    // off keeps "no start of its own" (a save-for-it reserve still runs before the first due date).
    return built;
  }
  const schedule: Schedule = { ...built, start: startsOn };
  if (earlier !== undefined) schedule.previous = earlier;
  return schedule;
}

/**
 * Whether the stored schedule has a date before the day the form was opened: then a typed start may not drop or
 * re-date those past dates. A changed schedule always has (its earlier rule is the past); a paycheck without a start
 * runs back before its anchor.
 */
function hasPastDates(base: ScheduleBase, kind: EditKind): boolean {
  const { stored, today } = base;
  if (stored.previous !== undefined) return true;
  const from = stored.start ?? (kind === 'bill' ? stored.anchor : undefined);
  if (from === undefined) return true;
  if (!isValidIsoDate(from) || compare(from, today) >= 0) return false;
  try {
    return landsOn(stored, kind, from, addDays(today, -1), base.storedInterval).length > 0;
  } catch {
    return true;
  }
}

/** Whether a save pushes a stored end that is before today later, or drops it. */
function reopensEnded(built: Schedule, base: ScheduleBase): boolean {
  const end = base.prefill.end;
  if (end === undefined || !isValidIsoDate(end) || compare(end, base.today) >= 0) return false;
  return built.end === undefined || compare(built.end, end) > 0;
}

/** A start typed in the form that differs from the one it showed ('' when untouched or empty). */
function typedStart(draft: Draft, base: ScheduleBase): string {
  return draft.repeats !== 'one_time' && draft.start !== '' && draft.start !== (base.prefill.start ?? '') ? draft.start : '';
}

/** The repeat rule itself (not its start or end): changing any of these re-dates every day it covers. */
function sameRule(built: Schedule, prefill: Schedule, draft: Draft, base: ScheduleBase): boolean {
  const keys = ['repeats', 'dayOfMonth', 'secondDayOfMonth', 'everyMonths'] as const;
  return keys.every((key) => built[key] === prefill[key]) && !intervalChanged(draft, base);
}

/** A contract paycheck's pay interval lives outside the schedule; a new one re-dates every pay day like a new rule. */
function intervalChanged(draft: Draft, base: ScheduleBase): boolean {
  return draft.repeats === 'contract' && interval(draft) !== base.storedInterval;
}

/**
 * The schedule that is stored when the draft is saved. The form shows the next date, never a past one, so:
 * - schedule left as it was: the stored schedule, byte for byte (nothing past or future moves);
 * - next date and repeat rule left as shown, only the start or end changed: the stored anchor, the hidden start and
 *   any earlier rule are kept, so the past dates stay;
 * - next date moved, or the rule changed (how often, the month day, the count, a contract's interval): the schedule
 *   restarts on the new date and keeps the stored rule for the past (`Schedule.previous`), so past and paid dates
 *   stay and nothing between the old next date and the new one comes due. A new month day on the stored anchor would
 *   re-date every past day (and lose what was marked paid on them), so it is a restart too.
 */
export function savedSchedule(draft: Draft): Schedule {
  const built = buildSchedule(draft);
  const base = draft.base;
  if (!base) return built;
  if (sameSchedule(built, base.prefill) && !intervalChanged(draft, base)) return base.stored;
  if (!isValidIsoDate(draft.anchor)) return built;
  if (draft.anchor !== base.prefill.anchor || draft.repeats === 'one_time' || !sameRule(built, base.prefill, draft, base)) {
    return restarted(built, draft, base);
  }
  // A new start on an item with past dates would drop them (a bill has none before its start) or, on a changed
  // schedule, re-date them with the new rule: it restarts there instead, keeping the stored rule for the past.
  // `stepProblems` refuses a typed start before today, or before the next date shown on such an item.
  if (typedStart(draft, base) !== '' && hasPastDates(base, draft.kind)) return restarted(built, draft, base);
  // A stored end before today pushed later or dropped (a contract extended, fixed-term made fixed) would bring back the
  // dates between that end and today as unconfirmed: it restarts today instead, the stored rule keeping the past.
  if (reopensEnded(built, base)) return restarted(built, draft, base);
  const kept: Schedule = { ...built, anchor: base.stored.anchor };
  if (draft.start === '' && base.hiddenStart !== '') kept.start = base.hiddenStart;
  if (base.stored.previous !== undefined && kept.start !== undefined) kept.previous = base.stored.previous;
  return kept;
}

/**
 * Problems with the schedule a save would store, beyond each field's own checks: the full schedule (with any earlier
 * rule) must be valid and fit the database, and every marked date of the item must still be on it.
 */
function savedProblems(draft: Draft): string[] {
  if (!isValidIsoDate(draft.anchor)) return [];
  const schedule = savedSchedule(draft);
  const base = draft.base;
  // The stored schedule saved untouched (a rename, a new amount) is not re-judged: the form could not change it.
  if (base && schedule === base.stored) return [];
  const problems = validateSchedule(schedule, interval(draft)).filter((text) => !/contract/i.test(text));
  if (base && schedule !== base.stored) {
    const lost = base.marked.find((date) => {
      try {
        return landsOn(schedule, draft.kind, date, date, interval(draft)).length === 0;
      } catch {
        return true;
      }
    });
    if (lost !== undefined) {
      problems.push(`Your ${formatShort(lost)} ${draft.kind} is already marked, and this change would drop it. Pick a next date after ${formatShort(lost)}, or undo that mark first.`);
    }
  }
  return problems;
}

export function draftFromBill(bill: Bill, data: FinanceData, today: IsoDate): Draft {
  const pays = data.accounts.find((account) => account.id === bill.paysAccountId);
  const { hiddenStart, ...fields } = scheduleFields(bill.schedule, today, 'bill');
  return withBase({
    ...blankDraft('bill', today, data),
    id: bill.id,
    name: bill.name,
    billType: billTypeOf(bill),
    amount: centsToInput(bill.amountCents),
    repeats: bill.schedule.repeats,
    ...fields,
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
  }, bill.schedule, hiddenStart, { today, marked: markedDates(data, 'bill', bill.id, bill.schedule) });
}

export function draftFromPaycheck(paycheck: Paycheck, data: FinanceData, today: IsoDate): Draft {
  const { hiddenStart, ...fields } = scheduleFields(paycheck.schedule, today, 'paycheck', paycheck.contractInterval);
  return withBase({
    ...blankDraft('paycheck', today, data),
    id: paycheck.id,
    name: paycheck.name,
    amount: centsToInput(paycheck.amountCents),
    repeats: paycheck.schedule.repeats,
    ...fields,
    contractInterval: paycheck.contractInterval ?? '',
    accountId: paycheck.depositAccountId ?? '',
    holidayRule: paycheck.holidayRule,
    isPrimary: paycheck.isPrimary === true,
    icon: paycheck.icon ?? '',
    color: paycheck.color ?? '',
  }, paycheck.schedule, hiddenStart, { today, marked: markedDates(data, 'paycheck', paycheck.id, paycheck.schedule, paycheck.contractInterval) }, paycheck.contractInterval);
}

/**
 * Editing: whether the stored item has no next date and only an old date in the form (its date is before the day the
 * form was opened): a one-time or irregular item (its date is when it happened or was set), or a repeating one whose
 * end passed (its anchor is the first date it ever had, review round 9).
 */
function hasOnlyOldDate(base: ScheduleBase, kind: EditKind): boolean {
  if (!isValidIsoDate(base.prefill.anchor) || compare(base.prefill.anchor, base.today) >= 0) return false;
  const { stored } = base;
  if (stored.repeats === 'one_time' || stored.repeats === 'irregular') return true;
  return dateAhead(stored, kind, base.today, base.storedInterval) === 'none';
}

/**
 * Whether making the item repeat as `repeats` would borrow its old date as the rule: a repeating rule other than the
 * one stored, on an item that has only an old date. Its weekday (or month day) is then not the person's choice.
 */
function borrowsOldDate(base: ScheduleBase, kind: EditKind, repeats: Draft['repeats']): boolean {
  if (repeats === 'one_time' || repeats === 'irregular') return false;
  return repeats !== base.stored.repeats && hasOnlyOldDate(base, kind);
}

/** The month day the form started with, as the text the field holds ('' when there was none). */
function storedDay(base: ScheduleBase): string {
  const day = base.prefill.dayOfMonth;
  return day === undefined ? '' : String(day);
}

/**
 * An old date is not a repeat rule: a one-time item's date is when it happened, an irregular one's is whenever it was
 * set, and an ended item's is the first date it ever had (its weekday is not the new rule's). When such an item (no
 * next date, old date) is made to repeat in another way, its old date must not pick the new rule's weekday (or month
 * day): the date field starts at the day the form was opened, the earliest the new rule may start, and the person can
 * move it. Choosing the stored rule again with the date still as the form put it there puts the stored date back, so
 * nothing is lost by looking; a date the person typed is never turned back (review rounds 8 and 9).
 */
function anchorForRepeats(draft: Draft, repeats: Draft['repeats']): Draft {
  const base = draft.base;
  if (!base || !isValidIsoDate(draft.anchor)) return draft;
  if (draft.anchor === base.prefill.anchor && borrowsOldDate(base, draft.kind, repeats)) {
    // The month day is the old date's too (round 10): every new rule, twice a month included, takes today's day unless the
    // person changed it, and never the second day of a twice-a-month rule (they would collide: then the first day stays
    // as it was). A typed day that equals the stored one or the old date's day cannot be told from an untouched one.
    const todayDay = dayOf(base.today);
    const unchanged = draft.dayOfMonth === '' || draft.dayOfMonth === storedDay(base) || isClampOf(draft.anchor, draft.dayOfMonth);
    const collides = repeats === 'semimonthly' && todayDay === draft.secondDayOfMonth;
    const dayOfMonth = unchanged && todayDay && !collides ? todayDay : draft.dayOfMonth;
    return { ...withAnchor({ ...draft, repeats }, base.today), dayOfMonth, lentAnchor: base.today };
  }
  if (repeats === base.stored.repeats && draft.repeats !== repeats && draft.lentAnchor !== '' && draft.anchor === draft.lentAnchor) {
    // Going back puts the stored month day back too, when it is still the one lent out (today's).
    const restored = withAnchor({ ...draft, repeats }, base.prefill.anchor);
    const dayOfMonth = draft.dayOfMonth === dayOf(base.today) ? storedDay(base) || restored.dayOfMonth : restored.dayOfMonth;
    return { ...restored, dayOfMonth, lentAnchor: '' };
  }
  return draft;
}

/** The repeat rule changes what else is asked, and a one-time bill is its own type. */
export function withRepeats(draft: Draft, repeats: Draft['repeats']): Draft {
  const moved = anchorForRepeats(draft, repeats);
  if (draft.kind === 'paycheck') return { ...moved, repeats };
  const billType: BillType = repeats === 'one_time' ? 'one_time' : draft.billType === 'one_time' ? 'fixed' : draft.billType;
  return { ...moved, repeats, billType };
}

export function withBillType(draft: Draft, billType: BillType): Draft {
  const repeats: Draft['repeats'] = billType === 'one_time' ? 'one_time' : draft.repeats === 'one_time' ? 'monthly' : draft.repeats;
  return { ...anchorForRepeats(draft, repeats), billType, repeats };
}

/** True when `date` is where month day `day` lands in its month (the 31st lands on Feb 28). */
function isClampOf(date: string, day: string): boolean {
  const wanted = wholeNumber(day);
  if (wanted === null || !isValidIsoDate(date)) return false;
  const { year, month, day: actual } = parseIso(date);
  return actual === Math.min(wanted, daysInMonth(year, month));
}

/**
 * A new due date carries the day of the month along, unless the person had set a different day. The twice-a-month
 * days are their own two fields and never follow the date (they would collide with the second day).
 */
export function withAnchor(draft: Draft, anchor: string): Draft {
  if (draft.repeats === 'semimonthly') return { ...draft, anchor, lentAnchor: '' };
  const follows = draft.dayOfMonth === '' || isClampOf(draft.anchor, draft.dayOfMonth);
  return { ...draft, anchor, lentAnchor: '', dayOfMonth: follows && dayOf(anchor) ? dayOf(anchor) : draft.dayOfMonth };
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
    case 'repeats': {
      // Irregular has no date step, so a date moved before today (then the rule changed to irregular) is judged here:
      // like every other moved date it is today or later, and the past stays as it was (review round 8).
      const base = draft.base;
      if (draft.repeats !== 'irregular') break;
      // It has no date step either, so the whole schedule a save stores is checked here (round 9: an empty date, cleared
      // on the way to irregular, used to skip every check and save as it was).
      if (!isValidIsoDate(draft.anchor)) {
        problems.push('Choose another repeat to set a date for it (Irregular has no date step).');
      } else if (base !== null && draft.anchor !== base.prefill.anchor && compare(draft.anchor, base.today) < 0) {
        problems.push('Pick today or a later day for the next date, or choose another repeat. Past dates stay as they were.');
      }
      if (problems.length === 0) problems.push(...savedProblems(draft));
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
        (text) => !problems.includes(text) && !/contract/i.test(text) && !/changed too many times/.test(text),
      );
      problems.push(...extra);
      // Editing: a moved next date is today or later; the past keeps its dates and records (only a one-time item's own
      // date may be corrected). A repeating item made one-time moves its date even when the day is left as shown.
      const base = draft.base;
      const moved = base !== null && (draft.anchor !== base.prefill.anchor || (draft.repeats === 'one_time' && base.stored.repeats !== 'one_time'));
      if (base && moved && !correctsOneTime(draft, base) && compare(draft.anchor, base.today) < 0) {
        problems.push('Pick today or a later day for the next date. Past dates stay as they were.');
      } else if (base && !moved && compare(draft.anchor, base.today) < 0 && borrowsOldDate(base, draft.kind, draft.repeats)) {
        // Round 9: the old date typed back in is the same as the stored one, so it is not "moved", yet a new repeat rule
        // would take its weekday or month day from it.
        problems.push('Pick today or a later day for the next date. The old date is not a weekday or day to repeat on.');
      }
      if (problems.length === 0 && draft.repeats === 'one_time') problems.push(...savedProblems(draft));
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
      // A new bill's due date, or a moved next date (the restart day), after the end leaves no date at all. (A new
      // paycheck counts back from its payday too, so only its moved date is checked.)
      const movedOn = draft.base !== null && draft.anchor !== draft.base.prefill.anchor;
      if (
        usesEndDate(draft) && isValidIsoDate(draft.end) && isValidIsoDate(draft.anchor) && compare(draft.anchor, draft.end) > 0 &&
        (movedOn || (draft.base === null && draft.kind === 'bill'))
      ) {
        const what = movedOn ? 'next date' : 'due date';
        problems.push(`The end date is before the ${what}. Pick a later end date, or an earlier ${what}.`);
      }
      // Editing: a typed start never moves the past. Before today it would bring back or re-date past dates; on an
      // item that already has dates, one before the next date would drop them (or bring back dates a move skipped).
      const editing = draft.base;
      const start = editing && isValidIsoDate(draft.start) ? typedStart(draft, editing) : '';
      if (editing && start !== '') {
        if (compare(start, editing.today) < 0) {
          problems.push('Pick today or a later day for the start. Past dates stay as they were.');
        } else if (isValidIsoDate(draft.anchor) && compare(start, draft.anchor) < 0 && hasPastDates(editing, draft.kind)) {
          problems.push(`This ${draft.kind} has already started. Leave the start empty, or pick ${formatShort(draft.anchor)} or a later day to start again then.`);
        }
      }
      // Same for a typed end: one before today would drop the past dates after it (an unpaid one stops counting).
      if (editing && usesEndDate(draft) && isValidIsoDate(draft.end) && draft.end !== (editing.prefill.end ?? '') && compare(draft.end, editing.today) < 0) {
        problems.push('Pick today or a later day for the end. Past dates stay as they were.');
      }
      // The whole schedule a save stores (the new rule with any earlier one) is checked once the fields are fine.
      if (problems.length === 0 && stepProblems(draft, 'due').length === 0) problems.push(...savedProblems(draft));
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
  const schedule = savedSchedule(draft);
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
