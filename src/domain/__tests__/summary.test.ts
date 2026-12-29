import { describe, expect, it } from 'vitest';
import { monthlyBlock, monthlyEquivalentCents, NO_ACCOUNT, summarize, UNCATEGORIZED } from '../summary';
import type { Bill, Paycheck } from '../types';
import { biweeklyPaycheck, emptyData, goldenData, GOLDEN_TODAY, monthlyBill, oneTimeBill, record, visa } from './fixtures';

describe('summarize: cycle', () => {
  it('matches the golden cycle', () => {
    const summary = summarize(goldenData(), 'cycle', '2027-01-20', GOLDEN_TODAY);
    expect(summary).toMatchObject({
      period: 'cycle',
      start: '2027-01-15',
      end: '2027-01-29',
      moneyInCents: 200000,
      receivedSoFarCents: 0,
      paycheckCount: 1,
      billsOutCents: 132500,
      paidSoFarCents: 0,
      stillDueCents: 132500,
      leftOverCents: 47500,
    });
  });

  it('splits paid from still due, includes overdue, and keeps paychecks received separate', () => {
    const data = goldenData({
      bills: [...goldenData().bills, oneTimeBill('old', '2026-12-20', 7500)],
      records: [
        record('paycheck', 'main', '2027-01-15', { status: 'received', actualAmountCents: 198000 }),
        record('bill', 'rent', '2027-01-17', { status: 'paid', actualAmountCents: 91000 }),
      ],
    });
    const summary = summarize(data, 'cycle', '2027-01-20', '2027-01-26');
    expect(summary.receivedSoFarCents).toBe(198000);
    expect(summary.paidSoFarCents).toBe(91000);
    expect(summary.stillDueCents).toBe(42500 + 7500);
    expect(summary.billsOutCents).toBe(141000);
    expect(summary.leftOverCents).toBe(198000 - 141000 - 20000);
    expect(summary.byCategory[UNCATEGORIZED]).toBe(7500);
  });

  it('splits by category and by paid-from account, leaving out zero-counted rows', () => {
    const data = goldenData({
      bills: [...goldenData().bills, monthlyBill('visa-pay', '2027-01-26', 30000, { paysAccountId: 'visa' }), oneTimeBill('misc', '2027-01-21', 400)],
      accounts: [...goldenData().accounts, visa],
    });
    const summary = summarize(data, 'cycle', '2027-01-20', GOLDEN_TODAY);
    expect(summary.byCategory).toEqual({ Housing: 90000, Car: 35000, Utilities: 6000, Subscriptions: 1500, [UNCATEGORIZED]: 400 });
    expect(summary.byAccount).toEqual({ checking: 131000, visa: 1500, [NO_ACCOUNT]: 400 });
    expect(Object.values(summary.byCategory).reduce((a, b) => a + b, 0)).toBe(summary.billsOutCents);
  });

  it('a skipped paycheck is not counted as a paycheck', () => {
    const data = goldenData({ records: [record('paycheck', 'main', '2027-01-15', { status: 'skipped' })] });
    expect(summarize(data, 'cycle', '2027-01-20', GOLDEN_TODAY)).toMatchObject({ paycheckCount: 0, moneyInCents: 0 });
  });
});

