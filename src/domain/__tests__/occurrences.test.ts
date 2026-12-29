import { describe, expect, it } from 'vitest';
import {
  billOccurrences,
  billStatus,
  effectiveAmount,
  isCleared,
  isOwed,
  occurrenceId,
  paycheckOccurrences,
  paycheckStatus,
} from '../occurrences';
import type { OccurrenceStatus } from '../types';
import { biweeklyPaycheck, emptyData, monthlyBill, oneTimeBill, record } from './fixtures';

const rent = monthlyBill('rent', '2027-01-17', 90000);

describe('occurrenceId', () => {
  it('joins kind, template and scheduled date', () => {
    expect(occurrenceId('bill', 'rent', '2027-01-17')).toBe('bill:rent:2027-01-17');
    expect(occurrenceId('paycheck', 'main', '2027-01-15')).toBe('paycheck:main:2027-01-15');
    expect(occurrenceId('setaside', 'groceries', '2027-01-15')).toBe('setaside:groceries:2027-01-15');
  });
});

describe('billStatus', () => {
  const today = '2027-02-01';

  it('skipped record wins over everything, including auto-mark', () => {
    const bill = { ...rent, autoMarkPaid: true };
    expect(billStatus(bill, record('bill', 'rent', '2027-01-17', { status: 'skipped' }), '2027-01-17', today)).toBe('Skipped');
  });

  it('paid record is Paid even when the date has passed and auto-mark is on', () => {
    const bill = { ...rent, autoMarkPaid: true };
    expect(billStatus(bill, record('bill', 'rent', '2027-01-17', { status: 'paid' }), '2027-01-17', today)).toBe('Paid');
  });

  it('auto-mark applies only after the date has passed', () => {
    const bill = { ...rent, autoMarkPaid: true };
    expect(billStatus(bill, undefined, '2027-01-31', today)).toBe('AutoMarked');
    expect(billStatus(bill, undefined, today, today)).toBe('Expected');
  });

  it('a past unpaid bill is Unconfirmed and a bill due today is still Expected', () => {
    expect(billStatus(rent, undefined, '2027-01-31', today)).toBe('Unconfirmed');
    expect(billStatus(rent, undefined, today, today)).toBe('Expected');
  });

  it('an estimated-date bill is EstimatedDate until its date passes', () => {
    const phone = { ...rent, dateIsEstimate: true };
    expect(billStatus(phone, undefined, '2027-02-05', today)).toBe('EstimatedDate');
    expect(billStatus(phone, undefined, today, today)).toBe('EstimatedDate');
    expect(billStatus(phone, undefined, '2027-01-31', today)).toBe('Unconfirmed');
  });

  it('a record with no status leaves the generated status alone', () => {
    expect(billStatus(rent, record('bill', 'rent', '2027-02-17'), '2027-02-17', today)).toBe('Expected');
  });
});

describe('paycheckStatus', () => {
  const today = '2027-01-20';

  it('covers every status', () => {
    expect(paycheckStatus(record('paycheck', 'main', '2027-01-15', { status: 'skipped' }), '2027-01-15', today)).toBe('Skipped');
    expect(paycheckStatus(record('paycheck', 'main', '2027-01-15', { status: 'received' }), '2027-01-15', today)).toBe('Received');
    expect(paycheckStatus(undefined, '2027-01-15', today)).toBe('Unconfirmed');
    expect(paycheckStatus(undefined, today, today)).toBe('Expected');
    expect(paycheckStatus(undefined, '2027-01-29', today)).toBe('Expected');
  });
});

describe('effectiveAmount', () => {
  it('uses actual when confirmed, else override, else template', () => {
    const rec = record('bill', 'rent', '2027-01-17', { actualAmountCents: 91000, overrideAmountCents: 85000 });
    expect(effectiveAmount(90000, rec, true)).toBe(91000);
    expect(effectiveAmount(90000, rec, false)).toBe(85000);
    expect(effectiveAmount(90000, record('bill', 'rent', '2027-01-17'), true)).toBe(90000);
    expect(effectiveAmount(90000, undefined, true)).toBe(90000);
  });

  it('keeps a zero actual amount', () => {
    expect(effectiveAmount(90000, record('bill', 'rent', '2027-01-17', { actualAmountCents: 0 }), true)).toBe(0);
  });
});

