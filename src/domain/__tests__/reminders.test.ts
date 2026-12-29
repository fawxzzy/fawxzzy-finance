import { describe, expect, it } from 'vitest';
import {
  clampReminderDays,
  DEFAULT_REMINDER_DAYS,
  dueReminders,
  MAX_REMINDER_DAYS,
  pendingReminders,
  reminderKey,
  withoutSent,
} from '../reminders';
import type { FinanceData } from '../types';
import { goldenData, monthlyBill, record } from './fixtures';

const withDays = (data: FinanceData, reminderDaysBefore: number, remindersEnabled = true): FinanceData => ({
  ...data,
  settings: { ...data.settings, reminderDaysBefore, remindersEnabled },
});

describe('clampReminderDays', () => {
  it('keeps 0 to 14, truncates, and defaults when not a number', () => {
    expect([0, 2, 14].map(clampReminderDays)).toEqual([0, 2, 14]);
    expect(clampReminderDays(2.9)).toBe(2);
    expect(clampReminderDays(-3)).toBe(0);
    expect(clampReminderDays(99)).toBe(MAX_REMINDER_DAYS);
    expect(clampReminderDays(Number.NaN)).toBe(DEFAULT_REMINDER_DAYS);
    expect(clampReminderDays(Number.POSITIVE_INFINITY)).toBe(DEFAULT_REMINDER_DAYS);
    expect(clampReminderDays(undefined)).toBe(DEFAULT_REMINDER_DAYS);
  });
});

describe('dueReminders', () => {
  it('a bill due in exactly N days is reminded today, with its identity key', () => {
    expect(dueReminders(goldenData(), '2027-01-15')).toEqual([
      {
        key: 'bill:rent:2027-01-17:2',
        occurrenceId: 'bill:rent:2027-01-17',
        billId: 'rent',
        name: 'Test rent',
        date: '2027-01-17',
        amountCents: 90000,
        daysBefore: 2,
      },
    ]);
  });

  it('no reminder the day before or after the lead day', () => {
    expect(dueReminders(goldenData(), '2027-01-14')).toEqual([]);
    expect(dueReminders(goldenData(), '2027-01-16')).toEqual([]);
  });

  it('includes estimated-date bills', () => {
    expect(dueReminders(goldenData(), '2027-01-20').map((r) => r.billId)).toEqual(['phone']);
  });

  it('uses the configured days, clamped', () => {
    expect(dueReminders(withDays(goldenData(), 5), '2027-01-12').map((r) => [r.billId, r.daysBefore])).toEqual([['rent', 5]]);
    expect(dueReminders(withDays(goldenData(), 0), '2027-01-17').map((r) => [r.billId, r.daysBefore])).toEqual([['rent', 0]]);
    expect(dueReminders(withDays(goldenData(), 40), '2027-01-03').map((r) => [r.billId, r.daysBefore])).toEqual([['rent', 14]]);
    expect(dueReminders(withDays(goldenData(), Number.NaN), '2027-01-15').map((r) => r.daysBefore)).toEqual([2]);
  });

  it('is off when reminders are disabled', () => {
    expect(dueReminders(withDays(goldenData(), 2, false), '2027-01-15')).toEqual([]);
  });

  it('skips paid, skipped and paused bills', () => {
    const paid = goldenData({ records: [record('bill', 'rent', '2027-01-17', { status: 'paid' })] });
    expect(dueReminders(paid, '2027-01-15')).toEqual([]);
    const skipped = goldenData({ records: [record('bill', 'rent', '2027-01-17', { status: 'skipped' })] });
    expect(dueReminders(skipped, '2027-01-15')).toEqual([]);
    const base = goldenData();
    const paused = goldenData({ bills: base.bills.map((bill) => (bill.id === 'rent' ? { ...bill, paused: true } : bill)) });
    expect(dueReminders(paused, '2027-01-15')).toEqual([]);
  });

  it('follows an overridden date and amount', () => {
    const data = goldenData({
      records: [record('bill', 'rent', '2027-01-17', { overrideDate: '2027-01-19', overrideAmountCents: 85000 })],
    });
    expect(dueReminders(data, '2027-01-15')).toEqual([]);
    expect(dueReminders(data, '2027-01-17')[0]).toMatchObject({ billId: 'rent', date: '2027-01-19', amountCents: 85000 });
  });

  it('lists several bills due the same day', () => {
    const data = goldenData({ bills: [monthlyBill('a', '2027-01-17', 100), monthlyBill('b', '2027-01-17', 200)] });
    expect(dueReminders(data, '2027-01-15').map((r) => r.billId)).toEqual(['a', 'b']);
  });
});

describe('dedupe', () => {
  const key = 'bill:rent:2027-01-17:2';

  it('reminderKey is occurrence identity plus days before', () => {
    expect(reminderKey('bill:rent:2027-01-17', 2)).toBe(key);
    expect(reminderKey('bill:rent:2027-01-17', 3)).not.toBe(key);
  });

  it('drops reminders whose key was already sent', () => {
    const due = dueReminders(goldenData(), '2027-01-15');
    expect(withoutSent(due, [])).toEqual(due);
    expect(withoutSent(due, [key])).toEqual([]);
    expect(withoutSent(due, new Set(['something:else']))).toEqual(due);
  });

  it('pending reminders are due and unsent; the same run twice sends once', () => {
    const data = goldenData();
    const first = pendingReminders(data, '2027-01-15', []);
    expect(first).toHaveLength(1);
    const sent = new Set(first.map((reminder) => reminder.key));
    expect(pendingReminders(data, '2027-01-15', sent)).toEqual([]);
  });

  it('changing the lead time makes a new key, so it is sent again', () => {
    const sent = [key];
    const longer = withDays(goldenData(), 3);
    expect(pendingReminders(longer, '2027-01-14', sent).map((r) => r.key)).toEqual(['bill:rent:2027-01-17:3']);
  });
});
