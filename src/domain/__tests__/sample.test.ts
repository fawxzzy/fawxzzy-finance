import { describe, expect, it } from 'vitest';
import { estimatePayoff } from '../payoff';
import { isBalanceOld } from '../accounts';
import { cycleContaining } from '../cycles';
import { weekday } from '../dates';
import { computeCycle, NOT_COUNTED_AGAIN } from '../math';
import { billOccurrences } from '../occurrences';
import { makeSampleData, SAMPLE_PRESETS, type SamplePreset } from '../sample';
import { summarize } from '../summary';
import type { FinanceData } from '../types';

const TODAY = '2026-12-29';
const BORING_PRESETS: readonly SamplePreset[] = SAMPLE_PRESETS;

function cycleOf(data: FinanceData, today = TODAY) {
  return computeCycle(data, cycleContaining(data, today), today);
}

describe('makeSampleData', () => {
  it('lists the presets', () => {
    expect(SAMPLE_PRESETS).toEqual(['basic', 'busy', 'three-paycheck-month', 'overdue', 'cards-and-loans']);
  });

  it.each(BORING_PRESETS)('%s is deterministic', (preset) => {
    expect(makeSampleData(TODAY, preset)).toEqual(makeSampleData(TODAY, preset));
  });

  it('defaults to the basic preset', () => {
    expect(makeSampleData(TODAY)).toEqual(makeSampleData(TODAY, 'basic'));
  });

  it('moves with today', () => {
    expect(makeSampleData('2027-03-10')).not.toEqual(makeSampleData(TODAY));
  });

  it.each(BORING_PRESETS)('%s is obviously made up: Sample names, round amounts, last4 0000', (preset) => {
    const data = makeSampleData(TODAY, preset);
    const names = [
      ...data.accounts.map((a) => a.nickname),
      ...data.bills.map((b) => b.name),
      ...data.paychecks.map((p) => p.name),
      ...data.setAsides.map((s) => s.name),
    ];
    expect(names.every((name) => name.startsWith('Sample'))).toBe(true);
    const amounts = [
      ...data.bills.map((b) => b.amountCents),
      ...data.paychecks.map((p) => p.amountCents),
      ...data.setAsides.map((s) => s.amountCents),
      ...data.spendLog.map((s) => s.amountCents),
      ...data.accounts.flatMap((a) => (a.balanceCents === undefined ? [] : [a.balanceCents])),
    ];
    expect(amounts.every((cents) => Number.isInteger(cents) && cents % 100 === 0)).toBe(true);
    expect(data.accounts.every((a) => a.last4 === undefined || a.last4 === '0000')).toBe(true);
  });

  it('every preset computes a cycle and a month without error across edge dates', () => {
    for (const today of ['2026-12-29', '2028-02-29', '2027-07-04', '2027-01-01']) {
      for (const preset of SAMPLE_PRESETS) {
        const data = makeSampleData(today, preset);
        expect(Number.isInteger(cycleOf(data, today).leftOverCents)).toBe(true);
        expect(Number.isInteger(summarize(data, 'month', today, today).leftOverCents)).toBe(true);
      }
    }
  });
});

describe('basic preset', () => {
  const data = makeSampleData(TODAY, 'basic');

  it('has a Friday biweekly primary paycheck and the groceries set-aside', () => {
    const [paycheck] = data.paychecks;
    expect(data.paychecks).toHaveLength(1);
    expect(paycheck?.isPrimary).toBe(true);
    expect(paycheck?.schedule.repeats).toBe('biweekly');
    expect(weekday(paycheck?.schedule.anchor ?? '')).toBe(5);
    expect(data.setAsides.map((s) => s.name)).toEqual(['Sample Groceries']);
  });

  it('has ninety days of paid history and no overdue', () => {
    const past = billOccurrences(data, '2026-09-30', '2026-12-28', TODAY);
    expect(past.length).toBeGreaterThan(8);
    expect(past.every((occurrence) => occurrence.status === 'Paid')).toBe(true);
    expect(cycleOf(data).overdue).toEqual([]);
  });

  it('shows a planned left over for the current cycle', () => {
    const result = cycleOf(data);
    expect(result.moneyInCents).toBeGreaterThan(0);
    expect(result.billsCents + result.setAsideCents).toBeLessThan(result.moneyInCents);
  });
});

