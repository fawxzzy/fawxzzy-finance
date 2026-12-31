import { describe, expect, it } from 'vitest';
import type { CycleLine, OccurrenceStatus } from '../../domain';
import { cycleTiming, cycleTitle, describeLine, rowKind, rowSubParts } from './describe';
import { SWIPE_COMMIT_PX, SWIPE_MAX_PX, swipeCommits, swipeIntent, swipeOffset } from './swipe';

const line = (key: string, status: OccurrenceStatus | undefined, extra: Partial<CycleLine> = {}): CycleLine => ({
  key,
  name: 'Sample',
  date: '2027-01-22',
  amountCents: 6000,
  countedCents: 6000,
  confirmed: false,
  ...(status ? { status } : {}),
  ...extra,
});

describe('describeLine: the "How sure each number is" table', () => {
  const bill = (status: OccurrenceStatus, extra?: Partial<CycleLine>) => describeLine(line('bill:b:2027-01-22', status, extra));
  it('Expected is normal and labeled expected', () => {
    expect(bill('Expected')).toMatchObject({ tone: 'normal', caption: 'expected', datePrefix: '', tags: [], confirmed: false, pending: true });
  });
  it('Estimated date gets a ~ before the date', () => {
    expect(bill('EstimatedDate').datePrefix).toBe('~');
  });
  it('Unconfirmed is amber and says so in words', () => {
    expect(bill('Unconfirmed')).toMatchObject({ tone: 'amber', tags: ['Unconfirmed'], pending: true });
  });
  it('Auto-marked carries the auto tag and is not confirmed', () => {
    expect(bill('AutoMarked')).toMatchObject({ tags: ['auto'], confirmed: false, pending: false });
  });
  it('Paid is confirmed and labeled paid; a paycheck reads received', () => {
    expect(bill('Paid', { confirmed: true })).toMatchObject({ caption: 'paid', confirmed: true, pending: false });
    expect(describeLine(line('paycheck:p:2027-01-22', 'Received', { confirmed: true })).caption).toBe('received');
  });
  it('Skipped is struck through and not counted', () => {
    expect(bill('Skipped')).toMatchObject({ struck: true, caption: 'not counted', tags: ['Skipped'], pending: false });
  });
  it('set-asides, reserves and spending are not markable and are labeled apart', () => {
    expect(describeLine(line('setaside:s:2027-01-22', undefined))).toMatchObject({ kind: 'setaside', caption: 'planned', actionable: false });
    expect(describeLine(line('reserve:b:2027-01-15', undefined))).toMatchObject({ kind: 'reserve', caption: 'saving for it', actionable: false });
    expect(describeLine(line('spend:x', undefined))).toMatchObject({ kind: 'spending', caption: 'logged', confirmed: true, actionable: false });
    expect(rowKind(line('bill:b:2027-01-22', 'Expected'))).toBe('bill');
  });
});

describe('cycle titles', () => {
  const cycle = { start: '2027-01-15', end: '2027-01-29', label: 'x', isMonthFallback: false };
  it('shows the last day inside the cycle and its timing', () => {
    expect(cycleTitle(cycle)).toBe('Jan 15 – Jan 28');
    expect(cycleTiming(cycle, '2027-01-14')).toBe('future');
    expect(cycleTiming(cycle, '2027-01-15')).toBe('current');
    expect(cycleTiming(cycle, '2027-01-28')).toBe('current');
    expect(cycleTiming(cycle, '2027-01-29')).toBe('past');
  });
});

describe('swipe geometry', () => {
  it('tells a scroll from a left swipe', () => {
    expect(swipeIntent(-3, 2)).toBe('undecided');
    expect(swipeIntent(-30, 4)).toBe('swipe');
    expect(swipeIntent(-30, 40)).toBe('scroll');
    expect(swipeIntent(40, 2)).toBe('scroll'); // rightwards never marks
    expect(swipeIntent(2, 40)).toBe('scroll');
  });
  it('limits the drag and commits only past the threshold', () => {
    expect(swipeOffset(50)).toBe(0);
    expect(swipeOffset(-20)).toBe(-20);
    expect(swipeOffset(-900)).toBe(-SWIPE_MAX_PX);
    expect(swipeCommits(-(SWIPE_COMMIT_PX - 1))).toBe(false);
    expect(swipeCommits(-SWIPE_COMMIT_PX)).toBe(true);
  });
});

describe('rowSubParts: the row subtitle never starts or ends with a separator', () => {
  const join = (parts: Parameters<typeof rowSubParts>[0]) => rowSubParts(parts).join(' · ');
  it('a set-aside reserve (no date, a note) reads just the note', () => {
    expect(join({ dateText: '', movedFromText: '', paidOnText: '', note: 'saving for it' })).toBe('saving for it');
  });
  it('date, moved from, paid on and note join in order with one separator each', () => {
    expect(join({ dateText: 'Fri Jan 22', movedFromText: 'Thu Jan 21', paidOnText: 'Jan 23', note: 'card' })).toBe(
      'Fri Jan 22 · moved from Thu Jan 21 · on Jan 23 · card',
    );
  });
  it('an empty row has no parts, and blank parts are dropped', () => {
    expect(rowSubParts({ dateText: '', movedFromText: '', paidOnText: '', note: undefined })).toEqual([]);
    expect(join({ dateText: '', movedFromText: 'Thu Jan 21', paidOnText: '', note: '  ' })).toBe('moved from Thu Jan 21');
  });
  it('no joined subtitle starts or ends with the dot, for every combination', () => {
    const options = ['', 'x'];
    for (const dateText of options) for (const movedFromText of options) for (const paidOnText of options) for (const note of [...options, undefined]) {
      const text = join({ dateText, movedFromText, paidOnText, note });
      expect(text.startsWith('·') || text.startsWith(' ') || text.endsWith('·') || text.endsWith(' ')).toBe(false);
    }
  });
});