describe('billOccurrences', () => {
  const data = emptyData({ bills: [rent] });

  it('generates dated, identified occurrences in the window', () => {
    const occs = billOccurrences(data, '2027-01-01', '2027-03-31', '2027-01-01');
    expect(occs.map((o) => [o.id, o.date, o.amountCents, o.status])).toEqual([
      ['bill:rent:2027-01-17', '2027-01-17', 90000, 'Expected'],
      ['bill:rent:2027-02-17', '2027-02-17', 90000, 'Expected'],
      ['bill:rent:2027-03-17', '2027-03-17', 90000, 'Expected'],
    ]);
    expect(occs[0]?.movedFrom).toBeUndefined();
  });

  it('does not generate before the first due date', () => {
    expect(billOccurrences(data, '2026-01-01', '2027-01-16', '2027-01-01')).toEqual([]);
  });

  it('respects an explicit start later than the anchor', () => {
    const later = emptyData({ bills: [{ ...rent, schedule: { ...rent.schedule, start: '2027-03-01' } }] });
    expect(billOccurrences(later, '2027-01-01', '2027-03-31', '2027-01-01').map((o) => o.date)).toEqual(['2027-03-17']);
  });

  it('excludes paused bills', () => {
    const paused = emptyData({ bills: [{ ...rent, paused: true, pausedReason: 'Test pause' }] });
    expect(billOccurrences(paused, '2027-01-01', '2027-03-31', '2027-01-01')).toEqual([]);
  });

  it('merges a paid record with its actual amount', () => {
    const paid = emptyData({
      bills: [rent],
      records: [record('bill', 'rent', '2027-01-17', { status: 'paid', actualAmountCents: 91234, overrideAmountCents: 80000 })],
    });
    const [occ] = billOccurrences(paid, '2027-01-01', '2027-01-31', '2027-02-01');
    expect(occ).toMatchObject({ status: 'Paid', amountCents: 91234, date: '2027-01-17' });
  });

  it('uses the override amount for a bill that is not paid', () => {
    const changed = emptyData({
      bills: [rent],
      records: [record('bill', 'rent', '2027-01-17', { overrideAmountCents: 85000 })],
    });
    expect(billOccurrences(changed, '2027-01-01', '2027-01-31', '2027-01-01')[0]?.amountCents).toBe(85000);
  });

  it('keeps the due date when a paid record carries an actualDate', () => {
    const paid = emptyData({
      bills: [rent],
      records: [record('bill', 'rent', '2027-01-17', { status: 'paid', actualDate: '2027-01-19' })],
    });
    expect(billOccurrences(paid, '2027-01-01', '2027-01-31', '2027-02-01')[0]?.date).toBe('2027-01-17');
  });

  it('moves an occurrence with overrideDate and records where it came from', () => {
    const moved = emptyData({ bills: [rent], records: [record('bill', 'rent', '2027-02-17', { overrideDate: '2027-02-25' })] });
    const inLate = billOccurrences(moved, '2027-02-20', '2027-02-28', '2027-02-01');
    expect(inLate).toHaveLength(1);
    expect(inLate[0]).toMatchObject({
      id: 'bill:rent:2027-02-17',
      scheduledDate: '2027-02-17',
      date: '2027-02-25',
      movedFrom: '2027-02-17',
    });
    expect(billOccurrences(moved, '2027-02-01', '2027-02-20', '2027-02-01')).toEqual([]);
  });

  it('pulls an occurrence into the window from a scheduled date outside it', () => {
    const moved = emptyData({ bills: [rent], records: [record('bill', 'rent', '2027-03-17', { overrideDate: '2027-03-01' })] });
    expect(billOccurrences(moved, '2027-03-01', '2027-03-05', '2027-03-01').map((o) => o.date)).toEqual(['2027-03-01']);
  });

  it('ignores an overrideDate on a record whose scheduled date is not generated', () => {
    const stray = emptyData({ bills: [rent], records: [record('bill', 'rent', '2027-02-18', { overrideDate: '2027-02-20' })] });
    expect(billOccurrences(stray, '2027-02-19', '2027-02-21', '2027-02-01')).toEqual([]);
  });

  it('marks skipped occurrences and orders by date then id', () => {
    const two = emptyData({
      bills: [monthlyBill('b', '2027-01-10', 100), monthlyBill('a', '2027-01-10', 200), oneTimeBill('c', '2027-01-05', 300)],
      records: [record('bill', 'a', '2027-01-10', { status: 'skipped' })],
    });
    const occs = billOccurrences(two, '2027-01-01', '2027-01-31', '2027-01-01');
    expect(occs.map((o) => [o.id, o.status])).toEqual([
      ['bill:c:2027-01-05', 'Expected'],
      ['bill:a:2027-01-10', 'Skipped'],
      ['bill:b:2027-01-10', 'Expected'],
    ]);
  });

  it('ignores records of other kinds with the same template id', () => {
    const mixed = emptyData({ bills: [rent], records: [record('paycheck', 'rent', '2027-01-17', { status: 'skipped' })] });
    expect(billOccurrences(mixed, '2027-01-01', '2027-01-31', '2027-01-01')[0]?.status).toBe('Expected');
  });
});

