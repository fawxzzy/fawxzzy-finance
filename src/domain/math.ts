// Cycle math: left over, the groups shown on the Cycle screen, and the main number. Contract: DOMAIN-RULES section 6.
import { addDays, addMonthsClamped, compare, diffDays } from './dates';
import { cycleContainsDate, cycleContaining, primaryPaycheck } from './cycles';
import { scaleCents, sumCents } from './money';
import { billOccurrences, isOwed, paycheckOccurrences } from './occurrences';
import { firstStart, ruleOn } from './schedule';
import { spendBetween } from './spending';
import type { Bill, Cents, Cycle, FinanceData, IsoDate, Occurrence, OccurrenceStatus, Schedule } from './types';

/** How far back an Unconfirmed bill still rolls into the current cycle as overdue. */
export const OVERDUE_LOOKBACK_MONTHS = 12;

/** 30.44 days per month, as integer ratio 3044/100 to keep the arithmetic exact. */
const MONTH_DAYS_TIMES_100 = 3044;
const YEAR_DAYS = 365;

export const NOT_COUNTED_AGAIN = 'not counted again';
export const COVERED_BY_SAVINGS = 'covered by your savings';

export interface CycleLine {
  key: string;
  name: string;
  date?: IsoDate;
  /** Amount shown on the row. */
  amountCents: Cents;
  /** What the row adds to (or takes from) the math; 0 for skipped, card payments and covered bills. */
  countedCents: Cents;
  /** Marked paid or received with a real amount, as opposed to expected from the template. */
  confirmed: boolean;
  status?: OccurrenceStatus;
  note?: string;
  category?: string;
  /** Account the bill is paid from. */
  accountId?: string;
  templateId?: string;
  movedFrom?: IsoDate;
}

export interface AllowanceResult {
  enabled: boolean;
  perDayCents: Cents;
  days: number;
  totalCents: Cents;
  loggedCents: Cents;
  /** Allowance minus logged: positive is under the allowance, negative is over. Only when enabled. */
  underCents: Cents;
}

export interface CycleResult {
  cycle: Cycle;
  today: IsoDate;
  /** Groups, in screen order. Cleared rows (Paid + AutoMarked) are not in `due`. */
  paychecks: CycleLine[];
  overdue: CycleLine[];
  due: CycleLine[];
  setAsides: CycleLine[];
  reserves: CycleLine[];
  spending: CycleLine[];
  cleared: CycleLine[];
  allowance: AllowanceResult;
  moneyInCents: Cents;
  moneyInConfirmedCents: Cents;
  moneyInExpectedCents: Cents;
  /** Bills dated in the cycle, not overdue roll-ins. */
  billsCents: Cents;
  billsConfirmedCents: Cents;
  billsExpectedCents: Cents;
  overdueCents: Cents;
  setAsideCents: Cents;
  reserveCents: Cents;
  allowanceCents: Cents;
  loggedSpendingCents: Cents;
  /** A plan, not the cash in your account. */
  leftOverCents: Cents;
  /** Only when the allowance is off: left over minus what was logged. */
  leftAfterLoggedCents?: Cents;
}

export function isCardPayment(data: FinanceData, bill: Bill): boolean {
  if (bill.paysAccountId === undefined) return false;
  return data.accounts.some((account) => account.id === bill.paysAccountId && account.type === 'credit_card');
}

const savesFor = (rule: Schedule): boolean => rule.repeats === 'yearly' || rule.repeats === 'every_n_months';

export function isSaveForItBill(bill: Bill): boolean {
  return bill.saveForIt === true && savesFor(bill.schedule);
}

/** Save for it on `date`: the rule in force then (a changed schedule keeps its earlier rule for the past) saves for it. */
function savesForItOn(bill: Bill, date: IsoDate): boolean {
  return bill.saveForIt === true && savesFor(ruleOn(bill.schedule, date));
}

function billLine(data: FinanceData, bill: Bill, occurrence: Occurrence, savingsCover: boolean): CycleLine {
  const card = isCardPayment(data, bill);
  const covered = savingsCover && savesForItOn(bill, occurrence.scheduledDate);
  const skipped = occurrence.status === 'Skipped';
  const note = card ? NOT_COUNTED_AGAIN : covered ? COVERED_BY_SAVINGS : undefined;
  return {
    key: occurrence.id,
    name: bill.name,
    date: occurrence.date,
    amountCents: occurrence.amountCents,
    countedCents: skipped || card || covered ? 0 : occurrence.amountCents,
    confirmed: occurrence.status === 'Paid',
    status: occurrence.status,
    ...(note ? { note } : {}),
    ...(bill.category ? { category: bill.category } : {}),
    ...(bill.accountId ? { accountId: bill.accountId } : {}),
    templateId: bill.id,
    ...(occurrence.movedFrom ? { movedFrom: occurrence.movedFrom } : {}),
  };
}