describe('three-paycheck-month preset', () => {
  it('anchors so a month has three paydays', () => {
    const data = makeSampleData(TODAY, 'three-paycheck-month');
    expect(data.paychecks[0]?.schedule.anchor).toBe('2027-04-02');
    expect(summarize(data, 'month', '2027-04-10', TODAY).paycheckCount).toBe(3);
  });

  it('holds for other dates too', () => {
    for (const today of ['2027-03-15', '2028-02-29', '2029-08-01']) {
      const data = makeSampleData(today, 'three-paycheck-month');
      const anchor = data.paychecks[0]?.schedule.anchor ?? '';
      expect(weekday(anchor)).toBe(5);
      expect(summarize(data, 'month', anchor, today).paycheckCount).toBe(3);
    }
  });
});

describe('overdue preset', () => {
  it('rolls two unpaid bills into the cycle that contains today', () => {
    const data = makeSampleData(TODAY, 'overdue');
    const result = cycleOf(data);
    expect(result.overdue.map((line) => [line.name, line.countedCents])).toEqual([
      ['Sample Library Fine', 4000],
      ['Sample Dentist Bill', 7500],
    ]);
    expect(result.overdueCents).toBe(11500);
    expect(cycleOf(makeSampleData(TODAY, 'basic')).leftOverCents - result.leftOverCents).toBe(11500);
  });
});

describe('busy preset', () => {
  const data = makeSampleData(TODAY, 'busy');

  it('turns on the allowance, logs spending and adds a second paycheck', () => {
    const result = cycleOf(data);
    expect(result.allowance).toMatchObject({ enabled: true, perDayCents: 3000 });
    expect(data.spendLog).toHaveLength(3);
    expect(data.paychecks.map((p) => p.id)).toEqual(['sample-paycheck', 'sample-side-gig']);
    expect(result.leftAfterLoggedCents).toBeUndefined();
  });

  it('reserves for the save-for-it bill and leaves the paused bill out', () => {
    const result = cycleOf(data);
    expect(result.reserves.map((line) => line.name)).toEqual(['Sample Gym Fee']);
    expect(result.reserveCents).toBeGreaterThan(0);
    const names = billOccurrences(data, '2026-12-01', '2027-02-28', TODAY).map((o) => o.templateId);
    expect(names).not.toContain('sample-magazine');
    expect(names).toContain('sample-autopay');
  });

  it('auto-marks the autopay bill after its date instead of marking it paid', () => {
    const past = billOccurrences(data, '2026-12-01', '2026-12-28', TODAY).filter((o) => o.templateId === 'sample-autopay');
    expect(past.map((o) => o.status)).toEqual(['AutoMarked']);
  });
});

describe('cards-and-loans preset', () => {
  const data = makeSampleData(TODAY, 'cards-and-loans');

  it('lists the card payment but counts it 0', () => {
    const payment = billOccurrences(data, TODAY, '2027-02-15', TODAY).find((o) => o.templateId === 'sample-visa-payment');
    expect(payment).toBeDefined();
    const result = computeCycle(data, cycleContaining(data, payment?.date ?? TODAY), TODAY);
    const line = [...result.due, ...result.cleared].find((row) => row.templateId === 'sample-visa-payment');
    expect(line).toMatchObject({ countedCents: 0, note: NOT_COUNTED_AGAIN });
  });

  it('charges the streaming bill to the card so it counts once', () => {
    const streaming = billOccurrences(data, TODAY, '2027-02-15', TODAY).find((o) => o.templateId === 'sample-streaming');
    const result = computeCycle(data, cycleContaining(data, streaming?.date ?? TODAY), TODAY);
    const line = [...result.due, ...result.cleared].find((row) => row.templateId === 'sample-streaming');
    expect(line).toMatchObject({ accountId: 'sample-visa', countedCents: 1500 });
  });

  it('has loans with payoff estimates and an old balance', () => {
    const bill = (id: string) => data.bills.find((b) => b.id === id);
    const carLoan = bill('sample-car-loan-payment');
    expect(carLoan && estimatePayoff(data, carLoan, TODAY).kind).toBe('date');
    const student = bill('sample-student-loan-payment');
    expect(student && estimatePayoff(data, student, TODAY).kind).toBe('date');
    const old = data.accounts.filter((account) => isBalanceOld(account, TODAY)).map((account) => account.id);
    expect(old).toEqual(['sample-car-loan']);
  });
});
