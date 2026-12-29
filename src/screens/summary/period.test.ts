import { describe, expect, it } from 'vitest';
import { makeSampleData, summarize, type Period } from '../../domain';
import { PERIODS, periodNoun, periodTitle, relationToToday, shiftPeriod, splitRows } from './period';

const TODAY = '2027-01-18';
const data = makeSampleData(TODAY, 'basic');

describe('shiftPeriod', () => {
  it('moves a day by one day', () => {
    expect(shiftPeriod(data, 'day', '2027-01-18', 1)).toBe('2027-01-19');
    expect(shiftPeriod(data, 'day', '2027-01-01', -1)).toBe('2026-12-31');
  });
  it('moves a week to the Monday before or after', () => {
    expect(shiftPeriod(data, 'week', '2027-01-20', 1)).toBe('2027-01-25');
    expect(shiftPeriod(data, 'week', '2027-01-20', -1)).toBe('2027-01-11');
  });
  it('moves months and years to their first day', () => {
    expect(shiftPeriod(data, 'month', '2027-01-31', 1)).toBe('2027-02-01');
    expect(shiftPeriod(data, 'month', '2027-01-15', -1)).toBe('2026-12-01');
    expect(shiftPeriod(data, 'year', '2027-06-15', 1)).toBe('2028-01-01');
  });
  it('moves a cycle to the start of the next or the previous one, and the summaries line up', () => {
    const now = summarize(data, 'cycle', TODAY, TODAY);
    const next = summarize(data, 'cycle', shiftPeriod(data, 'cycle', TODAY, 1), TODAY);
    const prev = summarize(data, 'cycle', shiftPeriod(data, 'cycle', TODAY, -1), TODAY);
    expect(next.start).toBe(now.end);
    expect(prev.end).toBe(now.start);
  });
});

describe('titles and relation', () => {
  it('words every period', () => {
    const titles = PERIODS.map((p) => periodTitle(summarize(data, p.id, TODAY, TODAY)));
    expect(titles[0]).toBe('Monday, January 18');
    expect(titles[1]).toBe('Jan 18 – Jan 24');
    expect(titles[3]).toBe('January 2027');
    expect(titles[4]).toBe('2027');
    expect(titles[2]).toMatch(/ – /);
  });
  it('has a noun for each period', () => {
    expect(PERIODS.map((p) => periodNoun(p.id))).toEqual(['day', 'week', 'cycle', 'month', 'year']);
    expect(periodNoun('bogus' as Period)).toBe('bogus');
  });
  it('knows past, current and future against today', () => {
    expect(relationToToday({ start: '2027-01-01', end: '2027-01-18' }, TODAY)).toBe('past');
    expect(relationToToday({ start: '2027-01-18', end: '2027-01-19' }, TODAY)).toBe('current');
    expect(relationToToday({ start: '2027-01-19', end: '2027-01-20' }, TODAY)).toBe('future');
  });
});

describe('splitRows', () => {
  it('sorts biggest first, drops zeros, names rows and scales bars to the largest', () => {
    const rows = splitRows({ a: 1000, b: 4000, c: 0, d: 4000 }, (key) => key.toUpperCase());
    expect(rows.map((r) => r.label)).toEqual(['B', 'D', 'A']);
    expect(rows.map((r) => r.share)).toEqual([100, 100, 25]);
  });
  it('is empty when there is nothing to split', () => {
    expect(splitRows({}, (k) => k)).toEqual([]);
  });
  it('reconciles with the summary: a split adds up to bills out', () => {
    for (const p of PERIODS) {
      const s = summarize(data, p.id, TODAY, TODAY);
      const sum = (bucket: Record<string, number>) => Object.values(bucket).reduce((a, b) => a + b, 0);
      expect(sum(s.byCategory)).toBe(s.billsOutCents);
      expect(sum(s.byAccount)).toBe(s.billsOutCents);
    }
  });
});