describe('summarize: month and year', () => {
  it('month = every cycle that starts in the month', () => {
    const summary = summarize(goldenData(), 'month', '2027-01-10', GOLDEN_TODAY);
    expect(summary).toMatchObject({
      period: 'month',
      start: '2027-01-01',
      end: '2027-02-01',
      paycheckCount: 2,
      moneyInCents: 400000,
      billsOutCents: 132500,
      leftOverCents: 47500 + 180000,
    });
    expect(summary.byCategory).toEqual({ Housing: 90000, Car: 35000, Utilities: 6000, Subscriptions: 1500 });
  });

  it('a payday shifted into the previous month belongs to that month (Dec 4, 18 and the Jan 1 payday paid Dec 31)', () => {
    expect(summarize(goldenData(), 'month', '2026-12-15', GOLDEN_TODAY)).toMatchObject({ paycheckCount: 3 });
  });

  it('a 3-paycheck month shows the extra check', () => {
    const data = emptyData({ paychecks: [biweeklyPaycheck('main', '2027-04-02', 200000, { isPrimary: true })] });
    expect(summarize(data, 'month', '2027-04-10', '2027-03-01')).toMatchObject({ paycheckCount: 3, moneyInCents: 600000 });
    expect(summarize(data, 'month', '2027-03-10', '2027-03-01').paycheckCount).toBe(2);
    expect(summarize(data, 'month', '2027-05-10', '2027-03-01').paycheckCount).toBe(2);
  });

  it('year = sum of its months', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('main', '2027-04-02', 200000, { isPrimary: true })],
      bills: [monthlyBill('rent', '2027-01-17', 90000)],
    });
    const year = summarize(data, 'year', '2027-06-15', '2027-01-01');
    expect(year).toMatchObject({ start: '2027-01-01', end: '2028-01-01', paycheckCount: 26, moneyInCents: 26 * 200000 });
    let left = 0;
    let out = 0;
    for (let month = 1; month <= 12; month += 1) {
      const m = summarize(data, 'month', `2027-${String(month).padStart(2, '0')}-01`, '2027-01-01');
      left += m.leftOverCents;
      out += m.billsOutCents;
    }
    expect(year.leftOverCents).toBe(left);
    expect(year.billsOutCents).toBe(out);
  });

  it('month with the calendar fallback sums the month cycle', () => {
    const data = emptyData({ bills: [monthlyBill('rent', '2027-01-17', 90000)] });
    expect(summarize(data, 'month', '2027-02-05', '2027-01-01')).toMatchObject({
      moneyInCents: 0,
      billsOutCents: 90000,
      leftOverCents: -90000,
    });
  });
});

describe('summarize: day and week', () => {
  it('day = occurrences dated that day', () => {
    expect(summarize(goldenData(), 'day', '2027-01-17', GOLDEN_TODAY)).toMatchObject({
      period: 'day',
      start: '2027-01-17',
      end: '2027-01-18',
      moneyInCents: 0,
      billsOutCents: 90000,
      stillDueCents: 90000,
      leftOverCents: -90000,
    });
  });

  it('week runs Monday to Sunday', () => {
    const week = summarize(goldenData(), 'week', '2027-01-20', GOLDEN_TODAY);
    expect(week).toMatchObject({ start: '2027-01-18', end: '2027-01-25', billsOutCents: 41000, moneyInCents: 0 });
    const before = summarize(goldenData(), 'week', '2027-01-13', GOLDEN_TODAY);
    expect(before).toMatchObject({ start: '2027-01-11', end: '2027-01-18', moneyInCents: 200000, billsOutCents: 90000, leftOverCents: 110000 });
  });

  it('ignore set-asides and count save-for-it bills in full', () => {
    const yearly: Bill = { id: 'ins', name: 'Test insurance', amountCents: 36500, schedule: { repeats: 'yearly', anchor: '2027-01-22' }, saveForIt: true };
    const data = goldenData({ bills: [yearly] });
    const day = summarize(data, 'day', '2027-01-22', GOLDEN_TODAY);
    expect(day.billsOutCents).toBe(36500);
    expect(summarize(data, 'day', '2027-01-15', GOLDEN_TODAY).leftOverCents).toBe(200000);
  });

  it('paid bills count as paid so far', () => {
    const data = goldenData({ records: [record('bill', 'rent', '2027-01-17', { status: 'paid', actualAmountCents: 91000 })] });
    expect(summarize(data, 'day', '2027-01-17', '2027-01-20')).toMatchObject({ paidSoFarCents: 91000, stillDueCents: 0 });
  });
});

describe('monthlyEquivalentCents', () => {
  it('converts each repeat to a monthly figure', () => {
    expect(monthlyEquivalentCents(1000, 'daily')).toBe(30417);
    expect(monthlyEquivalentCents(1000, 'weekly')).toBe(4333);
    expect(monthlyEquivalentCents(1000, 'biweekly')).toBe(2167);
    expect(monthlyEquivalentCents(1000, 'semimonthly')).toBe(2000);
    expect(monthlyEquivalentCents(1000, 'monthly')).toBe(1000);
    expect(monthlyEquivalentCents(3000, 'every_n_months', { everyMonths: 3 })).toBe(1000);
    expect(monthlyEquivalentCents(3000, 'every_n_months')).toBe(3000);
    expect(monthlyEquivalentCents(36500, 'yearly')).toBe(3042);
  });

  it('one-time, irregular and unknown repeats are not recurring', () => {
    expect(monthlyEquivalentCents(1000, 'one_time')).toBe(0);
    expect(monthlyEquivalentCents(1000, 'irregular')).toBe(0);
  });

  it('a contract uses its interval, and nothing without one', () => {
    expect(monthlyEquivalentCents(1000, 'contract', { contractInterval: 'weekly' })).toBe(4333);
    expect(monthlyEquivalentCents(1000, 'contract')).toBe(0);
  });
});

