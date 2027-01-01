import { describe, expect, it } from 'vitest';
import { cycleContaining } from '../cycles';
import {
  billLines,
  billsDueByNextPay,
  computeCycle,
  COVERED_BY_SAVINGS,
  isCardPayment,
  isSaveForItBill,
  NOT_COUNTED_AGAIN,
  OVERDUE_LOOKBACK_MONTHS,
} from '../math';
import { billOccurrences } from '../occurrences';
import type { Bill, FinanceData } from '../types';
import {
  biweeklyPaycheck,
  emptyData,
  goldenData,
  GOLDEN_TODAY,
  monthlyBill,
  oneTimeBill,
  record,
  visa,
} from './fixtures';

const goldenCycle = (data: FinanceData = goldenData()) => cycleContaining(data, GOLDEN_TODAY);
const yearlyBill = (overrides: Partial<Bill> = {}): Bill => ({
  id: 'insurance',
  name: 'Test insurance',
  amountCents: 36500,
  schedule: { repeats: 'yearly', anchor: '2027-06-01' },
  saveForIt: true,
  ...overrides,
});

describe('golden worked example (DOMAIN-RULES section 6)', () => {
  const data = goldenData();
  const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);

  it('leaves exactly $475.00', () => {
    expect(result.cycle).toMatchObject({ start: '2027-01-15', end: '2027-01-29' });
    expect(result.leftOverCents).toBe(47500);
  });

  it('breaks the plan into its lines', () => {
    expect(result.moneyInCents).toBe(200000);
    expect(result.billsCents).toBe(132500);
    expect(result.setAsideCents).toBe(20000);
    expect(result.overdueCents).toBe(0);
    expect(result.reserveCents).toBe(0);
    expect(result.allowanceCents).toBe(0);
    expect(result.moneyInExpectedCents).toBe(200000);
    expect(result.moneyInConfirmedCents).toBe(0);
    expect(result.billsExpectedCents).toBe(132500);
    expect(result.billsConfirmedCents).toBe(0);
  });

  it('groups rows in date order with their statuses', () => {
    expect(result.due.map((line) => [line.name, line.date, line.countedCents, line.status])).toEqual([
      ['Test rent', '2027-01-17', 90000, 'Expected'],
      ['Test car', '2027-01-20', 35000, 'Expected'],
      ['Test phone', '2027-01-22', 6000, 'EstimatedDate'],
      ['Test streaming', '2027-01-25', 1500, 'Expected'],
    ]);
    expect(result.paychecks).toHaveLength(1);
    expect(result.setAsides.map((line) => [line.name, line.date, line.countedCents])).toEqual([
      ['Test Groceries', '2027-01-15', 20000],
    ]);
    expect(result.cleared).toEqual([]);
    expect(result.overdue).toEqual([]);
  });

  it('carries the category and paid-from account on bill rows', () => {
    expect(result.due[0]).toMatchObject({ category: 'Housing', accountId: 'checking', templateId: 'rent' });
    expect(result.due[3]).toMatchObject({ category: 'Subscriptions', accountId: 'visa' });
  });

  it('shows "left after logged spending" only while the allowance is off', () => {
    expect(result.leftAfterLoggedCents).toBe(47500);
  });
});

describe('confirmed versus expected and cleared rows', () => {
  const today = '2027-01-26';
  const data = goldenData({
    records: [
      record('paycheck', 'main', '2027-01-15', { status: 'received', actualAmountCents: 198000 }),
      record('bill', 'rent', '2027-01-17', { status: 'paid', actualAmountCents: 91000 }),
    ],
  });
  const result = computeCycle(data, goldenCycle(data), today);

  it('uses real amounts for paid and received rows', () => {
    expect(result.moneyInCents).toBe(198000);
    expect(result.moneyInConfirmedCents).toBe(198000);
    expect(result.billsConfirmedCents).toBe(91000);
    expect(result.billsExpectedCents).toBe(42500);
    expect(result.billsCents).toBe(133500);
    expect(result.leftOverCents).toBe(198000 - 133500 - 20000);
  });

  it('moves paid rows to Cleared and keeps unconfirmed ones in Due', () => {
    expect(result.cleared.map((line) => [line.name, line.amountCents, line.confirmed])).toEqual([['Test rent', 91000, true]]);
    expect(result.due.map((line) => [line.name, line.status])).toEqual([
      ['Test car', 'Unconfirmed'],
      ['Test phone', 'Unconfirmed'],
      ['Test streaming', 'Unconfirmed'],
    ]);
  });

  it('auto-marked bills are cleared but use the template amount and are not confirmed', () => {
    const auto = goldenData({ bills: [monthlyBill('gym', '2027-01-16', 4000, { autoMarkPaid: true })] });
    const autoResult = computeCycle(auto, goldenCycle(auto), '2027-01-20');
    expect(autoResult.cleared.map((line) => [line.status, line.countedCents, line.confirmed])).toEqual([['AutoMarked', 4000, false]]);
    expect(autoResult.billsConfirmedCents).toBe(0);
    expect(autoResult.billsExpectedCents).toBe(4000);
  });
});

