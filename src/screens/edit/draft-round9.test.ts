// Review round 9: the four follow-ups of PR 26 round 8, and the state table that sweeps their class. Every item is fake.
import { describe, expect, it } from 'vitest';
import {
  addDays,
  billOccurrences,
  compare,
  makeSampleData,
  paycheckOccurrences,
  validateSchedule,
  jsonbTextLength,
  MAX_SCHEDULE_BYTES,
  type Bill,
  type ContractInterval,
  type FinanceData,
  type Paycheck,
  type Schedule,
} from '../../domain';
import { buildItems, nextText } from '../bills/model';
import {
  BILL_REPEATS,
  PAYCHECK_REPEATS,
  allProblems,
  draftFromBill,
  draftFromPaycheck,
  planSave,
  stepProblems,
  withAnchor,
  withBillType,
  withRepeats,
  type Draft,
} from './draft';

// Monday. Thu Sep 17 2026 is long past; Feb 11 2027 is ahead.
const TODAY = '2027-01-18';
const data = (): FinanceData => makeSampleData(TODAY, 'busy');

const billOf = (id: string, schedule: Schedule, billType: Bill['billType'] = 'fixed'): Bill => ({ id, name: `Fake ${id}`, amountCents: 3000, billType, schedule: schedule as Bill['schedule'] });
const billData = (b: Bill): FinanceData => ({ ...data(), bills: [b], records: [] });
const paycheckOf = (id: string, schedule: Schedule, contractInterval?: ContractInterval): Paycheck => {
  const p: Paycheck = { ...(data().paychecks[0] as Paycheck), id, schedule: schedule as Paycheck['schedule'], holidayRule: 'before' };
  delete p.contractInterval;
  return contractInterval ? { ...p, contractInterval } : p;
};
const paycheckData = (p: Paycheck): FinanceData => ({ ...data(), paychecks: [p], setAsides: [], records: [] });
const dates = (d: FinanceData, kind: 'bill' | 'paycheck', from: string, to: string): string[] =>
  (kind === 'bill' ? billOccurrences(d, from, to, TODAY) : paycheckOccurrences(d, from, to, TODAY)).map((o) => o.scheduledDate);
const savedBillDates = (d: FinanceData, draft: Draft, from: string, to: string): string[] => {
  const saved = planSave(draft, d, () => 'x').bill as Bill;
  return dates({ ...d, bills: [saved] }, 'bill', from, to);
};