describe('monthlyBlock', () => {
  it('golden: two paychecks minus monthly bills, per month and per week', () => {
    const block = monthlyBlock(goldenData(), GOLDEN_TODAY);
    expect(block).toEqual({
      takeHomeCents: 400000,
      billsCents: 132500,
      savingsTargetCents: 0,
      leftPerMonthCents: 267500,
      leftPerWeekCents: 61731,
      label: 'before food and gas',
    });
  });

  it('subtracts the savings target', () => {
    const data = goldenData({ settings: { ...goldenData().settings, savingsTargetCents: 50000 } });
    const block = monthlyBlock(data, GOLDEN_TODAY);
    expect(block).toMatchObject({ savingsTargetCents: 50000, leftPerMonthCents: 217500, leftPerWeekCents: 50192 });
  });

  const primaryOf = (repeats: Paycheck['schedule']['repeats'], extra: Partial<Paycheck> = {}): Paycheck => ({
    id: 'p',
    name: 'Test pay',
    amountCents: 100000,
    schedule: { repeats, anchor: '2027-01-15' },
    holidayRule: 'before',
    isPrimary: true,
    ...extra,
  });

  it('doubles only a weekly or biweekly primary paycheck', () => {
    const take = (paycheck: Paycheck) => monthlyBlock(emptyData({ paychecks: [paycheck] }), GOLDEN_TODAY).takeHomeCents;
    expect(take(primaryOf('weekly'))).toBe(200000);
    expect(take(primaryOf('biweekly'))).toBe(200000);
    expect(take(primaryOf('semimonthly'))).toBe(200000);
    expect(take(primaryOf('monthly'))).toBe(100000);
    expect(take(primaryOf('irregular'))).toBe(0);
    expect(take(primaryOf('one_time'))).toBe(0);
    expect(take(primaryOf('contract', { contractInterval: 'biweekly', schedule: { repeats: 'contract', anchor: '2027-01-15', end: '2027-06-01' } }))).toBe(200000);
    expect(take(primaryOf('contract', { contractInterval: 'monthly', schedule: { repeats: 'contract', anchor: '2027-01-15', end: '2027-06-01' } }))).toBe(100000);
  });

  it('adds other paychecks at their monthly equivalent', () => {
    const data = emptyData({ paychecks: [primaryOf('biweekly'), { ...primaryOf('biweekly'), id: 'q', isPrimary: false }] });
    expect(monthlyBlock(data, GOLDEN_TODAY).takeHomeCents).toBe(200000 + 216667);
  });

  it('leaves out ended paychecks', () => {
    const ended = primaryOf('biweekly', { schedule: { repeats: 'biweekly', anchor: '2026-01-15', end: '2027-01-14' } });
    expect(monthlyBlock(emptyData({ paychecks: [ended] }), GOLDEN_TODAY).takeHomeCents).toBe(0);
  });

  it('leaves out paused bills, card payments, ended bills and one-time bills', () => {
    const data = emptyData({
      accounts: [visa],
      bills: [
        monthlyBill('keep', '2027-01-01', 1000),
        monthlyBill('paused', '2027-01-01', 5000, { paused: true }),
        monthlyBill('card', '2027-01-01', 7000, { paysAccountId: 'visa' }),
        monthlyBill('ended', '2027-01-01', 9000, { schedule: { repeats: 'monthly', anchor: '2026-01-01', end: '2027-01-14' } }),
        oneTimeBill('once', '2027-02-01', 11000),
        monthlyBill('endsToday', '2027-01-01', 300, { schedule: { repeats: 'monthly', anchor: '2026-01-01', end: GOLDEN_TODAY } }),
        { id: 'q', name: 'Test q', amountCents: 3000, schedule: { repeats: 'every_n_months', anchor: '2027-01-01', everyMonths: 3 } },
      ],
    });
    expect(monthlyBlock(data, GOLDEN_TODAY)).toMatchObject({ billsCents: 1000 + 300 + 1000, takeHomeCents: 0 });
  });

  it('is negative when bills exceed pay', () => {
    const data = emptyData({ bills: [monthlyBill('rent', '2027-01-01', 5000)] });
    expect(monthlyBlock(data, GOLDEN_TODAY)).toMatchObject({ leftPerMonthCents: -5000, leftPerWeekCents: -1154 });
  });
});