describe('skipped and paused', () => {
  it('a skipped bill stays in Due struck through and counts 0', () => {
    const data = goldenData({ records: [record('bill', 'car', '2027-01-20', { status: 'skipped' })] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.due.find((line) => line.templateId === 'car')).toMatchObject({ status: 'Skipped', amountCents: 35000, countedCents: 0 });
    expect(result.leftOverCents).toBe(47500 + 35000);
  });

  it('a skipped paycheck counts 0 in money in', () => {
    const data = goldenData({ records: [record('paycheck', 'main', '2027-01-15', { status: 'skipped' })] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.paychecks[0]).toMatchObject({ status: 'Skipped', countedCents: 0 });
    expect(result.moneyInCents).toBe(0);
  });

  it('paused bills appear nowhere', () => {
    const base = goldenData();
    const data = goldenData({ bills: base.bills.map((bill) => (bill.id === 'car' ? { ...bill, paused: true } : bill)) });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.due.map((line) => line.templateId)).not.toContain('car');
    expect(result.leftOverCents).toBe(47500 + 35000);
  });
});

describe('overdue roll-in', () => {
  const unpaid = oneTimeBill('old', '2026-12-20', 7500);

  it('rolls an old unconfirmed bill into the cycle that contains today only', () => {
    const data = goldenData({ bills: [...goldenData().bills, unpaid] });
    const today = '2027-01-20';
    const current = computeCycle(data, cycleContaining(data, today), today);
    expect(current.overdue.map((line) => [line.name, line.countedCents, line.status])).toEqual([['Test old', 7500, 'Unconfirmed']]);
    expect(current.overdueCents).toBe(7500);
    expect(current.billsCents).toBe(132500);
    expect(current.leftOverCents).toBe(47500 - 7500);

    const next = computeCycle(data, cycleContaining(data, '2027-02-01'), today);
    expect(next.overdue).toEqual([]);
    expect(next.overdueCents).toBe(0);

    const past = computeCycle(data, cycleContaining(data, '2026-12-20'), today);
    expect(past.overdue).toEqual([]);
    expect(past.billsCents).toBe(7500);
  });

  it('does not roll in paid, skipped or auto-marked bills', () => {
    const data = goldenData({
      bills: [
        oneTimeBill('paid', '2026-12-10', 1000),
        oneTimeBill('skip', '2026-12-11', 2000),
        oneTimeBill('auto', '2026-12-12', 3000, { autoMarkPaid: true }),
        oneTimeBill('open', '2026-12-13', 4000),
      ],
      records: [
        record('bill', 'paid', '2026-12-10', { status: 'paid' }),
        record('bill', 'skip', '2026-12-11', { status: 'skipped' }),
      ],
    });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.overdue.map((line) => line.templateId)).toEqual(['open']);
    expect(result.overdueCents).toBe(4000);
  });

  it('looks back twelve months inclusive of the day exactly twelve months before the cycle start', () => {
    expect(OVERDUE_LOOKBACK_MONTHS).toBe(12);
    const data = emptyData({
      paychecks: [biweeklyPaycheck('main', '2027-01-15', 200000, { isPrimary: true })],
      bills: [oneTimeBill('edge', '2026-01-15', 1100), oneTimeBill('tooold', '2026-01-14', 2200)],
    });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.overdue.map((line) => line.templateId)).toEqual(['edge']);
  });

  it('a bill dated today is not overdue and one dated the cycle start day is in the cycle', () => {
    const data = goldenData({ bills: [oneTimeBill('t', '2027-01-20', 500), oneTimeBill('s', '2027-01-15', 700)] });
    const result = computeCycle(data, goldenCycle(data), '2027-01-20');
    expect(result.overdue).toEqual([]);
    expect(result.billsCents).toBe(1200);
  });
});