const ENDED_MONTHLY: Schedule = { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2026-11-30' };

describe('round 9, follow-up 1: an irregular item with an empty date is still checked', () => {
  const weekly = paycheckOf('pay-fake-r9a', { repeats: 'weekly', anchor: '2026-08-21', start: '2026-08-21' });

  it('an emptied date on the way to irregular is refused on the repeat step, when editing and when adding', () => {
    const editing = { ...withAnchor(draftFromPaycheck(weekly, paycheckData(weekly), TODAY), ''), repeats: 'irregular' } as Draft;
    expect(stepProblems(editing, 'repeats')).toEqual(['Choose another repeat to set a date for it (Irregular has no date step).']);
    expect(allProblems(editing, false).map((p) => p.step)).toEqual(['repeats']);
    const adding = { ...editing, base: null, id: '' } as Draft;
    expect(allProblems(adding, true).map((p) => p.step)).toEqual(['repeats']);
  });

  it('the whole schedule a save stores is validated for irregular too (too many changes is refused, not saved)', () => {
    // A weekly schedule changed many times, just under the database limit: one more restart would outgrow it.
    let schedule: Schedule = { repeats: 'weekly', anchor: '2020-01-06', start: '2020-01-06' };
    for (let i = 1; jsonbTextLength(schedule) < MAX_SCHEDULE_BYTES - 120; i += 1) {
      const day = addDays('2020-01-06', i * 7);
      schedule = { repeats: 'weekly', anchor: day, start: day, previous: { ...schedule, end: addDays(day, -1) } };
    }
    expect(validateSchedule(schedule)).toEqual([]);
    const heavy = paycheckOf('pay-fake-r9b', schedule);
    const draft = { ...draftFromPaycheck(heavy, paycheckData(heavy), TODAY), repeats: 'irregular' } as Draft;
    expect(stepProblems(draft, 'repeats')).toEqual(['This has been changed too many times to save another change. Add it again as a new item instead.']);
  });
});

describe('round 9, follow-up 2: a date the person typed is never put back by toggling the repeat', () => {
  const once = billOf('bill-fake-r9once', { repeats: 'one_time', anchor: '2026-09-17' });

  it('a one-time bill: typed today, made weekly, made one-time again keeps today', () => {
    const d = billData(once);
    const typed = withAnchor(draftFromBill(once, d, TODAY), TODAY);
    const back = withRepeats(withRepeats(typed, 'weekly'), 'one_time');
    expect(back.anchor).toBe(TODAY);
    // The date the form put there itself is still taken back (nothing is lost by looking).
    const looked = withRepeats(withRepeats(draftFromBill(once, d, TODAY), 'weekly'), 'one_time');
    expect(looked.anchor).toBe('2026-09-17');
    expect(planSave(looked, d, () => 'x').bill?.schedule).toStrictEqual(once.schedule);
  });

  it('an irregular paycheck: typed today, made weekly, made irregular again keeps today', () => {
    const p = paycheckOf('pay-fake-r9irr', { repeats: 'irregular', anchor: '2026-09-17' });
    const typed = withAnchor(draftFromPaycheck(p, paycheckData(p), TODAY), TODAY);
    expect(withRepeats(withRepeats(typed, 'weekly'), 'irregular').anchor).toBe(TODAY);
  });

  it('an ended monthly bill: typed today, made weekly, made monthly again keeps today', () => {
    const b = billOf('bill-fake-r9end', ENDED_MONTHLY, 'fixed_term');
    const typed = withAnchor(draftFromBill(b, billData(b), TODAY), TODAY);
    expect(withRepeats(withRepeats(typed, 'weekly'), 'monthly').anchor).toBe(TODAY);
  });
});

describe('round 9, follow-up 3: an ended item made to repeat another way does not keep its old weekday', () => {
  const ended = billOf('bill-fake-r9w', ENDED_MONTHLY, 'fixed_term');

  it('an ended monthly bill (first date a Thursday) made weekly starts on today, a Monday, and keeps its past', () => {
    const d = billData(ended);
    const draft = { ...withRepeats(draftFromBill(ended, d, TODAY), 'weekly'), billType: 'fixed', end: '' } as Draft;
    expect(draft.anchor).toBe(TODAY);
    expect(allProblems(draft, false)).toEqual([]);
    expect(savedBillDates(d, draft, TODAY, '2027-02-08')).toEqual(['2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08']);
    expect(savedBillDates(d, draft, '2026-08-01', '2027-01-17')).toEqual(dates(d, 'bill', '2026-08-01', '2027-01-17'));
  });

  it('made weekly and back to monthly, the form is as it was and an untouched save is byte for byte', () => {
    const d = billData(ended);
    const start = draftFromBill(ended, d, TODAY);
    const back = withRepeats(withRepeats(start, 'weekly'), 'monthly');
    expect(back).toEqual(start);
    expect(planSave(back, d, () => 'x').bill?.schedule).toStrictEqual(ended.schedule);
  });

  it('the same for an ended contract paycheck made weekly (the contract interval is not a weekday either)', () => {
    const contract = paycheckOf('pay-fake-r9c', { repeats: 'contract', anchor: '2026-10-09', start: '2026-10-09', end: '2026-12-31' }, 'biweekly');
    const draft = withRepeats(draftFromPaycheck(contract, paycheckData(contract), TODAY), 'weekly');
    expect(draft.anchor).toBe(TODAY);
  });

  it('a running item and an ended item kept on its own rule keep the date they show', () => {
    const running = billOf('bill-fake-r9run', { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17' });
    expect(withRepeats(draftFromBill(running, billData(running), TODAY), 'weekly').anchor).toBe('2027-02-17');
    const kept = draftFromBill(ended, billData(ended), TODAY);
    expect(withRepeats(kept, 'monthly').anchor).toBe('2026-09-17');
  });
});

describe('round 9, follow-up 4: the old date typed back in is refused on the due step', () => {
  const once = billOf('bill-fake-r9re', { repeats: 'one_time', anchor: '2026-09-17' });
  const ended = billOf('bill-fake-r9re2', ENDED_MONTHLY, 'fixed_term');
  const REFUSED = ['Pick today or a later day for the next date. The old date is not a weekday or day to repeat on.'];

  it('a past one-time bill made weekly, its old date typed back: refused', () => {
    const d = billData(once);
    const weekly = withRepeats(draftFromBill(once, d, TODAY), 'weekly');
    expect(stepProblems(weekly, 'due')).toEqual([]);
    expect(stepProblems(withAnchor(weekly, '2026-09-17'), 'due')).toEqual(REFUSED);
  });

  it('an ended monthly bill made weekly, its old date typed back: refused; left as a monthly bill it is not', () => {
    const d = billData(ended);
    const start = draftFromBill(ended, d, TODAY);
    expect(stepProblems(start, 'due')).toEqual([]);
    expect(stepProblems(withAnchor(withRepeats(start, 'weekly'), '2026-09-17'), 'due')).toEqual(REFUSED);
    expect(stepProblems({ ...start, repeats: 'weekly' }, 'due')).toEqual(REFUSED);
  });

  it('a one-time date being corrected, and an ahead date, are not refused', () => {
    const d = billData(once);
    expect(stepProblems(draftFromBill(once, d, TODAY), 'due')).toEqual([]);
    expect(stepProblems(withAnchor(draftFromBill(once, d, TODAY), '2026-09-20'), 'due')).toEqual([]);
    expect(stepProblems(withAnchor(withRepeats(draftFromBill(once, d, TODAY), 'weekly'), '2027-02-11'), 'due')).toEqual([]);
  });
});

// The class: a stored item is in one of these states, and the form moves through the same few transitions. Every
// combination is checked against the same invariants, so the next state nobody thought of is caught here.
describe('round 9 state table: every stored state x every repeat x typed dates, against validateSchedule', () => {
  interface Stored {
    name: string;
    kind: 'bill' | 'paycheck';
    make: () => { d: FinanceData; draft: Draft };
    /** What the Bills list row says for it (nextText). */
    row: RegExp;
    /** The form has only an old date (no next date, its date before today). */
    onlyOld: boolean;
  }
  const bill = (name: string, schedule: Schedule, row: RegExp, onlyOld: boolean, billType: Bill['billType'] = 'fixed'): Stored => ({
    name, kind: 'bill', row, onlyOld,
    make: () => { const b = billOf(`bill-fake-${name.replace(/\W+/g, '')}`, schedule, billType); const d = billData(b); return { d, draft: draftFromBill(b, d, TODAY) }; },
  });
  const paycheck = (name: string, schedule: Schedule, row: RegExp, onlyOld: boolean, interval?: ContractInterval): Stored => ({
    name, kind: 'paycheck', row, onlyOld,
    make: () => { const p = paycheckOf(`pay-fake-${name.replace(/\W+/g, '')}`, schedule, interval); const d = paycheckData(p); return { d, draft: draftFromPaycheck(p, d, TODAY) }; },
  });
  const STORED: Stored[] = [
    bill('running monthly', { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17' }, /^Next due /, false),
    bill('ended monthly', ENDED_MONTHLY, /^Ended Nov 30$/, true, 'fixed_term'),
    bill('ended weekly', { repeats: 'weekly', anchor: '2026-09-17', start: '2026-09-17', end: '2026-12-31' }, /^Ended Dec 31$/, true, 'fixed_term'),
    bill('no date left before its end', { repeats: 'monthly', anchor: '2026-12-20', dayOfMonth: 20, start: '2026-12-20', end: '2027-01-19' }, /^None left: it ends Jan 19$/, true, 'fixed_term'),
    bill('one-time past', { repeats: 'one_time', anchor: '2026-09-17' }, /^Ended Sep 17$/, true, 'one_time'),
    bill('one-time ahead', { repeats: 'one_time', anchor: '2027-02-11' }, /^Next due /, false, 'one_time'),
    paycheck('running weekly', { repeats: 'weekly', anchor: '2026-08-21', start: '2026-08-21' }, /^Next payday /, false),
    paycheck('irregular past', { repeats: 'irregular', anchor: '2026-09-17' }, /^No payday set$/, true),
    paycheck('irregular ahead', { repeats: 'irregular', anchor: '2027-02-05' }, /^No payday set$/, false),
    paycheck('ended contract', { repeats: 'contract', anchor: '2026-10-09', start: '2026-10-09', end: '2026-12-31' }, /^Ended Dec 31$/, true, 'biweekly'),
  ];

  it.each(STORED)('the list row for $name says the right thing, never a past date as "next"', ({ make, kind, row }) => {
    const { d, draft } = make();
    const item = buildItems(d, TODAY).find((i) => i.key === `${kind}:${draft.id}`);
    expect(item).toBeDefined();
    expect(nextText(item as NonNullable<typeof item>)).toMatch(row);
  });

  const repeatsOf = (kind: 'bill' | 'paycheck') => (kind === 'bill' ? BILL_REPEATS : PAYCHECK_REPEATS).map((r) => r.value as Draft['repeats']);
  const fillInterval = (draft: Draft): Draft => (draft.repeats === 'contract' && draft.contractInterval === '' ? { ...draft, contractInterval: 'biweekly', end: draft.end || '2027-06-30' } : draft);
  const savedOf = (d: FinanceData, draft: Draft): { schedule: Schedule; interval: ContractInterval | undefined } => {
    const plan = planSave(draft, d, () => 'x');
    return { schedule: (plan.bill ?? plan.paycheck)?.schedule as Schedule, interval: plan.paycheck?.contractInterval };
  };

  it.each(STORED)('from $name, every repeat x (as shown, typed today, old date typed back, end cleared): no problem-free draft saves an invalid or old-borrowing schedule', ({ make, kind, onlyOld }) => {
    let checked = 0;
    for (const repeats of repeatsOf(kind)) {
      const { d, draft } = make();
      const changed = withRepeats(draft, repeats);
      const variants: Array<[string, Draft]> = [
        ['as shown', changed],
        ['typed today', withAnchor(changed, TODAY)],
        ['old date back', withAnchor(changed, draft.anchor)],
        // The end toggled off (a fixed-term bill made fixed): the way an ended item is reopened as a running one.
        ['end cleared', { ...changed, end: '', billType: changed.billType === 'fixed_term' ? 'fixed' : changed.billType }],
        ['end cleared, typed today', { ...withAnchor(changed, TODAY), end: '', billType: changed.billType === 'fixed_term' ? 'fixed' : changed.billType }],
      ];
      for (const [how, candidate] of variants) {
        const ready = fillInterval(candidate);
        const label = `${repeats} / ${how}`;
        if (allProblems(ready, false).length > 0) continue;
        checked += 1;
        const { schedule, interval } = savedOf(d, ready);
        expect(validateSchedule(schedule, interval), label).toEqual([]);
        const stored = draft.base?.stored as Schedule;
        const repeating = schedule.repeats !== 'one_time' && schedule.repeats !== 'irregular';
        // A repeat rule made from an item that only has an old date counts from a date that is not in the past.
        if (onlyOld && repeating && schedule.repeats !== stored.repeats) {
          expect(compare(schedule.anchor, TODAY) >= 0, `${label}: anchor ${schedule.anchor}`).toBe(true);
          // Round 10: the month day is not the old date's either. Unless the person typed the old date back, a
          // day-of-month rule (monthly, every N months, twice a month) starts from today's day, not the stored one.
          if (how !== 'old date back' && 'dayOfMonth' in schedule && schedule.dayOfMonth !== undefined) {
            const todayDay = Number(TODAY.slice(8));
            const second = 'secondDayOfMonth' in schedule ? schedule.secondDayOfMonth : undefined;
            if (second !== todayDay) expect(schedule.dayOfMonth, `${label}: month day`).toBe(todayDay);
          }
        }
      }
    }
    // Not vacuous: at least the untouched form reaches the save.
    expect(checked).toBeGreaterThan(0);
  });

  it.each(STORED)('from $name, a typed today survives any repeat toggle and back', ({ make, kind }) => {
    for (const repeats of repeatsOf(kind)) {
      const { draft } = make();
      const typed = withAnchor(draft, TODAY);
      const back = withRepeats(withRepeats(typed, repeats), draft.repeats);
      expect(back.anchor, `${repeats}`).toBe(TODAY);
    }
  });

  it.each(STORED)('from $name, a repeat toggled and toggled back is the form it started as (nothing lost by looking)', ({ make, kind }) => {
    for (const repeats of repeatsOf(kind)) {
      const { draft } = make();
      const back = withRepeats(withRepeats(draft, repeats), draft.repeats);
      // withRepeats also settles the bill type (a one-time type follows the rule), so compare the schedule fields.
      expect({ anchor: back.anchor, dayOfMonth: back.dayOfMonth, lent: back.lentAnchor }, repeats).toEqual({ anchor: draft.anchor, dayOfMonth: draft.dayOfMonth, lent: '' });
    }
  });

  it.each(STORED)('from $name, an emptied date is never problem-free, whatever the repeat', ({ make, kind }) => {
    for (const repeats of repeatsOf(kind)) {
      const { draft } = make();
      const emptied = fillInterval({ ...withAnchor(withRepeats(draft, repeats), ''), repeats } as Draft);
      expect(allProblems(emptied, false).length, repeats).toBeGreaterThan(0);
    }
  });

  it('the bill type step follows the same rule as the repeat step (One-time to a repeating type lends no weekday)', () => {
    const { draft } = STORED[4]?.make() as { draft: Draft };
    expect(withBillType(draft, 'fixed').anchor).toBe(TODAY);
    expect(withBillType(withBillType(draft, 'fixed'), 'one_time').anchor).toBe('2026-09-17');
  });
});

// Round 10: the month day an old date lends (review of PR 27). Each case fails with its piece of draft.ts removed.
describe('round 10: an old date lends no month day either', () => {
  const ENDED_DAY31: Schedule = { repeats: 'monthly', anchor: '2026-09-30', dayOfMonth: 31, start: '2026-09-30', end: '2026-11-30' };
  const endedBill = (today: string, schedule: Schedule = ENDED_MONTHLY) => {
    const b = billOf('bill-fake-r10', schedule, 'fixed_term');
    const d = billData(b);
    return { d, draft: draftFromBill(b, d, today) };
  };
  // (Monthly is the stored rule here, so choosing it lends nothing: it is the way back.)
  const REPEATS: Draft['repeats'][] = ['semimonthly', 'every_n_months', 'weekly'];
  const savedOf = (d: FinanceData, draft: Draft): { schedule: Schedule } => ({ schedule: (planSave(draft, d, () => 'x').bill as Bill).schedule });
  const fillInterval = (draft: Draft): Draft => draft;

  it('a stored month day that differs from its date day is replaced by today\'s day, and restored on the way back', () => {
    const { d, draft } = endedBill(TODAY, ENDED_DAY31);
    expect(draft.dayOfMonth).toBe('31');
    for (const repeats of REPEATS) {
      const changed = withRepeats(draft, repeats);
      expect(changed.anchor, repeats).toBe(TODAY);
      expect(changed.dayOfMonth, repeats).toBe('18');
      if (repeats === 'weekly') continue;
      const saved = savedOf(d, fillInterval(changed)).schedule;
      expect('dayOfMonth' in saved ? saved.dayOfMonth : undefined, repeats).toBe(18);
      const back = withRepeats(changed, 'monthly');
      expect({ anchor: back.anchor, day: back.dayOfMonth }, `${repeats} and back`).toEqual({ anchor: '2026-09-30', day: '31' });
    }
  });

  it('a month day the person typed before changing the repeat is kept, not overwritten with today\'s day', () => {
    const { d, draft } = endedBill(TODAY);
    const typed = { ...draft, dayOfMonth: '5' };
    for (const repeats of ['semimonthly', 'every_n_months'] as const) {
      const changed = withRepeats(typed, repeats);
      expect(changed.anchor, repeats).toBe(TODAY);
      expect(changed.dayOfMonth, repeats).toBe('5');
      const saved = savedOf(d, changed).schedule;
      expect('dayOfMonth' in saved ? saved.dayOfMonth : undefined, repeats).toBe(5);
    }
  });

  it('when today is the second day of a twice-a-month rule, the first day is left as it was (defined fallback)', () => {
    // The second day defaults to the 15th: today's day would collide with it, so the stored first day stays (17 here).
    const { draft } = endedBill('2027-01-15');
    const changed = withRepeats(draft, 'semimonthly');
    expect({ anchor: changed.anchor, first: changed.dayOfMonth, second: changed.secondDayOfMonth }).toEqual({ anchor: '2027-01-15', first: '17', second: '15' });
    // Any other repeat still takes today's day.
    expect(withRepeats(draft, 'every_n_months').dayOfMonth).toBe('15');
  });
});
