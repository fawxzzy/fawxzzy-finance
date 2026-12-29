// Reminders: phone alerts a set number of days before a bill is due. Contract: DOMAIN-RULES section 10.
import { addDays } from './dates';
import { billOccurrences, isOwed } from './occurrences';
import type { Cents, FinanceData, IsoDate } from './types';

export const DEFAULT_REMINDER_DAYS = 2;
export const MAX_REMINDER_DAYS = 14;

export interface Reminder {
  /** Dedupe key: occurrence identity + days before. */
  key: string;
  occurrenceId: string;
  billId: string;
  name: string;
  date: IsoDate;
  amountCents: Cents;
  daysBefore: number;
}

export function clampReminderDays(days: number | undefined): number {
  if (days === undefined || !Number.isFinite(days)) return DEFAULT_REMINDER_DAYS;
  return Math.min(MAX_REMINDER_DAYS, Math.max(0, Math.trunc(days)));
}

export function reminderKey(occurrenceId: string, daysBefore: number): string {
  return `${occurrenceId}:${daysBefore}`;
}

/**
 * Reminders due today: every unpaid, non-skipped, non-paused bill occurrence dated `daysBefore` days
 * from today. Paid, auto-marked and skipped occurrences are never reminded.
 */
export function dueReminders(data: FinanceData, today: IsoDate): Reminder[] {
  if (!data.settings.remindersEnabled) return [];
  const daysBefore = clampReminderDays(data.settings.reminderDaysBefore);
  const target = addDays(today, daysBefore);
  const names = new Map(data.bills.map((bill) => [bill.id, bill.name]));
  return billOccurrences(data, target, target, today)
    .filter((occurrence) => isOwed(occurrence.status))
    .map((occurrence) => ({
      key: reminderKey(occurrence.id, daysBefore),
      occurrenceId: occurrence.id,
      billId: occurrence.templateId,
      name: names.get(occurrence.templateId) ?? occurrence.templateId,
      date: occurrence.date,
      amountCents: occurrence.amountCents,
      daysBefore,
    }));
}

/** Drops reminders whose key was already sent. */
export function withoutSent(reminders: readonly Reminder[], sentKeys: Iterable<string>): Reminder[] {
  const sent = new Set(sentKeys);
  return reminders.filter((reminder) => !sent.has(reminder.key));
}

/** Reminders to send now: due today and not yet sent. */
export function pendingReminders(data: FinanceData, today: IsoDate, sentKeys: Iterable<string>): Reminder[] {
  return withoutSent(dueReminders(data, today), sentKeys);
}
