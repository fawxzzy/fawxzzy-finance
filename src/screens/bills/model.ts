// Pure parts of the Bills list: what a row says, which rows match a search/filter, and their order.
// Nothing here stores or sums money; it only reads FinanceData and the clock the caller passes in.
import {
  compare,
  addDays,
  formatShort,
  formatWithWeekday,
  isValidIsoDate,
  billScheduledDates,
  paycheckOccurrences,
  parseIso,
  weekday,
  type Bill,
  type BillType,
  type Cents,
  type ContractInterval,
  type FinanceData,
  type IsoDate,
  type Paycheck,
  type Schedule,
} from '../../domain';

export const BILL_TYPES: readonly BillType[] = ['fixed', 'fixed_term', 'variable', 'payoff', 'one_time'];

export const BILL_TYPE_LABEL: Record<BillType, string> = {
  fixed: 'Fixed',
  fixed_term: 'Fixed term',
  variable: 'Variable',
  payoff: 'Payoff',
  one_time: 'One-time',
};

export const BILL_TYPE_HELP: Record<BillType, string> = {
  fixed: 'The same amount on the same schedule forever, like a streaming plan.',
  fixed_term: 'The same amount until an end date, like an insurance policy or a 12-month plan.',
  variable: 'The amount changes each time; you enter the real amount when you mark it paid, like a power bill.',
  payoff: 'A balance you pay down. The app shows what is left and when it ends, like a car loan.',
  one_time: 'A single date, like a registration fee.',
};

