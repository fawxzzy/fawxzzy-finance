// Deterministic, obviously made-up sample data for tests and the test mode. Every name starts with
// "Sample" and every amount is round. Nothing here is real. Dates are relative to the `today` passed in.
import { cycleContaining } from './cycles';
import { addDays, addMonthsClamped, parseIso, startOfMonth, weekday } from './dates';
import { isBankHoliday } from './holidays';
import { billOccurrences, paycheckOccurrences } from './occurrences';
import type { Account, Bill, FinanceData, IsoDate, OccurrenceRecord, Paycheck, SetAside } from './types';

export type SamplePreset = 'basic' | 'busy' | 'three-paycheck-month' | 'overdue' | 'cards-and-loans';

export const SAMPLE_PRESETS: readonly SamplePreset[] = [
  'basic',
  'busy',
  'three-paycheck-month',
  'overdue',
  'cards-and-loans',
];

const HISTORY_DAYS = 90;
const FRIDAY = 5;

function mostRecentFriday(date: IsoDate): IsoDate {
  return addDays(date, -((weekday(date) - FRIDAY + 7) % 7));
}

/**
 * A Friday biweekly anchor whose month holds three paydays (needs day 1 to 3 of a 30 or 31 day month),
 * with none of the three on a bank holiday. Searches from the month of `today` forward.
 */
function threePaycheckAnchor(today: IsoDate): IsoDate {
  const candidates = Array.from({ length: 60 }, (_, ahead) => {
    const month = addMonthsClamped(startOfMonth(today), ahead, 1);
    return addDays(month, (FRIDAY - weekday(month) + 7) % 7);
  });
  const fits = (firstFriday: IsoDate): boolean => {
    const third = addDays(firstFriday, 28);
    const sameMonth = parseIso(third).month === parseIso(firstFriday).month;
    return sameMonth && ![0, 14, 28].some((offset) => isBankHoliday(addDays(firstFriday, offset)));
  };
  return candidates.find(fits) ?? mostRecentFriday(today);
}

function accounts(today: IsoDate): Account[] {
  return [
    { id: 'sample-checking', nickname: 'Sample Checking', type: 'checking', balanceCents: 250000, balanceAsOf: addDays(today, -3) },
    { id: 'sample-savings', nickname: 'Sample Savings', type: 'savings', balanceCents: 120000, balanceAsOf: addDays(today, -3) },
    { id: 'sample-groceries', nickname: 'Sample Groceries Fund', type: 'savings', balanceCents: 30000, balanceAsOf: addDays(today, -3) },
  ];
}

function baseBills(historyStart: IsoDate): Bill[] {
  const monthly = (id: string, name: string, amountCents: number, day: number, extra: Partial<Bill> = {}): Bill => ({
    id,
    name,
    amountCents,
    schedule: { repeats: 'monthly', anchor: historyStart, dayOfMonth: day, start: historyStart },
    category: 'Housing',
    accountId: 'sample-checking',
    ...extra,
  });
  return [
    monthly('sample-rent', 'Sample Rent', 90000, 17),
    monthly('sample-car', 'Sample Car Payment', 35000, 20, { category: 'Car' }),
    monthly('sample-phone', 'Sample Phone', 6000, 22, { category: 'Utilities', dateIsEstimate: true }),
    monthly('sample-streaming', 'Sample Streaming', 1500, 25, { category: 'Subscriptions' }),
  ];
}

function basePaycheck(anchor: IsoDate): Paycheck {
  return {
    id: 'sample-paycheck',
    name: 'Sample Paycheck',
    amountCents: 200000,
    schedule: { repeats: 'biweekly', anchor },
    holidayRule: 'before',
    isPrimary: true,
    depositAccountId: 'sample-checking',
  };
}

const groceriesSetAside: SetAside = {
  id: 'sample-groceries-setaside',
  name: 'Sample Groceries',
  amountCents: 20000,
  enabled: true,
  fromAccountId: 'sample-checking',
  toAccountId: 'sample-groceries',
};

