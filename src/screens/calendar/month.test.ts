import { describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../../data/memory-repository';
import { emptyFinanceData } from '../../data/mutations';
import { createFinanceStore } from '../../shell/store';
import { makeSampleData, type FinanceData } from '../../domain';
import { BILL_COLOR_NAMES, billColor, buildMonthGrid, dayDetail, lineColor, longDate, monthTitle, shiftMonth, MAX_DOTS } from './month';

const TODAY = '2027-01-18';
const sample = (): FinanceData => makeSampleData(TODAY, 'basic');

describe('billColor', () => {
  it('is stable for a bill and always from the palette', () => {
    const first = billColor({ id: 'bill-1' });
    expect(billColor({ id: 'bill-1' })).toBe(first);
    expect(BILL_COLOR_NAMES.map((name) => `var(--cal-${name})`)).toContain(first);
  });
  it('spreads different bills over more than one colour', () => {
    const colors = new Set(Array.from({ length: 24 }, (_, i) => billColor({ id: `bill-${i}` })));
    expect(colors.size).toBeGreaterThan(3);
  });
  it('uses a bill\'s own palette name or hex colour when it has one, and ignores junk', () => {
    expect(billColor({ id: 'x', color: 'teal' })).toBe('var(--cal-teal)');
    expect(billColor({ id: 'x', color: '#aabbcc' })).toBe('#aabbcc');
    expect(billColor({ id: 'x', color: '#abc' })).toBe('#abc');
    expect(billColor({ id: 'x', color: 'url(javascript:1)' })).toBe(billColor({ id: 'x' }));
    expect(billColor({ id: 'x', color: 12 })).toBe(billColor({ id: 'x' }));
  });
});

describe('month titles and stepping', () => {
  it('names months and days in words', () => {
    expect(monthTitle('2027-01-18')).toBe('January 2027');
    expect(longDate('2027-01-18')).toBe('Monday, January 18');
  });
  it('steps months without skipping short ones', () => {
    expect(shiftMonth('2027-01-31', 1)).toBe('2027-02-01');
    expect(shiftMonth('2027-01-15', -1)).toBe('2026-12-01');
    expect(shiftMonth('2027-12-05', 1)).toBe('2028-01-01');
  });
});

describe('buildMonthGrid', () => {
  it('lays out whole Monday-first weeks that cover the month', () => {
    const grid = buildMonthGrid(sample(), TODAY, TODAY);
    expect(grid.title).toBe('January 2027');
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
    const days = grid.weeks.flat();
    expect(days[0]?.date).toBe('2026-12-28'); // Jan 1 2027 is a Friday
    expect(days.filter((d) => d.inMonth).length).toBe(31);
    expect(days.filter((d) => d.isToday).map((d) => d.date)).toEqual([TODAY]);
  });
  it('puts every bill and paycheck occurrence of the month on exactly one day', () => {
    const grid = buildMonthGrid(sample(), TODAY, TODAY);
    const keys = grid.weeks.flat().flatMap((d) => d.dots.map((dot) => dot.key));
    expect(new Set(keys).size).toBe(keys.length);
    expect(grid.weeks.flat().some((d) => d.isPayday)).toBe(true);
    expect(grid.weeks.flat().some((d) => d.dots.some((dot) => dot.kind === 'bill'))).toBe(true);
  });
  it('marks paydays with a paycheck dot (a different shape, not just a colour) and a spoken label', () => {
    const grid = buildMonthGrid(sample(), TODAY, TODAY);
    const payday = grid.weeks.flat().find((d) => d.isPayday && d.inMonth);
    expect(payday).toBeTruthy();
    expect(payday?.dots[0]?.kind).toBe('paycheck');
    expect(payday?.label).toMatch(/payday/);
  });
  it('marks a paid bill as a paid (dimmed) dot and counts it in the day label', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(sample()), today: TODAY, sampleData: makeSampleData });
    await store.init();
    const before = buildMonthGrid(store.getState().data, TODAY, TODAY).weeks.flat();
    const day = before.find((d) => d.inMonth && d.dots.some((dot) => dot.kind === 'bill' && dot.state === 'open')) as NonNullable<(typeof before)[0]>;
    const dot = day.dots.find((x) => x.kind === 'bill' && x.state === 'open') as NonNullable<(typeof day.dots)[0]>;
    expect(await store.markDone(dot.key, { amountCents: 1234, date: day.date })).toBe(true);
    const after = buildMonthGrid(store.getState().data, TODAY, TODAY).weeks.flat().find((d) => d.date === day.date) as NonNullable<(typeof before)[0]>;
    expect(after.dots.find((x) => x.key === dot.key)?.state).toBe('paid');
    expect(after.paidCount).toBe(day.paidCount + 1);
    expect(after.label).toMatch(/\d paid$/);
    expect(after.dots.length).toBe(day.dots.length);
  });
  it('skipped occurrences are hollow, not paid', async () => {
    const store = createFinanceStore({ repository: createMemoryRepository(sample()), today: TODAY, sampleData: makeSampleData });
    await store.init();
    const days = buildMonthGrid(store.getState().data, TODAY, TODAY).weeks.flat();
    const dot = days.flatMap((d) => d.dots).find((x) => x.kind === 'bill' && x.state === 'open') as NonNullable<ReturnType<typeof days.flatMap<(typeof days)[0]['dots'][0]>>[0]>;
    await store.skip(dot.key);
    const skipped = buildMonthGrid(store.getState().data, TODAY, TODAY).weeks.flat().flatMap((d) => d.dots).find((x) => x.key === dot.key);
    expect(skipped?.state).toBe('skipped');
  });
  it('caps the dots per day and counts the rest', () => {
    const grid = buildMonthGrid(makeSampleData(TODAY, 'busy'), TODAY, TODAY);
    for (const day of grid.weeks.flat()) {
      expect(day.dots.length).toBeLessThanOrEqual(MAX_DOTS);
    }
  });
  it('is an empty month grid for an empty data set', () => {
    const grid = buildMonthGrid(emptyFinanceData(), TODAY, TODAY);
    expect(grid.weeks.flat().every((d) => d.dots.length === 0 && !d.isPayday)).toBe(true);
  });
});

