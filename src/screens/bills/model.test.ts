import { describe, expect, it } from 'vitest';
import { makeSampleData, type Bill, type FinanceData, type Paycheck } from '../../domain';
import { DEFAULT_QUERY, activeFilterCount, applyQuery, billTypeOf, buildItems, describeSchedule, nextText, ordinal, usedCategories } from './model';

const TODAY = '2027-01-18';
const data = (): FinanceData => makeSampleData(TODAY, 'busy');
const bill = (overrides: Partial<Bill>): Bill => ({
  id: 'b',
  name: 'Sample X',
  amountCents: 1000,
  schedule: { repeats: 'monthly', anchor: '2027-02-05', dayOfMonth: 5 },
  ...overrides,
});

describe('billTypeOf', () => {
  it('uses the stored type, else derives it from the other fields', () => {
    expect(billTypeOf(bill({ billType: 'variable' }))).toBe('variable');
    expect(billTypeOf(bill({ schedule: { repeats: 'one_time', anchor: '2027-02-05' } }))).toBe('one_time');
    expect(billTypeOf(bill({ paysAccountId: 'a' }))).toBe('payoff');
    expect(billTypeOf(bill({ schedule: { repeats: 'monthly', anchor: '2027-02-05', dayOfMonth: 5, end: '2027-12-05' } }))).toBe('fixed_term');
    expect(billTypeOf(bill({}))).toBe('fixed');
  });
});

describe('describeSchedule and ordinal', () => {
  it('says the repeat rule in plain words', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(22)).toBe('22nd');
    expect(describeSchedule({ repeats: 'monthly', anchor: '2027-02-17', dayOfMonth: 17 })).toBe('Monthly on the 17th');
    expect(describeSchedule({ repeats: 'biweekly', anchor: '2027-01-22' })).toBe('Every 2 weeks on Fridays');
    expect(describeSchedule({ repeats: 'weekly', anchor: '2027-01-22' })).toBe('Every week on Fridays');
    expect(describeSchedule({ repeats: 'daily', anchor: '2027-01-22' })).toBe('Every day');
  });
});

describe('buildItems', () => {
  it('lists every bill and every paycheck', () => {
    const d = data();
    const items = buildItems(d, TODAY);
    expect(items.length).toBe(d.bills.length + d.paychecks.length);
    expect(items.filter((item) => item.kind === 'paycheck').length).toBe(d.paychecks.length);
  });
  it('marks paused and ended items and gives paused ones no next date', () => {
    const d = data();
    const [first, second] = d.bills;
    if (!first || !second) throw new Error('sample has bills');
    d.bills = [
      { ...first, paused: true, pausedReason: 'cancelled' },
      { ...second, schedule: { repeats: 'one_time', anchor: '2027-01-02' } },
    ];
    const items = buildItems(d, TODAY).filter((item) => item.kind === 'bill');
    expect(items[0]).toMatchObject({ state: 'paused', pausedReason: 'cancelled', nextDate: undefined });
    expect(items[1]).toMatchObject({ state: 'ended', endedOn: '2027-01-02', nextDate: undefined });
  });
});