describe('card payments', () => {
  const card = goldenData({ bills: [...goldenData().bills, monthlyBill('visa-pay', '2027-01-26', 30000, { paysAccountId: 'visa' })] });

  it('are listed but count 0 and say so', () => {
    const result = computeCycle(card, goldenCycle(card), GOLDEN_TODAY);
    const line = result.due.find((row) => row.templateId === 'visa-pay');
    expect(line).toMatchObject({ amountCents: 30000, countedCents: 0, note: NOT_COUNTED_AGAIN });
    expect(result.billsCents).toBe(132500);
    expect(result.leftOverCents).toBe(47500);
  });

  it('bills charged to the card still count once on their own date', () => {
    const result = computeCycle(card, goldenCycle(card), GOLDEN_TODAY);
    expect(result.due.find((row) => row.templateId === 'streaming')).toMatchObject({ countedCents: 1500, accountId: 'visa' });
  });

  it('only credit-card accounts make a bill a card payment', () => {
    const loanData = emptyData({
      accounts: [{ id: 'loan', nickname: 'Test Loan', type: 'loan' }, visa],
      bills: [monthlyBill('l', '2027-01-26', 100, { paysAccountId: 'loan' })],
    });
    const bill = loanData.bills[0] as Bill;
    expect(isCardPayment(loanData, bill)).toBe(false);
    expect(isCardPayment(loanData, { ...bill, paysAccountId: 'visa' })).toBe(true);
    expect(isCardPayment(loanData, { ...bill, paysAccountId: 'missing' })).toBe(false);
    expect(isCardPayment(loanData, { ...bill, paysAccountId: undefined })).toBe(false);
  });

  it('an overdue card payment is listed at 0', () => {
    const data = goldenData({ bills: [oneTimeBill('visa-old', '2026-12-28', 9000, { paysAccountId: 'visa' })] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.overdue[0]).toMatchObject({ amountCents: 9000, countedCents: 0, note: NOT_COUNTED_AGAIN });
    expect(result.overdueCents).toBe(0);
  });
});

describe('set-asides', () => {
  const monthlyPayer = biweeklyPaycheck('boss', '2027-02-05', 300000, {
    isPrimary: true,
    schedule: { repeats: 'monthly', anchor: '2027-02-05' },
  });
  const weekly = biweeklyPaycheck('wk', '2027-02-05', 10000, { schedule: { repeats: 'weekly', anchor: '2027-02-05' } });

  it('apply once per occurrence of their paycheck in the cycle', () => {
    const data = emptyData({
      paychecks: [monthlyPayer, weekly],
      setAsides: [
        { id: 's1', name: 'Test fun', amountCents: 1000, enabled: true, fromPaycheckId: 'wk' },
        { id: 's2', name: 'Test default', amountCents: 5000, enabled: true },
        { id: 's3', name: 'Test off', amountCents: 9999, enabled: false },
        { id: 's4', name: 'Test orphan', amountCents: 7777, enabled: true, fromPaycheckId: 'nobody' },
      ],
    });
    const cycle = cycleContaining(data, '2027-02-10');
    expect(cycle).toMatchObject({ start: '2027-02-05', end: '2027-03-05' });
    const result = computeCycle(data, cycle, '2027-02-01');
    expect(result.setAsides.map((line) => [line.templateId, line.date])).toEqual([
      ['s1', '2027-02-05'],
      ['s1', '2027-02-12'],
      ['s1', '2027-02-19'],
      ['s1', '2027-02-26'],
      ['s2', '2027-02-05'],
    ]);
    expect(result.setAsideCents).toBe(4 * 1000 + 5000);
    expect(result.moneyInCents).toBe(300000 + 4 * 10000);
    expect(result.leftOverCents).toBe(340000 - 9000);
  });

  it('skip a skipped paycheck occurrence', () => {
    const data = emptyData({
      paychecks: [monthlyPayer, weekly],
      setAsides: [{ id: 's1', name: 'Test fun', amountCents: 1000, enabled: true, fromPaycheckId: 'wk' }],
      records: [record('paycheck', 'wk', '2027-02-12', { status: 'skipped' })],
    });
    const result = computeCycle(data, cycleContaining(data, '2027-02-10'), '2027-02-01');
    expect(result.setAsides).toHaveLength(3);
    expect(result.setAsideCents).toBe(3000);
  });

  it('with no paycheck at all apply once per cycle', () => {
    const data = emptyData({ setAsides: [{ id: 's1', name: 'Test fun', amountCents: 5000, enabled: true }] });
    const result = computeCycle(data, cycleContaining(data, '2027-02-10'), '2027-02-10');
    expect(result.setAsides).toHaveLength(1);
    expect(result.setAsides[0]).toMatchObject({ date: '2027-02-01', countedCents: 5000 });
    expect(result.leftOverCents).toBe(-5000);
  });

  it('keep the from-account on the row and are not bills', () => {
    const data = goldenData({
      setAsides: [{ id: 's1', name: 'Test move', amountCents: 2500, enabled: true, fromAccountId: 'checking', toAccountId: 'savings' }],
    });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.setAsides[0]).toMatchObject({ accountId: 'checking', countedCents: 2500 });
    expect(result.billsCents).toBe(132500);
  });
});