describe('dayDetail', () => {
  it('lists the bills and paychecks of a day and nothing else', () => {
    const data = sample();
    const grid = buildMonthGrid(data, TODAY, TODAY);
    const busy = grid.weeks.flat().find((d) => d.inMonth && d.dots.length > 0);
    expect(busy).toBeTruthy();
    const detail = dayDetail(data, busy?.date ?? TODAY, TODAY);
    expect(detail.bills.length + detail.paychecks.length).toBeGreaterThan(0);
    const quiet = grid.weeks.flat().find((d) => d.inMonth && d.dots.length === 0);
    if (quiet) {
      const none = dayDetail(data, quiet.date, TODAY);
      expect(none.bills.length + none.paychecks.length).toBe(0);
    }
  });
});

describe('calendar dots use the bill own colour', () => {
  it('a bill with a colour draws that colour on its dot and in the day list; one without keeps the id colour', () => {
    const d = sample();
    const [first, second] = d.bills;
    if (!first || !second) throw new Error('sample has bills');
    d.bills = [{ ...first, color: 'teal' }, { ...second, color: '#112233' }, ...d.bills.slice(2)];
    const dots = buildMonthGrid(d, TODAY, TODAY).weeks.flat().flatMap((day) => day.dots).filter((dot) => dot.kind === 'bill');
    expect(dots.some((dot) => dot.color === 'var(--cal-teal)')).toBe(true);
    expect(dots.some((dot) => dot.color === '#112233')).toBe(true);
    const plain = sample().bills[2];
    if (!plain) throw new Error('sample has a third bill');
    expect(billColor(plain)).toMatch(/^var\(--cal-/);
  });
});

describe('paycheck colour on the calendar', () => {
  it('a paycheck with its own colour draws its dot in it; without one the dot keeps the accent', () => {
    const data = sample();
    const plain = buildMonthGrid(data, TODAY, TODAY).weeks.flat().flatMap((cell) => cell.dots).filter((dot) => dot.kind === 'paycheck');
    expect(plain.length).toBeGreaterThan(0);
    expect(new Set(plain.map((dot) => dot.color))).toEqual(new Set(['rgb(var(--fx-accent))']));
    const styled = { ...data, paychecks: data.paychecks.map((paycheck) => ({ ...paycheck, color: 'pink' })) };
    const dots = buildMonthGrid(styled, TODAY, TODAY).weeks.flat().flatMap((cell) => cell.dots).filter((dot) => dot.kind === 'paycheck');
    expect(new Set(dots.map((dot) => dot.color))).toEqual(new Set(['var(--cal-pink)']));
  });
  it('a paycheck row in the day list takes the paycheck colour too', () => {
    const data = sample();
    const paycheck = data.paychecks[0];
    if (!paycheck) throw new Error('sample has a paycheck');
    const styled = { ...data, paychecks: [{ ...paycheck, color: 'pink' }] };
    const line = { key: 'paycheck:' + paycheck.id + ':x', name: 'p', amountCents: 1, countedCents: 1, confirmed: false, templateId: paycheck.id };
    expect(lineColor(styled, line)).toBe('var(--cal-pink)');
    expect(lineColor(data, line)).toBe('rgb(var(--fx-accent))');
  });
});