describe('applyQuery', () => {
  const items = buildItems(data(), TODAY);
  it('returns everything by default', () => {
    expect(applyQuery(items, DEFAULT_QUERY).length).toBe(items.length);
  });
  it('searches name, category and account words together', () => {
    const hits = applyQuery(items, { ...DEFAULT_QUERY, search: 'sample electric' });
    expect(hits.map((item) => item.name)).toEqual(['Sample Electric']);
    expect(applyQuery(items, { ...DEFAULT_QUERY, search: 'zzzz-no-match' })).toEqual([]);
  });
  it('filters by type, category, paid from and state', () => {
    expect(applyQuery(items, { ...DEFAULT_QUERY, type: 'paycheck' }).every((item) => item.kind === 'paycheck')).toBe(true);
    const utilities = applyQuery(items, { ...DEFAULT_QUERY, category: 'Utilities' });
    expect(utilities.length).toBeGreaterThan(0);
    expect(utilities.every((item) => item.category === 'Utilities')).toBe(true);
    const checking = applyQuery(items, { ...DEFAULT_QUERY, account: 'sample-checking' });
    expect(checking.every((item) => item.accountId === 'sample-checking')).toBe(true);
    const none = applyQuery(items, { ...DEFAULT_QUERY, account: 'none' });
    expect(none.every((item) => item.accountId === '')).toBe(true);
    expect(applyQuery(items, { ...DEFAULT_QUERY, state: 'paused' }).every((item) => item.state === 'paused')).toBe(true);
    expect(applyQuery(items, { ...DEFAULT_QUERY, state: 'active' }).every((item) => item.state === 'active')).toBe(true);
  });
  it('sorts by due date, amount and name', () => {
    const due = applyQuery(items, DEFAULT_QUERY);
    const dated = due.filter((item) => item.nextDate);
    expect(dated.map((item) => item.nextDate)).toEqual([...dated.map((item) => item.nextDate)].sort());
    expect(due.slice(dated.length).every((item) => item.nextDate === undefined)).toBe(true);
    const desc = applyQuery(items, { ...DEFAULT_QUERY, sort: 'amount-desc' }).map((item) => item.amountCents);
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    const asc = applyQuery(items, { ...DEFAULT_QUERY, sort: 'amount-asc' }).map((item) => item.amountCents);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    const names = applyQuery(items, { ...DEFAULT_QUERY, sort: 'name' }).map((item) => item.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
  it('counts active filters and lists used categories', () => {
    expect(activeFilterCount(DEFAULT_QUERY)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_QUERY, type: 'payoff', state: 'ended', search: 'x' })).toBe(2);
    expect(usedCategories(items)).toContain('Utilities');
  });
});

describe('look and notes on the list', () => {
  it('carry the icon, colour and notes of a bill; a paycheck has none', () => {
    const d = data();
    const [first] = d.bills;
    if (!first) throw new Error('sample has bills');
    d.bills = [{ ...first, icon: 'wifi', color: 'purple', notes: 'Sample autopay note' }];
    const items = buildItems(d, TODAY);
    const billItem = items.find((item) => item.kind === 'bill');
    expect(billItem?.look).toEqual({ id: first.id, icon: 'wifi', color: 'purple' });
    expect(billItem?.notes).toBe('Sample autopay note');
    const paycheckItem = items.find((item) => item.kind === 'paycheck');
    expect(paycheckItem?.look).toBeUndefined();
    expect(paycheckItem?.notes).toBe('');
  });
  it('search finds a bill by a word in its notes', () => {
    const d = data();
    const [first] = d.bills;
    if (!first) throw new Error('sample has bills');
    d.bills = [{ ...first, notes: 'ask about the quokka plan' }];
    const items = buildItems(d, TODAY);
    expect(applyQuery(items, { ...DEFAULT_QUERY, search: 'quokka' }).map((item) => item.id)).toEqual([first.id]);
    expect(applyQuery(items, { ...DEFAULT_QUERY, search: 'zebra' })).toEqual([]);
  });
});

// Review round 8: the list said "No date set" for a bill whose end is still ahead but has no date left before it.
describe('the row\'s next line', () => {
  const textFor = (b: Bill, today = TODAY): string => {
    const d = { ...data(), bills: [b], paychecks: [], records: [] };
    return nextText(buildItems(d, today)[0] as ReturnType<typeof buildItems>[number]);
  };
  const lastOne = bill({ id: 'b-last', billType: 'fixed_term', schedule: { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2027-01-20' } });

  it('an end ahead with no date left before it says so, in the Review wording', () => {
    expect(textFor(lastOne)).toBe('None left: it ends Jan 20');
    // The day of the end itself is still ahead.
    expect(textFor({ ...lastOne, schedule: { ...lastOne.schedule, end: TODAY } })).toBe('None left: it ends Jan 18');
  });

  it('a date ahead, an ended bill, a paused bill and a bill with no date keep their own words', () => {
    expect(textFor({ ...lastOne, schedule: { ...lastOne.schedule, end: '2027-06-30' } })).toMatch(/^Next due /);
    expect(textFor({ ...lastOne, schedule: { ...lastOne.schedule, end: '2026-12-31' } })).toBe('Ended Dec 31');
    expect(textFor({ ...lastOne, paused: true })).toBe('Paused');
    expect(textFor(bill({ schedule: { repeats: 'irregular', anchor: '2027-02-05' } as unknown as Bill['schedule'] }))).toBe('No date set');
    expect(textFor(bill({ schedule: { repeats: 'irregular', anchor: '2027-02-05', end: '2027-06-30' } as unknown as Bill['schedule'] }))).toBe('No date set');
  });

  it('a paycheck between two pay days of a contract reads the same way; a paycheck with no payday still says so', () => {
    const base = data();
    const pay = (schedule: Paycheck['schedule']): string => {
      const paycheck = { ...(base.paychecks[0] as Paycheck), id: 'p-r8', schedule, holidayRule: 'before' as const };
      delete paycheck.contractInterval;
      return nextText(buildItems({ ...base, bills: [], paychecks: [paycheck], records: [] }, TODAY)[0] as ReturnType<typeof buildItems>[number]);
    };
    expect(pay({ repeats: 'irregular', anchor: '2027-02-05' })).toBe('No payday set');
    expect(pay({ repeats: 'monthly', anchor: '2026-10-19', dayOfMonth: 19, start: '2026-10-19', end: TODAY })).toBe('None left: it ends Jan 18');
  });
});