/** `savingsCover` false counts save-for-it bills in full (day and week views have no reserve lines). */
export function billLines(data: FinanceData, occurrences: readonly Occurrence[], savingsCover = true): CycleLine[] {
  const byId = new Map(data.bills.map((bill) => [bill.id, bill]));
  const lines: CycleLine[] = [];
  for (const occurrence of occurrences) {
    const bill = byId.get(occurrence.templateId);
    if (bill) lines.push(billLine(data, bill, occurrence, savingsCover));
  }
  return lines;
}

/** Start of the window searched for overdue bills when `cycle` contains today. */
function overdueLookbackStart(cycle: Cycle): IsoDate {
  return addMonthsClamped(cycle.start, -OVERDUE_LOOKBACK_MONTHS);
}

function overdueOccurrences(data: FinanceData, cycle: Cycle, today: IsoDate): Occurrence[] {
  if (!cycleContainsDate(cycle, today)) return [];
  return billOccurrences(data, overdueLookbackStart(cycle), addDays(cycle.start, -1), today).filter(
    (occurrence) => occurrence.status === 'Unconfirmed',
  );
}

function reserveLines(data: FinanceData, cycle: Cycle): CycleLine[] {
  const days = diffDays(cycle.end, cycle.start);
  const lines: CycleLine[] = [];
  for (const bill of data.bills) {
    // The rule in force by the cycle's last day decides (cycles are [start, end)): a bill turned yearly saves from the
    // cycle its yearly date falls in, a yearly bill turned monthly stops saving there.
    const lastDay = addDays(cycle.end, -1);
    if (bill.paused || !savesForItOn(bill, lastDay)) continue;
    // A changed schedule's `start` is only the day it restarted: the reserve runs from the bill's own first start.
    const start = firstStart(bill.schedule);
    const end = bill.schedule.end;
    if (start !== undefined && compare(cycle.end, start) <= 0) continue;
    if (end !== undefined && compare(cycle.start, end) > 0) continue;
    const rule = ruleOn(bill.schedule, lastDay);
    const reserve =
      rule.repeats === 'yearly'
        ? scaleCents(bill.amountCents, days, YEAR_DAYS)
        : scaleCents(bill.amountCents, days * 100, MONTH_DAYS_TIMES_100 * Math.max(1, rule.everyMonths ?? 1));
    lines.push({
      key: `reserve:${bill.id}:${cycle.start}`,
      name: bill.name,
      amountCents: reserve,
      countedCents: reserve,
      confirmed: false,
      note: 'saving for it',
      templateId: bill.id,
    });
  }
  return lines;
}

function setAsideLines(data: FinanceData, cycle: Cycle, paychecks: readonly Occurrence[]): CycleLine[] {
  const primaryId = primaryPaycheck(data)?.id;
  const lines: CycleLine[] = [];
  for (const setAside of data.setAsides) {
    if (!setAside.enabled) continue;
    const base = {
      name: setAside.name,
      amountCents: setAside.amountCents,
      countedCents: setAside.amountCents,
      confirmed: false,
      templateId: setAside.id,
      ...(setAside.fromAccountId ? { accountId: setAside.fromAccountId } : {}),
    };
    const fromId = setAside.fromPaycheckId ?? primaryId;
    if (fromId === undefined) {
      // No paycheck to hang it on: once per cycle.
      lines.push({ ...base, key: `setaside:${setAside.id}:${cycle.start}`, date: cycle.start });
      continue;
    }
    for (const paycheck of paychecks) {
      if (paycheck.templateId !== fromId || paycheck.status === 'Skipped') continue;
      lines.push({ ...base, key: `setaside:${setAside.id}:${paycheck.scheduledDate}`, date: paycheck.date });
    }
  }
  return lines;
}

export function paycheckLines(data: FinanceData, occurrences: readonly Occurrence[]): CycleLine[] {
  const names = new Map(data.paychecks.map((paycheck) => [paycheck.id, paycheck.name]));
  return occurrences.map((occurrence) => ({
    key: occurrence.id,
    name: names.get(occurrence.templateId) ?? occurrence.templateId,
    date: occurrence.date,
    amountCents: occurrence.amountCents,
    countedCents: occurrence.status === 'Skipped' ? 0 : occurrence.amountCents,
    confirmed: occurrence.status === 'Received',
    status: occurrence.status,
    templateId: occurrence.templateId,
    ...(occurrence.movedFrom ? { movedFrom: occurrence.movedFrom } : {}),
  }));
}