function emptyData(today: IsoDate, anchor: IsoDate): FinanceData {
  return {
    accounts: accounts(today),
    bills: baseBills(addDays(today, -HISTORY_DAYS)),
    paychecks: [basePaycheck(anchor)],
    setAsides: [groceriesSetAside],
    records: [],
    settings: {
      allowanceEnabled: false,
      allowanceCents: 0,
      reminderDaysBefore: 2,
      remindersEnabled: true,
      savingsTargetCents: 20000,
    },
    spendLog: [],
  };
}

/** Marks every bill and paycheck dated in the past 90 days as paid or received, except auto-mark bills. */
function withHistory(data: FinanceData, today: IsoDate): FinanceData {
  const from = addDays(today, -HISTORY_DAYS);
  const to = addDays(today, -1);
  const records: OccurrenceRecord[] = [...data.records];
  for (const occurrence of billOccurrences(data, from, to, today)) {
    if (data.bills.find((bill) => bill.id === occurrence.templateId)?.autoMarkPaid) continue;
    records.push({
      id: occurrence.id,
      kind: 'bill',
      templateId: occurrence.templateId,
      scheduledDate: occurrence.scheduledDate,
      status: 'paid',
    });
  }
  for (const occurrence of paycheckOccurrences(data, from, to, today)) {
    records.push({
      id: occurrence.id,
      kind: 'paycheck',
      templateId: occurrence.templateId,
      scheduledDate: occurrence.scheduledDate,
      status: 'received',
    });
  }
  return { ...data, records };
}

function busy(data: FinanceData, today: IsoDate): FinanceData {
  const historyStart = addDays(today, -HISTORY_DAYS);
  const extra: Bill[] = [
    {
      id: 'sample-electric',
      name: 'Sample Electric',
      amountCents: 12000,
      schedule: { repeats: 'monthly', anchor: historyStart, dayOfMonth: 12, start: historyStart },
      category: 'Utilities',
      accountId: 'sample-checking',
      dateIsEstimate: true,
    },
    {
      id: 'sample-insurance',
      name: 'Sample Insurance',
      amountCents: 21000,
      schedule: { repeats: 'every_n_months', anchor: historyStart, dayOfMonth: 28, everyMonths: 3, start: historyStart },
      category: 'Car',
      accountId: 'sample-checking',
    },
    {
      id: 'sample-gym',
      name: 'Sample Gym Fee',
      amountCents: 12000,
      schedule: { repeats: 'yearly', anchor: addMonthsClamped(today, 3, 12) },
      category: 'Subscriptions',
      accountId: 'sample-checking',
      saveForIt: true,
    },
    {
      id: 'sample-registration',
      name: 'Sample Registration',
      amountCents: 8500,
      schedule: { repeats: 'one_time', anchor: addDays(today, 10) },
      category: 'Car',
      accountId: 'sample-checking',
    },
    {
      id: 'sample-autopay',
      name: 'Sample Autopay Cloud Storage',
      amountCents: 300,
      schedule: { repeats: 'monthly', anchor: historyStart, dayOfMonth: 3, start: historyStart },
      category: 'Subscriptions',
      accountId: 'sample-checking',
      autoMarkPaid: true,
    },
    {
      id: 'sample-magazine',
      name: 'Sample Magazine',
      amountCents: 1000,
      schedule: { repeats: 'monthly', anchor: historyStart, dayOfMonth: 9, start: historyStart },
      category: 'Subscriptions',
      paused: true,
      pausedReason: 'cancelled',
    },
  ];
  return {
    ...data,
    bills: [...data.bills, ...extra],
    paychecks: [
      ...data.paychecks,
      {
        id: 'sample-side-gig',
        name: 'Sample Side Gig',
        amountCents: 40000,
        schedule: { repeats: 'monthly', anchor: historyStart, dayOfMonth: 15, start: historyStart },
        holidayRule: 'after',
        depositAccountId: 'sample-checking',
      },
    ],
    setAsides: [
      ...data.setAsides,
      {
        id: 'sample-savings-setaside',
        name: 'Sample Savings Transfer',
        amountCents: 5000,
        enabled: true,
        toAccountId: 'sample-savings',
      },
    ],
    settings: { ...data.settings, allowanceEnabled: true, allowanceCents: 3000 },
    spendLog: [
      { id: 'sample-spend-1', date: addDays(today, -4), amountCents: 4200, note: 'Sample groceries' },
      { id: 'sample-spend-2', date: addDays(today, -2), amountCents: 2500, note: 'Sample gas' },
      { id: 'sample-spend-3', date: addDays(today, -1), amountCents: 1800 },
    ],
  };
}

