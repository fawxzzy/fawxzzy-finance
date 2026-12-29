import { describe, expect, it } from 'vitest';
import { balanceLeft, estimatePayoff, PAYOFF_CAP_YEARS } from '../payoff';
import type { Bill, BillRepeats, FinanceData } from '../types';
import { emptyData, monthlyBill, record, visa } from './fixtures';

const TODAY = '2027-01-06';
const BALANCE_DATE = '2027-01-05';

function cardData(balanceCents: number, bill: Bill, extra: Partial<FinanceData> = {}): FinanceData {
  return emptyData({
    accounts: [{ ...visa, balanceCents, balanceAsOf: BALANCE_DATE }],
    bills: [bill],
    ...extra,
  });
}

const payment = (amountCents: number, apr: number | undefined, overrides: Partial<Bill> = {}): Bill =>
  monthlyBill('pay', '2027-01-10', amountCents, { paysAccountId: 'visa', ...(apr === undefined ? {} : { apr }), ...overrides });

describe('balanceLeft', () => {
  it('subtracts paid payments dated after the balance date and before today', () => {
    const bill = payment(50000, 12);
    const data = cardData(100000, bill, { records: [record('bill', 'pay', '2027-01-10', { status: 'paid', actualAmountCents: 52000 })] });
    expect(balanceLeft(data, bill, '2027-02-01')).toBe(48000);
  });

  it('does not subtract unpaid, skipped, or same-day payments', () => {
    const bill = payment(50000, 12);
    expect(balanceLeft(cardData(100000, bill), bill, '2027-02-01')).toBe(100000);
    const skipped = cardData(100000, bill, { records: [record('bill', 'pay', '2027-01-10', { status: 'skipped' })] });
    expect(balanceLeft(skipped, bill, '2027-02-01')).toBe(100000);
    const paidToday = cardData(100000, bill, { records: [record('bill', 'pay', '2027-01-10', { status: 'paid' })] });
    expect(balanceLeft(paidToday, bill, '2027-01-10')).toBe(100000);
  });

  it('ignores a payment dated on the balance date itself', () => {
    const bill = payment(50000, 12, { schedule: { repeats: 'monthly', anchor: BALANCE_DATE } });
    const data = cardData(100000, bill, { records: [record('bill', 'pay', BALANCE_DATE, { status: 'paid' })] });
    expect(balanceLeft(data, bill, '2027-02-01')).toBe(100000);
  });

  it('counts auto-marked payments at the template amount', () => {
    const bill = payment(50000, 12, { autoMarkPaid: true });
    expect(balanceLeft(cardData(100000, bill), bill, '2027-01-11')).toBe(50000);
  });

  it('is undefined without a paid account, balance or date', () => {
    const bill = payment(50000, 12);
    expect(balanceLeft(emptyData({ bills: [bill] }), bill, TODAY)).toBeUndefined();
    expect(balanceLeft(emptyData({ accounts: [visa], bills: [bill] }), bill, TODAY)).toBeUndefined();
    expect(balanceLeft(emptyData({ accounts: [{ ...visa, balanceCents: 5 }], bills: [bill] }), bill, TODAY)).toBeUndefined();
    const plain = monthlyBill('plain', '2027-01-10', 100);
    expect(balanceLeft(cardData(100000, plain), plain, TODAY)).toBeUndefined();
  });
});

describe('estimatePayoff', () => {
  it('finds the payoff date: $1,000 at 12% paying $500 a month takes 3 payments', () => {
    const bill = payment(50000, 12);
    expect(estimatePayoff(cardData(100000, bill), bill, TODAY)).toEqual({
      kind: 'date',
      date: '2027-03-10',
      payments: 3,
      balanceCents: 100000,
    });
  });

  it('is 0% interest when there is no APR', () => {
    const bill = payment(30000, undefined);
    expect(estimatePayoff(cardData(100000, bill), bill, TODAY)).toMatchObject({ kind: 'date', payments: 4, date: '2027-04-10' });
  });

  it('is never when the payment does not beat the interest', () => {
    const bill = payment(1500, 24);
    expect(estimatePayoff(cardData(100000, bill), bill, TODAY)).toEqual({ kind: 'never' });
    const equal = payment(2000, 24);
    expect(estimatePayoff(cardData(100000, equal), equal, TODAY)).toEqual({ kind: 'never' });
  });

  it('is never when payoff would take more than 50 years', () => {
    expect(PAYOFF_CAP_YEARS).toBe(50);
    const slow = payment(1001, 12);
    expect(estimatePayoff(cardData(100000, slow), slow, TODAY)).toEqual({ kind: 'never' });
  });

  it('is never when the schedule ends first', () => {
    const bill = payment(30000, 0, { schedule: { repeats: 'monthly', anchor: '2027-01-10', end: '2027-02-10' } });
    expect(estimatePayoff(cardData(100000, bill), bill, TODAY)).toEqual({ kind: 'never' });
    const once = payment(30000, 0, { schedule: { repeats: 'one_time', anchor: '2027-01-10' } });
    expect(estimatePayoff(cardData(100000, once), once, TODAY)).toEqual({ kind: 'never' });
  });

  it('is paid off when nothing is owed', () => {
    const bill = payment(30000, 12);
    expect(estimatePayoff(cardData(0, bill), bill, TODAY)).toEqual({ kind: 'paid_off' });
    expect(estimatePayoff(cardData(-500, bill), bill, TODAY)).toEqual({ kind: 'paid_off' });
  });

  it('is unknown without a balance or when the bill is paused', () => {
    const bill = payment(30000, 12);
    expect(estimatePayoff(emptyData({ bills: [bill] }), bill, TODAY)).toEqual({ kind: 'unknown' });
    const paused = { ...bill, paused: true };
    expect(estimatePayoff(cardData(100000, paused), paused, TODAY)).toEqual({ kind: 'unknown' });
  });

  it('a payment dated today counts as the first payment', () => {
    const bill = payment(100000, 0, { schedule: { repeats: 'monthly', anchor: '2027-01-06' } });
    expect(estimatePayoff(cardData(100000, bill), bill, TODAY)).toMatchObject({ kind: 'date', date: '2027-01-06', payments: 1 });
  });

  describe('interest per payment follows the schedule', () => {
    const cases: [BillRepeats, number | undefined, number][] = [
      ['daily', undefined, 33],
      ['weekly', undefined, 231],
      ['biweekly', undefined, 462],
      ['semimonthly', undefined, 500],
      ['monthly', undefined, 1000],
      ['every_n_months', 3, 3000],
      ['yearly', undefined, 12000],
    ];
    it.each(cases)('%s (every %s): interest of %i cents on $1,000 at 12%%', (repeats, everyMonths, interest) => {
      const schedule = { repeats, anchor: '2027-01-10', ...(everyMonths ? { everyMonths } : {}) };
      const exact = payment(100000 + interest, 12, { schedule });
      expect(estimatePayoff(cardData(100000, exact), exact, TODAY)).toMatchObject({ kind: 'date', payments: 1 });
      const short = payment(100000 + interest - 1, 12, { schedule });
      expect(estimatePayoff(cardData(100000, short), short, TODAY)).toMatchObject({ kind: 'date', payments: 2 });
    });
  });
});
