// Shared test data builders. Everything here is made up.
import { occurrenceId } from '../occurrences';
import type {
  Account,
  Bill,
  FinanceData,
  IsoDate,
  OccurrenceKind,
  OccurrenceRecord,
  Paycheck,
  SetAside,
  Settings,
} from '../types';

export const SETTINGS_OFF: Settings = {
  allowanceEnabled: false,
  allowanceCents: 0,
  reminderDaysBefore: 2,
  remindersEnabled: true,
};

export function emptyData(overrides: Partial<FinanceData> = {}): FinanceData {
  return {
    accounts: [],
    bills: [],
    paychecks: [],
    setAsides: [],
    records: [],
    settings: { ...SETTINGS_OFF },
    spendLog: [],
    ...overrides,
  };
}

/** A monthly bill due on the day of `anchor` (also its first due date). */
export function monthlyBill(id: string, anchor: IsoDate, amountCents: number, overrides: Partial<Bill> = {}): Bill {
  return {
    id,
    name: `Test ${id}`,
    amountCents,
    schedule: { repeats: 'monthly', anchor },
    ...overrides,
  };
}

export function oneTimeBill(id: string, date: IsoDate, amountCents: number, overrides: Partial<Bill> = {}): Bill {
  return { id, name: `Test ${id}`, amountCents, schedule: { repeats: 'one_time', anchor: date }, ...overrides };
}

export function biweeklyPaycheck(
  id: string,
  anchor: IsoDate,
  amountCents = 200000,
  overrides: Partial<Paycheck> = {},
): Paycheck {
  return {
    id,
    name: `Test ${id}`,
    amountCents,
    schedule: { repeats: 'biweekly', anchor },
    holidayRule: 'before',
    ...overrides,
  };
}

export function record(
  kind: OccurrenceKind,
  templateId: string,
  scheduledDate: IsoDate,
  overrides: Partial<OccurrenceRecord> = {},
): OccurrenceRecord {
  return {
    id: occurrenceId(kind, templateId, scheduledDate),
    kind,
    templateId,
    scheduledDate,
    status: null,
    ...overrides,
  };
}

export const checking: Account = { id: 'checking', nickname: 'Test Checking', type: 'checking' };
export const savings: Account = { id: 'savings', nickname: 'Test Savings', type: 'savings' };
export const visa: Account = { id: 'visa', nickname: 'Test Visa', type: 'credit_card' };

export const groceriesSetAside: SetAside = {
  id: 'groceries',
  name: 'Test Groceries',
  amountCents: 20000,
  enabled: true,
  toAccountId: 'savings',
};

/**
 * The spec's worked example: biweekly Friday paycheck from 2027-01-15, rent, car, an estimated-date phone,
 * a streaming bill charged to a credit card and a $200 set-aside. Cycle 2027-01-15 to 2027-01-28 leaves $475.
 */
export function goldenData(overrides: Partial<FinanceData> = {}): FinanceData {
  return emptyData({
    accounts: [checking, savings, visa],
    paychecks: [biweeklyPaycheck('main', '2027-01-15', 200000, { isPrimary: true, depositAccountId: 'checking' })],
    bills: [
      monthlyBill('rent', '2027-01-17', 90000, { category: 'Housing', accountId: 'checking' }),
      monthlyBill('car', '2027-01-20', 35000, { category: 'Car', accountId: 'checking' }),
      monthlyBill('phone', '2027-01-22', 6000, { category: 'Utilities', accountId: 'checking', dateIsEstimate: true }),
      monthlyBill('streaming', '2027-01-25', 1500, { category: 'Subscriptions', accountId: 'visa' }),
    ],
    setAsides: [groceriesSetAside],
    ...overrides,
  });
}

export const GOLDEN_TODAY = '2027-01-15';