function overdue(data: FinanceData, today: IsoDate): FinanceData {
  const cycleStart = cycleContaining(data, today).start;
  const lateBill = (id: string, name: string, amountCents: number, daysBeforeCycle: number): Bill => ({
    id,
    name,
    amountCents,
    schedule: { repeats: 'one_time', anchor: addDays(cycleStart, -daysBeforeCycle) },
    category: 'Other',
    accountId: 'sample-checking',
  });
  return {
    ...data,
    bills: [
      ...data.bills,
      lateBill('sample-late-dentist', 'Sample Dentist Bill', 7500, 3),
      lateBill('sample-late-fine', 'Sample Library Fine', 4000, 9),
    ],
  };
}

function cardsAndLoans(data: FinanceData, today: IsoDate): FinanceData {
  const historyStart = addDays(today, -HISTORY_DAYS);
  const monthly = (id: string, name: string, amountCents: number, day: number, extra: Partial<Bill>): Bill => ({
    id,
    name,
    amountCents,
    schedule: { repeats: 'monthly', anchor: historyStart, dayOfMonth: day, start: historyStart },
    accountId: 'sample-checking',
    ...extra,
  });
  return {
    ...data,
    accounts: [
      ...data.accounts,
      { id: 'sample-visa', nickname: 'Sample Visa', type: 'credit_card', last4: '0000', balanceCents: 80000, balanceAsOf: addDays(today, -5) },
      { id: 'sample-car-loan', nickname: 'Sample Car Loan', type: 'loan', balanceCents: 1500000, balanceAsOf: addDays(today, -45) },
      { id: 'sample-student-loan', nickname: 'Sample Student Loan', type: 'loan', balanceCents: 900000, balanceAsOf: addDays(today, -2) },
    ],
    bills: [
      // The base streaming bill is charged to the card, so it counts once and the card payment counts 0.
      ...data.bills.map((bill) => (bill.id === 'sample-streaming' ? { ...bill, accountId: 'sample-visa' } : bill)),
      monthly('sample-visa-payment', 'Sample Visa Payment', 15000, 15, {
        category: 'Loans',
        paysAccountId: 'sample-visa',
      }),
      monthly('sample-car-loan-payment', 'Sample Car Loan Payment', 40000, 5, {
        category: 'Loans',
        paysAccountId: 'sample-car-loan',
        apr: 6.5,
      }),
      monthly('sample-student-loan-payment', 'Sample Student Loan Payment', 25000, 10, {
        category: 'Loans',
        paysAccountId: 'sample-student-loan',
        apr: 4.5,
      }),
    ],
  };
}

/** Deterministic sample data. Same `today` and preset always give the same result. */
export function makeSampleData(today: IsoDate, preset: SamplePreset = 'basic'): FinanceData {
  const anchor = preset === 'three-paycheck-month' ? threePaycheckAnchor(today) : mostRecentFriday(today);
  const base = emptyData(today, anchor);
  switch (preset) {
    case 'busy':
      return withHistory(busy(base, today), today);
    case 'overdue':
      return overdue(withHistory(base, today), today);
    case 'cards-and-loans':
      return withHistory(cardsAndLoans(base, today), today);
    default:
      return withHistory(base, today);
  }
}