export function computeCycle(data: FinanceData, cycle: Cycle, today: IsoDate): CycleResult {
  const last = addDays(cycle.end, -1);
  const paycheckOccs = paycheckOccurrences(data, cycle.start, last, today);
  const paychecks = paycheckLines(data, paycheckOccs);

  const inCycle = billLines(data, billOccurrences(data, cycle.start, last, today));
  const overdue = billLines(data, overdueOccurrences(data, cycle, today));
  const cleared = inCycle.filter((line) => line.status === 'Paid' || line.status === 'AutoMarked');
  const due = inCycle.filter((line) => !cleared.includes(line));
  const setAsides = setAsideLines(data, cycle, paycheckOccs);
  const reserves = reserveLines(data, cycle);

  const days = diffDays(cycle.end, cycle.start);
  const logged = spendBetween(data.spendLog, cycle.start, last);
  const spending: CycleLine[] = logged.map((entry) => ({
    key: `spend:${entry.id}`,
    name: entry.note ?? entry.category ?? 'Everyday spending',
    date: entry.date,
    amountCents: entry.amountCents,
    countedCents: 0,
    confirmed: true,
  }));
  const loggedSpendingCents = sumCents(logged.map((entry) => entry.amountCents));
  const { allowanceEnabled, allowanceCents } = data.settings;
  const allowanceTotal = allowanceEnabled ? allowanceCents * days : 0;

  const counted = (lines: readonly CycleLine[]): Cents => sumCents(lines.map((line) => line.countedCents));
  const countedWhere = (lines: readonly CycleLine[], confirmed: boolean): Cents =>
    counted(lines.filter((line) => line.confirmed === confirmed));

  const moneyInCents = counted(paychecks);
  const billLinesInCycle = [...due, ...cleared];
  const billsCents = counted(billLinesInCycle);
  const overdueCents = counted(overdue);
  const setAsideCents = counted(setAsides);
  const reserveCents = counted(reserves);
  const leftOverCents = moneyInCents - billsCents - overdueCents - setAsideCents - reserveCents - allowanceTotal;

  return {
    cycle,
    today,
    paychecks,
    overdue,
    due,
    setAsides,
    reserves,
    spending,
    cleared,
    allowance: {
      enabled: allowanceEnabled,
      perDayCents: allowanceCents,
      days,
      totalCents: allowanceTotal,
      loggedCents: loggedSpendingCents,
      underCents: allowanceEnabled ? allowanceTotal - loggedSpendingCents : 0,
    },
    moneyInCents,
    moneyInConfirmedCents: countedWhere(paychecks, true),
    moneyInExpectedCents: countedWhere(paychecks, false),
    billsCents,
    billsConfirmedCents: countedWhere(billLinesInCycle, true),
    billsExpectedCents: countedWhere(billLinesInCycle, false),
    overdueCents,
    setAsideCents,
    reserveCents,
    allowanceCents: allowanceTotal,
    loggedSpendingCents,
    leftOverCents,
    ...(allowanceEnabled ? {} : { leftAfterLoggedCents: leftOverCents - loggedSpendingCents }),
  };
}

export interface BillsDueByNextPay {
  /** The main number: bills due from today up to the next payday, plus everything overdue. */
  totalCents: Cents;
  /** Today's cycle; its `end` is the next payday (or the month end when there is no primary paycheck). */
  cycle: Cycle;
  lines: CycleLine[];
  overdueCents: Cents;
}

/**
 * "Bills due by next pay": every bill still owed (Expected, EstimatedDate, Unconfirmed) dated
 * before the next payday, overdue ones included. Card payments count 0.
 */
export function billsDueByNextPay(data: FinanceData, today: IsoDate): BillsDueByNextPay {
  const cycle = cycleContaining(data, today);
  const occurrences = billOccurrences(
    data,
    overdueLookbackStart(cycle),
    addDays(cycle.end, -1),
    today,
  ).filter((occurrence) => isOwed(occurrence.status));
  const lines = billLines(data, occurrences);
  const overdueCents = sumCents(
    lines.filter((line) => line.date !== undefined && compare(line.date, cycle.start) < 0).map((line) => line.countedCents),
  );
  return { totalCents: sumCents(lines.map((line) => line.countedCents)), cycle, lines, overdueCents };
}
