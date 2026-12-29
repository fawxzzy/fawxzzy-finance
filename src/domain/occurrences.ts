// Occurrences: dated instances generated from bills and paychecks, merged with stored records.
// Contract: DOMAIN-RULES section 4.
import { addDays, compare } from './dates';
import { shiftPayday } from './holidays';
import { occurrencesBetween, paycheckScheduledDates } from './schedule';
import type {
  Bill,
  BillStatus,
  Cents,
  FinanceData,
  IsoDate,
  Occurrence,
  OccurrenceKind,
  OccurrenceRecord,
  Paycheck,
  PaycheckStatus,
} from './types';

/** Holiday shifts and overrides can move an occurrence a few days; look this far around the window. */
const PAYDAY_SHIFT_PAD_DAYS = 7;

export function occurrenceId(kind: OccurrenceKind, templateId: string, scheduledDate: IsoDate): string {
  return `${kind}:${templateId}:${scheduledDate}`;
}

function recordsByTemplate(records: readonly OccurrenceRecord[], kind: OccurrenceKind): Map<string, OccurrenceRecord[]> {
  const byTemplate = new Map<string, OccurrenceRecord[]>();
  for (const record of records) {
    if (record.kind !== kind) continue;
    const list = byTemplate.get(record.templateId) ?? [];
    list.push(record);
    byTemplate.set(record.templateId, list);
  }
  return byTemplate;
}

export function billStatus(bill: Bill, record: OccurrenceRecord | undefined, date: IsoDate, today: IsoDate): BillStatus {
  if (record?.status === 'skipped') return 'Skipped';
  if (record?.status === 'paid') return 'Paid';
  const passed = compare(date, today) < 0;
  if (bill.autoMarkPaid && passed) return 'AutoMarked';
  if (passed) return 'Unconfirmed';
  return bill.dateIsEstimate ? 'EstimatedDate' : 'Expected';
}

export function paycheckStatus(record: OccurrenceRecord | undefined, date: IsoDate, today: IsoDate): PaycheckStatus {
  if (record?.status === 'skipped') return 'Skipped';
  if (record?.status === 'received') return 'Received';
  return compare(date, today) < 0 ? 'Unconfirmed' : 'Expected';
}

/** Actual amount when paid or received, else the one-off override, else the template amount. */
export function effectiveAmount(templateCents: Cents, record: OccurrenceRecord | undefined, confirmed: boolean): Cents {
  if (confirmed && record?.actualAmountCents !== undefined) return record.actualAmountCents;
  return record?.overrideAmountCents ?? templateCents;
}

function scheduledCandidates(
  dates: (from: IsoDate, to: IsoDate) => IsoDate[],
  from: IsoDate,
  to: IsoDate,
  records: readonly OccurrenceRecord[],
  pad: number,
): Set<IsoDate> {
  const candidates = new Set(dates(addDays(from, -pad), addDays(to, pad)));
  for (const record of records) {
    const moved = record.overrideDate;
    if (moved !== undefined && compare(moved, from) >= 0 && compare(moved, to) <= 0) {
      if (dates(record.scheduledDate, record.scheduledDate).length > 0) candidates.add(record.scheduledDate);
    }
  }
  return candidates;
}

function sortOccurrences(list: Occurrence[]): Occurrence[] {
  return list.sort((a, b) => compare(a.date, b.date) || compare(a.id, b.id));
}

/** Bill occurrences whose effective date falls in `[from, to]`. Paused bills generate none. */
export function billOccurrences(data: FinanceData, from: IsoDate, to: IsoDate, today: IsoDate): Occurrence[] {
  const byTemplate = recordsByTemplate(data.records, 'bill');
  const result: Occurrence[] = [];
  for (const bill of data.bills) {
    if (bill.paused) continue;
    // A bill does not exist before its start (or, without one, its first due date).
    const schedule = { ...bill.schedule, start: bill.schedule.start ?? bill.schedule.anchor };
    const records = byTemplate.get(bill.id) ?? [];
    const byId = new Map(records.map((record) => [record.id, record]));
    const datesFn = (a: IsoDate, b: IsoDate): IsoDate[] => occurrencesBetween(schedule, a, b);
    for (const scheduledDate of scheduledCandidates(datesFn, from, to, records, 0)) {
      const id = occurrenceId('bill', bill.id, scheduledDate);
      const record = byId.get(id);
      const date = record?.overrideDate ?? scheduledDate;
      if (compare(date, from) < 0 || compare(date, to) > 0) continue;
      const status = billStatus(bill, record, date, today);
      result.push({
        id,
        kind: 'bill',
        templateId: bill.id,
        scheduledDate,
        date,
        amountCents: effectiveAmount(bill.amountCents, record, status === 'Paid'),
        status,
        ...(date !== scheduledDate ? { movedFrom: scheduledDate } : {}),
      });
    }
  }
  return sortOccurrences(result);
}

function paycheckOccurrencesFor(
  paycheck: Paycheck,
  records: readonly OccurrenceRecord[],
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
): Occurrence[] {
  const byId = new Map(records.map((record) => [record.id, record]));
  const datesFn = (a: IsoDate, b: IsoDate): IsoDate[] => paycheckScheduledDates(paycheck, a, b);
  const scheduled = scheduledCandidates(datesFn, from, to, records, PAYDAY_SHIFT_PAD_DAYS);
  const result: Occurrence[] = [];
  const build = (scheduledDate: IsoDate, date: IsoDate): void => {
    if (compare(date, from) < 0 || compare(date, to) > 0) return;
    const id = occurrenceId('paycheck', paycheck.id, scheduledDate);
    const record = byId.get(id);
    const status = paycheckStatus(record, date, today);
    result.push({
      id,
      kind: 'paycheck',
      templateId: paycheck.id,
      scheduledDate,
      date,
      amountCents: effectiveAmount(paycheck.amountCents, record, status === 'Received'),
      status,
      ...(date !== scheduledDate ? { movedFrom: scheduledDate } : {}),
    });
  };
  for (const scheduledDate of scheduled) {
    const record = byId.get(occurrenceId('paycheck', paycheck.id, scheduledDate));
    build(scheduledDate, record?.overrideDate ?? shiftPayday(scheduledDate, paycheck.holidayRule));
  }
  for (const record of records) {
    // Manual records (irregular paychecks) have no generated twin and are never holiday-shifted.
    if (record.manual && !scheduled.has(record.scheduledDate)) {
      build(record.scheduledDate, record.overrideDate ?? record.scheduledDate);
    }
  }
  return result;
}

/** Paycheck occurrences (holiday-shifted, manual irregular ones included) with effective date in `[from, to]`. */
export function paycheckOccurrences(
  data: FinanceData,
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  onlyPaycheckId?: string,
): Occurrence[] {
  const byTemplate = recordsByTemplate(data.records, 'paycheck');
  const result: Occurrence[] = [];
  for (const paycheck of data.paychecks) {
    if (onlyPaycheckId !== undefined && paycheck.id !== onlyPaycheckId) continue;
    result.push(...paycheckOccurrencesFor(paycheck, byTemplate.get(paycheck.id) ?? [], from, to, today));
  }
  return sortOccurrences(result);
}

export function isCleared(status: Occurrence['status']): boolean {
  return status === 'Paid' || status === 'AutoMarked';
}

/** Unpaid and still counted as owed. */
export function isOwed(status: Occurrence['status']): boolean {
  return status === 'Expected' || status === 'EstimatedDate' || status === 'Unconfirmed';
}