describe('paycheckOccurrences', () => {
  const main = biweeklyPaycheck('p', '2026-01-17', 200000, { isPrimary: true });

  it('keeps the scheduled identity and shows the shifted date', () => {
    const data = emptyData({ paychecks: [main] });
    const occs = paycheckOccurrences(data, '2026-01-01', '2026-01-31', '2026-01-01');
    expect(occs.map((o) => [o.id, o.scheduledDate, o.date, o.movedFrom])).toEqual([
      ['paycheck:p:2026-01-03', '2026-01-03', '2026-01-02', '2026-01-03'],
      ['paycheck:p:2026-01-17', '2026-01-17', '2026-01-16', '2026-01-17'],
      ['paycheck:p:2026-01-31', '2026-01-31', '2026-01-30', '2026-01-31'],
    ]);
  });

  it('finds a shifted payday whose scheduled date is outside the window, and not the reverse', () => {
    const data = emptyData({ paychecks: [main] });
    expect(paycheckOccurrences(data, '2026-01-16', '2026-01-16', '2026-01-01').map((o) => o.id)).toEqual(['paycheck:p:2026-01-17']);
    expect(paycheckOccurrences(data, '2026-01-17', '2026-01-17', '2026-01-01')).toEqual([]);
  });

  it('shifts forward with the after rule, past the Monday holiday', () => {
    const data = emptyData({ paychecks: [{ ...main, holidayRule: 'after' }] });
    expect(paycheckOccurrences(data, '2026-01-17', '2026-01-20', '2026-01-01').map((o) => o.date)).toEqual(['2026-01-20']);
  });

  it('an unshifted payday has no movedFrom', () => {
    const data = emptyData({ paychecks: [biweeklyPaycheck('p', '2027-01-15')] });
    const [occ] = paycheckOccurrences(data, '2027-01-15', '2027-01-15', '2027-01-01');
    expect(occ?.date).toBe('2027-01-15');
    expect(occ?.movedFrom).toBeUndefined();
  });

  it('a received record carries the real amount and an override moves the date', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('p', '2027-01-15')],
      records: [
        record('paycheck', 'p', '2027-01-15', { status: 'received', actualAmountCents: 198765 }),
        record('paycheck', 'p', '2027-01-29', { overrideDate: '2027-02-02', overrideAmountCents: 150000 }),
      ],
    });
    const occs = paycheckOccurrences(data, '2027-01-15', '2027-02-05', '2027-02-01');
    expect(occs.map((o) => [o.date, o.amountCents, o.status])).toEqual([
      ['2027-01-15', 198765, 'Received'],
      ['2027-02-02', 150000, 'Expected'],
    ]);
    expect(occs[1]?.movedFrom).toBe('2027-01-29');
  });

  it('skipped paychecks are listed as Skipped', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('p', '2027-01-15')],
      records: [record('paycheck', 'p', '2027-01-15', { status: 'skipped' })],
    });
    expect(paycheckOccurrences(data, '2027-01-15', '2027-01-15', '2027-01-01')[0]?.status).toBe('Skipped');
  });

  it('irregular paychecks come only from manual records and are never shifted', () => {
    const irregular = {
      id: 'gig',
      name: 'Test gig',
      amountCents: 50000,
      schedule: { repeats: 'irregular' as const, anchor: '2027-01-02' },
      holidayRule: 'before' as const,
    };
    const data = emptyData({
      paychecks: [irregular],
      records: [
        record('paycheck', 'gig', '2027-01-02', { manual: true, status: 'received', actualAmountCents: 42000 }),
        record('paycheck', 'gig', '2027-01-09', { manual: true, overrideDate: '2027-01-12' }),
      ],
    });
    const occs = paycheckOccurrences(data, '2027-01-01', '2027-01-31', '2027-01-20');
    expect(occs.map((o) => [o.id, o.date, o.amountCents, o.status])).toEqual([
      ['paycheck:gig:2027-01-02', '2027-01-02', 42000, 'Received'],
      ['paycheck:gig:2027-01-09', '2027-01-12', 50000, 'Unconfirmed'],
    ]);
    expect(paycheckOccurrences(data, '2027-02-01', '2027-02-28', '2027-01-20')).toEqual([]);
  });

  it('restricts to one paycheck when asked', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('p', '2027-01-15'), biweeklyPaycheck('q', '2027-01-22')],
    });
    const only = paycheckOccurrences(data, '2027-01-01', '2027-01-31', '2027-01-01', 'q');
    expect(only.every((o) => o.templateId === 'q')).toBe(true);
    expect(only).toHaveLength(2);
  });

  it('a manual record that matches a generated date is not duplicated', () => {
    const data = emptyData({
      paychecks: [biweeklyPaycheck('p', '2027-01-15')],
      records: [record('paycheck', 'p', '2027-01-15', { manual: true, status: 'received' })],
    });
    expect(paycheckOccurrences(data, '2027-01-15', '2027-01-15', '2027-01-20')).toHaveLength(1);
  });
});

describe('isCleared and isOwed', () => {
  const all: OccurrenceStatus[] = ['Skipped', 'Paid', 'AutoMarked', 'Unconfirmed', 'EstimatedDate', 'Expected', 'Received'];

  it('cleared is Paid and AutoMarked only', () => {
    expect(all.filter(isCleared)).toEqual(['Paid', 'AutoMarked']);
  });

  it('owed is Expected, EstimatedDate and Unconfirmed only', () => {
    expect(all.filter(isOwed)).toEqual(['Unconfirmed', 'EstimatedDate', 'Expected']);
  });
});