describe('save for it', () => {
  it('reserves amount x cycle days / 365 in every cycle for a yearly bill', () => {
    const data = goldenData({ bills: [yearlyBill()] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.reserves.map((line) => [line.name, line.countedCents, line.note])).toEqual([['Test insurance', 1400, 'saving for it']]);
    expect(result.reserveCents).toBe(1400);
    expect(result.leftOverCents).toBe(200000 - 20000 - 1400);
  });

  it('rounds half away from zero for an every-N-months bill using 30.44 days per month', () => {
    const quarterly = yearlyBill({ amountCents: 3000, schedule: { repeats: 'every_n_months', anchor: '2027-06-01', everyMonths: 3 } });
    const data = goldenData({ bills: [quarterly] });
    expect(computeCycle(data, goldenCycle(data), GOLDEN_TODAY).reserveCents).toBe(460);
  });

  it('the landing cycle shows the bill covered by savings and counts 0 for it', () => {
    const landing = yearlyBill({ schedule: { repeats: 'yearly', anchor: '2027-01-22' } });
    const data = goldenData({ bills: [landing] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.due[0]).toMatchObject({ amountCents: 36500, countedCents: 0, note: COVERED_BY_SAVINGS });
    expect(result.billsCents).toBe(0);
    expect(result.reserveCents).toBe(1400);
  });

  it('without saveForIt the bill counts in full in its landing cycle and reserves nothing', () => {
    const plain = yearlyBill({ saveForIt: false, schedule: { repeats: 'yearly', anchor: '2027-01-22' } });
    const data = goldenData({ bills: [plain] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.billsCents).toBe(36500);
    expect(result.reserves).toEqual([]);
    const other = computeCycle(data, cycleContaining(data, '2027-02-01'), GOLDEN_TODAY);
    expect(other.billsCents).toBe(0);
  });

  it('only yearly and every-N-months bills can be saved for', () => {
    expect(isSaveForItBill(yearlyBill())).toBe(true);
    expect(isSaveForItBill(yearlyBill({ saveForIt: false }))).toBe(false);
    expect(isSaveForItBill(monthlyBill('m', '2027-01-01', 100, { saveForIt: true }))).toBe(false);
    const data = goldenData({ bills: [monthlyBill('m', '2027-01-01', 100, { saveForIt: true })] });
    expect(computeCycle(data, goldenCycle(data), GOLDEN_TODAY).reserves).toEqual([]);
  });

  it('stops before the bill start, after its end, and when paused', () => {
    const cycle = goldenCycle();
    const start = (schedule: Bill['schedule']) => computeCycle(goldenData({ bills: [yearlyBill({ schedule })] }), cycle, GOLDEN_TODAY).reserveCents;
    expect(start({ repeats: 'yearly', anchor: '2027-06-01', start: '2027-01-29' })).toBe(0);
    expect(start({ repeats: 'yearly', anchor: '2027-06-01', start: '2027-01-28' })).toBe(1400);
    expect(start({ repeats: 'yearly', anchor: '2027-06-01', end: '2027-01-14' })).toBe(0);
    expect(start({ repeats: 'yearly', anchor: '2027-06-01', end: '2027-01-15' })).toBe(1400);
    const paused = goldenData({ bills: [yearlyBill({ paused: true })] });
    expect(computeCycle(paused, cycle, GOLDEN_TODAY).reserveCents).toBe(0);
  });

  it('a moved date keeps the reserve: the restart day is not the bill start (review round 4, finding 1)', () => {
    const cycle = goldenCycle();
    const reserve = (schedule: Bill['schedule']) =>
      computeCycle(goldenData({ bills: [yearlyBill({ amountCents: 90000, schedule })] }), cycle, GOLDEN_TODAY).reserves.map((line) => [line.key, line.countedCents]);
    const stored: Bill['schedule'] = { repeats: 'yearly', anchor: '2026-06-01' };
    expect(reserve(stored)).toEqual([['reserve:insurance:2027-01-15', 3452]]);
    // Moved to 2027-07-01: the new rule restarts there; the old one is kept for the past.
    const moved: Bill['schedule'] = { repeats: 'yearly', anchor: '2027-07-01', start: '2027-07-01', previous: { ...stored, end: '2027-05-31' } };
    expect(reserve(moved)).toEqual(reserve(stored));
    // A person's own start, at the bottom of the chain, still stops it.
    expect(reserve({ ...moved, previous: { ...stored, start: '2027-01-29', end: '2027-05-31' } })).toEqual([]);
    // A bill never yet due, moved later: it never had a start of its own, so it keeps saving now.
    expect(reserve({ repeats: 'yearly', anchor: '2027-09-01' })).toEqual(reserve({ repeats: 'yearly', anchor: '2027-06-01' }));
  });

  it('a monthly bill changed to yearly: its past monthly dates count in full, the yearly rule saves from its start', () => {
    const changed = yearlyBill({
      schedule: { repeats: 'yearly', anchor: '2027-03-01', start: '2027-03-01', previous: { repeats: 'monthly', anchor: '2026-12-20', end: '2027-02-28' } },
    });
    const data = goldenData({ bills: [changed] });
    const now = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(now.due.find((line) => line.templateId === 'insurance')).toMatchObject({ date: '2027-01-20', countedCents: 36500 });
    expect(now.due.find((line) => line.templateId === 'insurance')?.note).toBeUndefined();
    expect(now.reserves).toEqual([]);
    const later = computeCycle(data, cycleContaining(data, '2027-03-01'), GOLDEN_TODAY);
    expect(later.due.find((line) => line.templateId === 'insurance')).toMatchObject({ countedCents: 0, note: COVERED_BY_SAVINGS });
    expect(later.reserveCents).toBeGreaterThan(0);
    // The other way: a yearly bill turned monthly from Mar 1 keeps saving until then, and stops in the cycle it changes.
    const monthly = yearlyBill({
      schedule: { repeats: 'monthly', anchor: '2027-03-01', start: '2027-03-01', previous: { repeats: 'yearly', anchor: '2027-06-01', end: '2027-02-28' } },
    });
    const turned = goldenData({ bills: [monthly] });
    expect(computeCycle(turned, goldenCycle(turned), GOLDEN_TODAY).reserveCents).toBe(1400);
    expect(computeCycle(turned, cycleContaining(turned, '2027-03-01'), GOLDEN_TODAY).reserves).toEqual([]);
  });

  it('an overdue save-for-it bill is listed but counts 0', () => {
    const data = goldenData({ bills: [yearlyBill({ schedule: { repeats: 'yearly', anchor: '2026-12-20' } })] });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.overdue[0]).toMatchObject({ amountCents: 36500, countedCents: 0, note: COVERED_BY_SAVINGS });
    expect(result.overdueCents).toBe(0);
  });

  it('billLines can count save-for-it bills in full (day and week views)', () => {
    const data = goldenData({ bills: [yearlyBill({ schedule: { repeats: 'yearly', anchor: '2027-01-22' } })] });
    const occurrences = billOccurrences(data, '2027-01-22', '2027-01-22', GOLDEN_TODAY);
    expect(billLines(data, occurrences)[0]?.countedCents).toBe(0);
    expect(billLines(data, occurrences, false)[0]).toMatchObject({ countedCents: 36500 });
    expect(billLines(data, occurrences, false)[0]?.note).toBeUndefined();
  });
});

describe('allowance and everyday spending', () => {
  const entries = [
    { id: 'a', date: '2027-01-16', amountCents: 6000, note: 'Test coffee' },
    { id: 'b', date: '2027-01-28', amountCents: 4000 },
    { id: 'c', date: '2027-01-14', amountCents: 2000 },
    { id: 'd', date: '2027-01-29', amountCents: 3000 },
  ];

  it('allowance x days comes off left over and is compared with what was logged', () => {
    const data = goldenData({ settings: { ...goldenData().settings, allowanceEnabled: true, allowanceCents: 3000 }, spendLog: entries });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.allowance).toEqual({ enabled: true, perDayCents: 3000, days: 14, totalCents: 42000, loggedCents: 10000, underCents: 32000 });
    expect(result.allowanceCents).toBe(42000);
    expect(result.leftOverCents).toBe(47500 - 42000);
    expect(result.leftAfterLoggedCents).toBeUndefined();
    expect(result.spending.map((line) => [line.name, line.amountCents])).toEqual([
      ['Test coffee', 6000],
      ['Everyday spending', 4000],
    ]);
  });

  it('spending over the allowance shows as negative under', () => {
    const data = goldenData({
      settings: { ...goldenData().settings, allowanceEnabled: true, allowanceCents: 100 },
      spendLog: [{ id: 'big', date: '2027-01-20', amountCents: 5000 }],
    });
    expect(computeCycle(data, goldenCycle(data), GOLDEN_TODAY).allowance.underCents).toBe(1400 - 5000);
  });

  it('with the allowance off logged spending is a secondary line and never a bill', () => {
    const data = goldenData({ spendLog: entries });
    const result = computeCycle(data, goldenCycle(data), GOLDEN_TODAY);
    expect(result.allowance).toMatchObject({ enabled: false, totalCents: 0, underCents: 0, loggedCents: 10000 });
    expect(result.loggedSpendingCents).toBe(10000);
    expect(result.leftOverCents).toBe(47500);
    expect(result.leftAfterLoggedCents).toBe(37500);
    expect(result.billsCents).toBe(132500);
  });

  it('an allowance amount set while disabled is ignored', () => {
    const data = goldenData({ settings: { ...goldenData().settings, allowanceEnabled: false, allowanceCents: 3000 } });
    expect(computeCycle(data, goldenCycle(data), GOLDEN_TODAY).allowanceCents).toBe(0);
  });
});

describe('cycles without a primary paycheck', () => {
  it('count the month cycle with no money in', () => {
    const data = emptyData({ bills: [monthlyBill('rent', '2027-01-17', 90000), monthlyBill('late', '2027-01-31', 1000)] });
    const cycle = cycleContaining(data, '2027-02-10');
    expect(cycle.isMonthFallback).toBe(true);
    const result = computeCycle(data, cycle, '2027-02-10');
    expect(result.paychecks).toEqual([]);
    expect(result.moneyInCents).toBe(0);
    expect(result.billsCents).toBe(90000 + 1000);
    expect(result.overdue.map((line) => line.date)).toEqual(['2027-01-17', '2027-01-31']);
    expect(result.leftOverCents).toBe(-(90000 + 1000 + 91000));
  });
});

describe('billsDueByNextPay', () => {
  it('sums everything still owed before the next payday', () => {
    const result = billsDueByNextPay(goldenData(), GOLDEN_TODAY);
    expect(result.totalCents).toBe(132500);
    expect(result.overdueCents).toBe(0);
    expect(result.cycle.end).toBe('2027-01-29');
    expect(result.lines).toHaveLength(4);
  });

  it('leaves out paid bills, card payments and the next cycle', () => {
    const data = goldenData({
      bills: [...goldenData().bills, monthlyBill('visa-pay', '2027-01-26', 30000, { paysAccountId: 'visa' }), oneTimeBill('next', '2027-01-29', 800)],
      records: [record('bill', 'rent', '2027-01-17', { status: 'paid' })],
    });
    const result = billsDueByNextPay(data, '2027-01-21');
    expect(result.totalCents).toBe(35000 + 6000 + 1500);
    expect(result.lines.map((line) => line.templateId)).not.toContain('next');
    expect(result.lines.map((line) => line.templateId)).not.toContain('rent');
  });

  it('adds overdue bills and reports them separately', () => {
    const data = goldenData({ bills: [...goldenData().bills, oneTimeBill('old', '2026-12-20', 7500)] });
    const result = billsDueByNextPay(data, GOLDEN_TODAY);
    expect(result.totalCents).toBe(132500 + 7500);
    expect(result.overdueCents).toBe(7500);
  });

  it('counts a bill due today and works with the month fallback', () => {
    const data = emptyData({ bills: [oneTimeBill('t', '2027-02-10', 600), oneTimeBill('n', '2027-03-01', 900)] });
    const result = billsDueByNextPay(data, '2027-02-10');
    expect(result.totalCents).toBe(600);
    expect(result.cycle.isMonthFallback).toBe(true);
  });
});