/** The stored type, or (older records) the best match from the other fields. */
export function billTypeOf(bill: Bill): BillType {
  if (bill.billType) return bill.billType;
  if (bill.schedule.repeats === 'one_time') return 'one_time';
  if (bill.paysAccountId !== undefined) return 'payoff';
  if (bill.schedule.end !== undefined) return 'fixed_term';
  return 'fixed';
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

export function ordinal(n: number): string {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

const INTERVAL_TEXT: Record<ContractInterval, string> = { weekly: 'every week', biweekly: 'every 2 weeks', monthly: 'every month' };

function longDate(date: IsoDate): string {
  return `${formatShort(date)}, ${parseIso(date).year}`;
}

/** "Monthly on the 17th", "Every 2 weeks on Fridays": the repeat rule in words, for the list and the review screen. */
export function describeSchedule(schedule: Schedule, contractInterval?: ContractInterval): string {
  const anchorDay = parseIso(schedule.anchor).day;
  switch (schedule.repeats) {
    case 'daily':
      return 'Every day';
    case 'weekly':
      return `Every week on ${WEEKDAYS[weekday(schedule.anchor)]}`;
    case 'biweekly':
      return `Every 2 weeks on ${WEEKDAYS[weekday(schedule.anchor)]}`;
    case 'semimonthly':
      return `Twice a month, the ${ordinal(schedule.dayOfMonth ?? 1)} and the ${ordinal(schedule.secondDayOfMonth ?? 15)}`;
    case 'monthly':
      return `Monthly on the ${ordinal(schedule.dayOfMonth ?? anchorDay)}`;
    case 'every_n_months':
      return `Every ${schedule.everyMonths ?? 1} months on the ${ordinal(schedule.dayOfMonth ?? anchorDay)}`;
    case 'yearly':
      return `Every year on ${formatShort(schedule.anchor)}`;
    case 'one_time':
      return `Once, on ${longDate(schedule.anchor)}`;
    case 'irregular':
      return 'Irregular: you add each one when it lands';
    case 'contract':
      return `Contract, paid ${contractInterval ? INTERVAL_TEXT[contractInterval] : 'on a set interval'}`;
    default:
      return schedule.repeats;
  }
}

export type ItemKind = 'bill' | 'paycheck';
export type ItemType = BillType | 'paycheck';
export type ItemState = 'active' | 'paused' | 'ended';

export interface ListItem {
  /** `bill:<id>` or `paycheck:<id>`. */
  key: string;
  kind: ItemKind;
  id: string;
  name: string;
  amountCents: Cents;
  type: ItemType;
  category: string;
  /** Paid-from (bills) or deposit (paychecks) account id; '' when none. */
  accountId: string;
  accountName: string;
  state: ItemState;
  pausedReason: string;
  /** The next due or pay date from today on; undefined when there is none. */
  nextDate: IsoDate | undefined;
  /** Last date of a schedule that has ended. */
  endedOn: IsoDate | undefined;
  /** A repeating item's end date while it still lies ahead but no date is left before it (review round 8); else undefined. */
  endsOn: IsoDate | undefined;
  repeatText: string;
  /** Estimated date or estimated amount ("variable"). */
  estimate: boolean;
  /** The bill's own icon and colour (the badge on the row); undefined for paychecks. */
  look: Pick<Bill, 'id' | 'icon' | 'color'> | undefined;
  /** The bill's notes; '' when none (and for paychecks). */
  notes: string;
}

export const UNCATEGORIZED = 'Uncategorized';

/** A one-time item whose date has passed, or a schedule whose end date has passed, is ended. */
function endedOn(schedule: Schedule, today: IsoDate): IsoDate | undefined {
  if (schedule.repeats === 'one_time') return compare(schedule.anchor, today) < 0 ? schedule.anchor : undefined;
  if (schedule.end !== undefined && compare(schedule.end, today) < 0) return schedule.end;
  return undefined;
}

/**
 * The end date of a repeating, running item that has no date left before it (a fixed-term bill whose last date was
 * paid, a contract between pay days): the row says so instead of "No date set". Undefined while a date is ahead, for a
 * one-time or irregular item (they have no end), and for an item without a usable end.
 */
function endsOnNoDateLeft(schedule: Schedule, today: IsoDate, nextDate: IsoDate | undefined): IsoDate | undefined {
  if (nextDate !== undefined || schedule.repeats === 'one_time' || schedule.repeats === 'irregular') return undefined;
  const end = schedule.end;
  return end !== undefined && isValidIsoDate(end) && compare(end, today) >= 0 ? end : undefined;
}

/** Window long enough to see the next date of every repeat rule (an every-N-months bill can wait N months). */
function windowEnd(schedule: Schedule, today: IsoDate): IsoDate {
  const months = schedule.repeats === 'every_n_months' ? Math.max(1, schedule.everyMonths ?? 1) : 12;
  return addDays(today, Math.min(366 * 50, Math.max(400, months * 32 + 32)));
}

function billNextDate(bill: Bill, today: IsoDate): IsoDate | undefined {
  if (bill.paused) return undefined;
  return billScheduledDates(bill.schedule, today, windowEnd(bill.schedule, today))[0];
}

function paycheckNextDate(data: FinanceData, paycheck: Paycheck, today: IsoDate): IsoDate | undefined {
  const found = paycheckOccurrences(data, today, windowEnd(paycheck.schedule, today), today, paycheck.id).find(
    (occurrence) => occurrence.status !== 'Skipped',
  );
  return found?.date;
}

export function buildItems(data: FinanceData, today: IsoDate): ListItem[] {
  const accountName = (id: string | undefined): string => data.accounts.find((account) => account.id === id)?.nickname ?? '';
  const bills = data.bills.map((bill): ListItem => {
    const ended = endedOn(bill.schedule, today);
    const nextDate = ended ? undefined : billNextDate(bill, today);
    return {
      key: `bill:${bill.id}`,
      kind: 'bill',
      id: bill.id,
      name: bill.name,
      amountCents: bill.amountCents,
      type: billTypeOf(bill),
      category: bill.category?.trim() || UNCATEGORIZED,
      accountId: bill.accountId ?? '',
      accountName: accountName(bill.accountId),
      state: bill.paused ? 'paused' : ended ? 'ended' : 'active',
      pausedReason: bill.pausedReason ?? '',
      nextDate,
      endedOn: ended,
      endsOn: bill.paused || ended ? undefined : endsOnNoDateLeft(bill.schedule, today, nextDate),
      repeatText: describeSchedule(bill.schedule),
      estimate: bill.dateIsEstimate === true || bill.billType === 'variable',
      look: { id: bill.id, ...(bill.icon !== undefined ? { icon: bill.icon } : {}), ...(bill.color !== undefined ? { color: bill.color } : {}) },
      notes: bill.notes?.trim() ?? '',
    };
  });
  const paychecks = data.paychecks.map((paycheck): ListItem => {
    const ended = endedOn(paycheck.schedule, today);
    const nextDate = ended ? undefined : paycheckNextDate(data, paycheck, today);
    return {
      key: `paycheck:${paycheck.id}`,
      kind: 'paycheck',
      id: paycheck.id,
      name: paycheck.name,
      amountCents: paycheck.amountCents,
      type: 'paycheck',
      category: '',
      accountId: paycheck.depositAccountId ?? '',
      accountName: accountName(paycheck.depositAccountId),
      state: ended ? 'ended' : 'active',
      pausedReason: '',
      nextDate,
      endedOn: ended,
      endsOn: ended ? undefined : endsOnNoDateLeft(paycheck.schedule, today, nextDate),
      repeatText: describeSchedule(paycheck.schedule, paycheck.contractInterval),
      estimate: false,
      look: undefined,
      notes: '',
    };
  });
  return [...paychecks, ...bills];
}

/** The row's "next" line on the Bills list: one plain sentence for every state an item can be in. */
export function nextText(item: ListItem): string {
  if (item.state === 'paused') return item.pausedReason ? `Paused: ${item.pausedReason}` : 'Paused';
  if (item.state === 'ended') return item.endedOn ? `Ended ${formatShort(item.endedOn)}` : 'Ended';
  if (item.nextDate) return `${item.kind === 'paycheck' ? 'Next payday' : 'Next due'} ${item.estimate ? '~' : ''}${formatWithWeekday(item.nextDate)}`;
  // Same words as the edit Review's Next date row: a date it ends on is not "no date set".
  if (item.endsOn) return `None left: it ends ${formatShort(item.endsOn)}`;
  return item.kind === 'paycheck' ? 'No payday set' : 'No date set';
}

export type SortKey = 'due' | 'amount-desc' | 'amount-asc' | 'name';

export interface ListQuery {
  search: string;
  type: 'all' | ItemType;
  category: 'all' | string;
  /** 'all', 'none' (nothing chosen) or an account id. */
  account: 'all' | 'none' | string;
  state: 'all' | ItemState;
  sort: SortKey;
}

export const DEFAULT_QUERY: ListQuery = { search: '', type: 'all', category: 'all', account: 'all', state: 'all', sort: 'due' };

export const SORT_LABEL: Record<SortKey, string> = {
  due: 'Due date, soonest first',
  'amount-desc': 'Amount, largest first',
  'amount-asc': 'Amount, smallest first',
  name: 'Name, A to Z',
};

/** How many of the four filters (not search, not sort) differ from "show everything". */
export function activeFilterCount(query: ListQuery): number {
  return [query.type, query.category, query.account, query.state].filter((value) => value !== 'all').length;
}

function matchesSearch(item: ListItem, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (needle === '') return true;
  const typeText = item.type === 'paycheck' ? 'paycheck' : BILL_TYPE_LABEL[item.type];
  const hay = [item.name, item.category, item.accountName, typeText, item.pausedReason, item.notes].join(' ').toLowerCase();
  return needle.split(/\s+/).every((word) => hay.includes(word));
}

/** Next date soonest first; items with no next date (paused, ended, irregular) go last, by name. */
function byDue(a: ListItem, b: ListItem): number {
  if (a.nextDate && b.nextDate) return compare(a.nextDate, b.nextDate) || a.name.localeCompare(b.name);
  if (a.nextDate) return -1;
  if (b.nextDate) return 1;
  return a.name.localeCompare(b.name);
}

export function applyQuery(items: readonly ListItem[], query: ListQuery): ListItem[] {
  const shown = items.filter(
    (item) =>
      matchesSearch(item, query.search) &&
      (query.type === 'all' || item.type === query.type) &&
      (query.category === 'all' || item.category === query.category) &&
      (query.account === 'all' || (query.account === 'none' ? item.accountId === '' : item.accountId === query.account)) &&
      (query.state === 'all' || item.state === query.state),
  );
  const order: Record<SortKey, (a: ListItem, b: ListItem) => number> = {
    due: byDue,
    'amount-desc': (a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name),
    'amount-asc': (a, b) => a.amountCents - b.amountCents || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return [...shown].sort(order[query.sort]);
}

/** Categories in use, sorted, for the filter list. Paychecks have none. */
export function usedCategories(items: readonly ListItem[]): string[] {
  return [...new Set(items.filter((item) => item.kind === 'bill').map((item) => item.category))].sort((a, b) => a.localeCompare(b));
}
