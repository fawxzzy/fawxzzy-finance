import { describe, expect, it } from 'vitest';
import {
  SAMPLE_PRESETS,
  addDays,
  balanceLeft,
  billOccurrences,
  billScheduledDates,
  computeCycle,
  cycleContaining,
  isSaveForItBill,
  jsonbTextLength,
  MAX_SCHEDULE_BYTES,
  validateSchedule,
  compare,
  makeSampleData,
  occurrencesBetween,
  paycheckOccurrences,
  projectAccounts,
  type Account,
  type Bill,
  type ContractInterval,
  type FinanceData,
  type OccurrenceRecord,
  type Paycheck,
  type Schedule,
} from '../../domain';
import { describeSchedule } from '../bills/model';
import { reviewRows } from './Review';
import {
  NEW_ACCOUNT,
  allProblems,
  blankDraft,
  draftFromBill,
  draftFromPaycheck,
  endedWithNoNext,
  planSave,
  savedSchedule,
  nextScheduledDate,
  stepProblems,
  stepsFor,
  withAnchor,
  withBillType,
  withRepeats,
  type Draft,
} from './draft';

const TODAY = '2027-01-18';
const data = (): FinanceData => makeSampleData(TODAY, 'busy');
let counter = 0;
const newId = (prefix: string): string => `${prefix}-t${++counter}`;
const bill = (changes: Partial<Draft> = {}): Draft => ({ ...blankDraft('bill', TODAY, data()), name: 'Sample Phone', amount: '45.50', ...changes });

describe('step problems are plain sentences', () => {
  it('needs a name and a positive amount in dollars', () => {
    expect(stepProblems(bill({ name: ' ' }), 'name')).toEqual(['Give it a name so you can find it later.']);
    expect(stepProblems(bill(), 'name')).toEqual([]);
    expect(stepProblems(bill({ amount: 'abc' }), 'amount')).toHaveLength(1);
    expect(stepProblems(bill({ amount: '0' }), 'amount')).toEqual(['The amount has to be more than $0.00.']);
    expect(stepProblems(bill({ amount: '12.34' }), 'amount')).toEqual([]);
  });
  it('flags a twice-a-month paycheck with the same day twice', () => {
    const paycheck = { ...blankDraft('paycheck', TODAY, data()), repeats: 'semimonthly' as const, dayOfMonth: '15', secondDayOfMonth: '15' };
    expect(stepProblems(paycheck, 'due')).toContain('Pick two different days of the month.');
  });
  it('wants an end date for a fixed-term bill and a last-4 only for a new loan', () => {
    const fixedTerm = withBillType(bill(), 'fixed_term');
    expect(stepProblems(fixedTerm, 'dates')).toContain('A fixed-term bill needs an end date.');
    const payoff = withBillType(bill(), 'payoff');
    expect(stepProblems(payoff, 'payoff')).toContain('Pick the loan or card this pays down, or add a new one.');
    const withNew = { ...payoff, payAccountId: NEW_ACCOUNT, newAccountName: 'Car loan', newAccountLast4: '12345678', balance: '100', balanceAsOf: TODAY };
    expect(stepProblems(withNew, 'payoff').join(' ')).toMatch(/last 4 digits/);
  });
  it('a payoff bill adds the balance step; allProblems reports the step', () => {
    expect(stepsFor(bill(), true)).not.toContain('payoff');
    expect(stepsFor(withBillType(bill(), 'payoff'), true)).toContain('payoff');
    const found = allProblems(bill({ name: '' }), true);
    expect(found[0]?.step).toBe('name');
  });
});

describe('planSave', () => {
  it('stores dollars as integer cents, with no extra fields', () => {
    const plan = planSave(bill({ amount: '45.50', category: ' Utilities ' }), data(), newId);
    expect(plan.bill?.amountCents).toBe(4550);
    expect(Number.isInteger(plan.bill?.amountCents)).toBe(true);
    expect(plan.bill?.category).toBe('Utilities');
    expect(plan.bill?.billType).toBe('fixed');
    expect(plan.account).toBeUndefined();
  });
  it('a payoff bill adds a loan account with only the last four digits', () => {
    const draft = { ...withBillType(bill(), 'payoff'), payAccountId: NEW_ACCOUNT, newAccountName: 'Car loan', newAccountLast4: '1234', balance: '9000', balanceAsOf: '2027-01-01', apr: '6.5' };
    const plan = planSave(draft, data(), newId);
    expect(plan.account).toMatchObject({ nickname: 'Car loan', type: 'loan', last4: '1234', balanceCents: 900000, balanceAsOf: '2027-01-01' });
    expect(plan.bill?.paysAccountId).toBe(plan.account?.id);
    expect(plan.bill?.apr).toBe(6.5);
    expect(JSON.stringify(plan)).not.toMatch(/\d{9,}/);
  });
  it('keeps what the form does not ask about when editing', () => {
    const d = data();
    const original = d.bills[0];
    if (!original) throw new Error('sample has bills');
    d.bills[0] = { ...original, paused: true, pausedReason: 'cancelled' };
    const draft = { ...draftFromBill(d.bills[0] as typeof original, d, TODAY), amount: '99.00' };
    const plan = planSave(draft, d, newId);
    expect(plan.bill).toMatchObject({ id: original.id, amountCents: 9900, paused: true, pausedReason: 'cancelled' });
  });
  it('flagging a paycheck as the cycle setter unflags the others and keeps its cover list', () => {
    const d = data();
    const other = d.paychecks.find((paycheck) => !paycheck.isPrimary);
    if (!other) throw new Error('busy sample has a second paycheck');
    const draft = { ...draftFromPaycheck(other, d, TODAY), isPrimary: true };
    const plan = planSave(draft, d, newId);
    expect(plan.paycheck?.isPrimary).toBe(true);
    expect(plan.unflagged.length).toBeGreaterThan(0);
    expect(plan.unflagged.every((paycheck) => paycheck.isPrimary === undefined)).toBe(true);
    expect(plan.paycheck?.coverBills).toEqual(other.coverBills);
  });
});

describe('icon, colour and notes', () => {
  it('a bill has a look step before category and a notes step after options; a paycheck has a look step but no notes', () => {
    const steps = stepsFor(bill(), true);
    expect(steps.indexOf('look')).toBeGreaterThan(steps.indexOf('account'));
    expect(steps.indexOf('look')).toBeLessThan(steps.indexOf('category'));
    expect(steps.indexOf('notes')).toBeGreaterThan(steps.indexOf('options'));
    const paycheckSteps = stepsFor(blankDraft('paycheck', TODAY, data()), true);
    expect(paycheckSteps.indexOf('look')).toBeGreaterThan(paycheckSteps.indexOf('account'));
    expect(paycheckSteps).not.toContain('notes');
  });
  it('is optional: blank is fine; a value outside the set or too much text is a plain sentence', () => {
    expect(stepProblems(bill(), 'look')).toEqual([]);
    expect(stepProblems(bill({ icon: 'phone', color: 'teal' }), 'look')).toEqual([]);
    expect(stepProblems(bill({ icon: 'rocket' }), 'look')).toHaveLength(1);
    expect(stepProblems(bill({ color: 'mauve' }), 'look')).toHaveLength(1);
    expect(stepProblems(bill({ notes: 'ok' }), 'notes')).toEqual([]);
    expect(stepProblems(bill({ notes: 'x'.repeat(501) }), 'notes')).toHaveLength(1);
  });
  it('saves a valid icon and colour and trimmed notes; leaves empty ones off', () => {
    const saved = planSave(bill({ icon: 'phone', color: 'teal', notes: '  Sample note  ' }), data(), newId).bill;
    expect(saved).toMatchObject({ icon: 'phone', color: 'teal', notes: 'Sample note' });
    const plain = planSave(bill(), data(), newId).bill;
    expect(plain).not.toHaveProperty('icon');
    expect(plain).not.toHaveProperty('color');
    expect(plain).not.toHaveProperty('notes');
  });
  it('keeps a stored #hex colour unchanged on save and does not block the look step', () => {
    const d = data();
    const [first] = d.bills;
    if (!first) throw new Error('sample has bills');
    d.bills[0] = { ...first, color: '#1a73e8' };
    const draft = draftFromBill(d.bills[0] as typeof first, d, TODAY);
    expect(draft.color).toBe('#1a73e8');
    expect(stepProblems(draft, 'look')).toEqual([]);
    expect(planSave(draft, d, newId).bill).toMatchObject({ color: '#1a73e8' });
    expect(planSave({ ...draft, color: 'javascript:1' }, d, newId).bill).not.toHaveProperty('color');
  });
  it('editing loads them back and clearing removes them', () => {
    const d = data();
    const [first] = d.bills;
    if (!first) throw new Error('sample has bills');
    d.bills[0] = { ...first, icon: 'home', color: 'blue', notes: 'Sample note' };
    const draft = draftFromBill(d.bills[0] as typeof first, d, TODAY);
    expect(draft).toMatchObject({ icon: 'home', color: 'blue', notes: 'Sample note' });
    const cleared = planSave({ ...draft, icon: '', color: '', notes: '' }, d, newId).bill;
    expect(cleared).not.toHaveProperty('icon');
    expect(cleared).not.toHaveProperty('color');
    expect(cleared).not.toHaveProperty('notes');
  });
});

describe('paycheck icon and colour', () => {
  const paycheckDraft = (changes: Partial<Draft> = {}): Draft => ({ ...blankDraft('paycheck', TODAY, data()), name: 'Sample Pay', amount: '1000', ...changes });
  it('saves a valid icon and colour, leaves empty ones off, and checks the look step like a bill', () => {
    const saved = planSave(paycheckDraft({ icon: 'home', color: 'green' }), data(), newId).paycheck;
    expect(saved).toMatchObject({ icon: 'home', color: 'green' });
    const plain = planSave(paycheckDraft(), data(), newId).paycheck;
    expect(plain).not.toHaveProperty('icon');
    expect(plain).not.toHaveProperty('color');
    expect(stepProblems(paycheckDraft({ icon: 'rocket' }), 'look')).toHaveLength(1);
    expect(stepProblems(paycheckDraft({ color: 'mauve' }), 'look')).toHaveLength(1);
  });
  it('an older paycheck with neither loads blank; editing loads them back and clearing removes them', () => {
    const d = data();
    const [first] = d.paychecks;
    if (!first) throw new Error('sample has paychecks');
    expect(first).not.toHaveProperty('icon');
    expect(draftFromPaycheck(first, d, TODAY)).toMatchObject({ icon: '', color: '' });
    d.paychecks[0] = { ...first, icon: 'bolt', color: 'amber' };
    const draft = draftFromPaycheck(d.paychecks[0] as typeof first, d, TODAY);
    expect(draft).toMatchObject({ icon: 'bolt', color: 'amber' });
    const cleared = planSave({ ...draft, icon: '', color: '' }, d, newId).paycheck;
    expect(cleared).not.toHaveProperty('icon');
    expect(cleared).not.toHaveProperty('color');
  });
});

describe('editing a stored item shows the NEXT date, never a past one, and saving untouched changes nothing', () => {
  const lands = (kind: 'bill' | 'paycheck', schedule: Schedule, from: string, to: string, interval?: ContractInterval): string[] =>
    kind === 'bill' ? billScheduledDates(schedule, from, to) : occurrencesBetween(schedule, from, to, interval);
  const billWith = (schedule: Schedule, extra: Partial<Bill> = {}): { bill: Bill; d: FinanceData } => {
    const d = data();
    const bill: Bill = { ...(d.bills[0] as Bill), billType: 'fixed', schedule: schedule as Bill['schedule'], ...extra };
    return { bill, d: { ...d, bills: [bill, ...d.bills.slice(1)] } };
  };
  const row = (draft: Draft, d: FinanceData, label: string): string | undefined => reviewRows(draft, d).find((r) => r.label === label)?.value;

  it('every sample preset: next date on or after today, no past start shown, and an untouched save stores the schedule byte for byte', () => {
    for (const preset of SAMPLE_PRESETS) {
      const d = makeSampleData(TODAY, preset);
      for (const stored of d.bills) {
        const draft = draftFromBill(stored, d, TODAY);
        if (stored.schedule.repeats !== 'one_time') expect(compare(draft.anchor, TODAY), `${preset} ${stored.name}`).toBeGreaterThanOrEqual(0);
        if (draft.start !== '') expect(compare(draft.start, TODAY), `${preset} ${stored.name} start`).toBeGreaterThanOrEqual(0);
        expect(row(draft, d, 'Starts') ?? '', `${preset} ${stored.name}`).not.toMatch(/202[0-6]/);
        expect(planSave(draft, d, () => 'x').bill?.schedule, `${preset} ${stored.name}`).toStrictEqual(stored.schedule);
      }
      for (const stored of d.paychecks) {
        const draft = draftFromPaycheck(stored, d, TODAY);
        if (stored.schedule.repeats !== 'one_time' && stored.schedule.repeats !== 'irregular') {
          expect(compare(draft.anchor, TODAY), `${preset} ${stored.name}`).toBeGreaterThanOrEqual(0);
        }
        expect(planSave(draft, d, () => 'x').paycheck?.schedule, `${preset} ${stored.name}`).toStrictEqual(stored.schedule);
      }
    }
  });

  it('a monthly bill first due Sep 17: the form shows Feb 17 and no start; untouched it saves exactly as stored', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-09-17' });
    const draft = draftFromBill(bill, d, TODAY);
    expect([draft.anchor, draft.start, draft.dayOfMonth]).toEqual(['2027-02-17', '', '17']);
    expect(row(draft, d, 'Starts')).toBe('No start date');
    expect(row(draft, d, 'Next date')).toMatch(/2027/);
    expect(savedSchedule(draft)).toStrictEqual({ repeats: 'monthly', anchor: '2026-09-17' });
  });

  it('moving the next date restarts the bill there and keeps the old rule for the past: nothing comes due in between', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-09-17' });
    const moved = savedSchedule(withAnchor(draftFromBill(bill, d, TODAY), '2027-05-17'));
    expect(moved).toStrictEqual({
      repeats: 'monthly', anchor: '2027-05-17', dayOfMonth: 17, start: '2027-05-17',
      // The old rule keeps the person's own start (none): a bill never has dates before its anchor anyway.
      previous: { repeats: 'monthly', anchor: '2026-09-17', end: '2027-02-16' },
    });
    expect(lands('bill', moved, TODAY, '2027-06-30')).toEqual(['2027-05-17', '2027-06-17']);
    expect(lands('bill', moved, '2026-01-01', '2027-01-17')).toEqual(lands('bill', bill.schedule, '2026-01-01', '2027-01-17'));
    // A stored past start is hidden; the old rule keeps it, so the past still starts there.
    const started = billWith({ repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17' });
    const draft = draftFromBill(started.bill, started.d, TODAY);
    expect(draft.start).toBe('');
    expect(row(draft, started.d, 'Starts')).toBe('Already started');
    const restarted = withAnchor(draft, '2027-05-17');
    expect(lands('bill', savedSchedule(restarted), TODAY, '2027-06-30')).toEqual(['2027-05-17', '2027-06-17']);
    expect(lands('bill', savedSchedule(restarted), '2026-01-01', '2027-01-17')).toEqual(['2026-09-17', '2026-10-17', '2026-11-17', '2026-12-17', '2027-01-17']);
    expect(row(restarted, started.d, 'Starts')).toBe('Already started');
    // Moved and moved back: untouched again, stored as it was.
    expect(savedSchedule(withAnchor(restarted, '2027-02-17'))).toStrictEqual(started.bill.schedule);
  });

  it('next date left as shown, another schedule field changed: the stored anchor and past start stay, so past dates stay', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-03-31', start: '2026-03-31', end: '2027-12-31' }, { billType: 'fixed_term' });
    const draft = draftFromBill(bill, d, TODAY);
    expect([draft.anchor, draft.dayOfMonth, draft.start]).toEqual(['2027-01-31', '31', '']);
    const saved = savedSchedule({ ...draft, end: '2028-06-30' });
    expect(saved).toStrictEqual({ repeats: 'monthly', anchor: '2026-03-31', dayOfMonth: 31, start: '2026-03-31', end: '2028-06-30' });
    expect(lands('bill', saved, '2026-01-01', '2027-03-31')).toEqual(lands('bill', bill.schedule, '2026-01-01', '2027-03-31'));
    // A new month day is a new rule: it restarts on the date shown and keeps the 31st for the past. Kept on the stored
    // anchor it would re-date every past day (and drop what was marked paid on them).
    const newDay = savedSchedule({ ...draft, dayOfMonth: '20' });
    expect([newDay.anchor, newDay.start, newDay.dayOfMonth]).toEqual(['2027-01-31', '2027-01-31', 20]);
    expect(newDay.previous).toStrictEqual({ repeats: 'monthly', anchor: '2026-03-31', start: '2026-03-31', end: '2027-01-30' });
    expect(lands('bill', newDay, '2026-01-01', '2027-01-30')).toEqual(lands('bill', bill.schedule, '2026-01-01', '2027-01-30'));
    expect(lands('bill', newDay, '2027-01-31', '2027-03-31')).toEqual(['2027-02-20', '2027-03-20']);
  });

  it('a new repeat rule restarts from the date shown when the old anchor would not land on it', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-09-17' });
    const weekly = savedSchedule({ ...draftFromBill(bill, d, TODAY), repeats: 'weekly' });
    expect(weekly.anchor).toBe('2027-02-17');
    expect(lands('bill', weekly, TODAY, '2027-02-28')).toEqual(['2027-02-17', '2027-02-24']);
    // The months before stay monthly (the old rule is kept for the past).
    expect(lands('bill', weekly, '2026-09-01', '2027-01-31')).toEqual(['2026-09-17', '2026-10-17', '2026-11-17', '2026-12-17', '2027-01-17']);
    // Turned into a one-time bill: the past monthly dates stay too.
    const once = savedSchedule({ ...draftFromBill(bill, d, TODAY), repeats: 'one_time', billType: 'one_time', anchor: '2027-03-01' });
    expect(lands('bill', once, '2026-09-01', '2027-12-31')).toEqual(['2026-09-17', '2026-10-17', '2026-11-17', '2026-12-17', '2027-01-17', '2027-03-01']);
  });

  it('month-end and Feb 29 clamps: the real next date is shown, and an untouched save keeps the 31st and Feb 29', () => {
    const leap = billWith({ repeats: 'yearly', anchor: '2024-02-29' });
    const leapDraft = draftFromBill(leap.bill, leap.d, TODAY);
    expect(leapDraft.anchor).toBe('2027-02-28');
    expect(savedSchedule(leapDraft)).toStrictEqual({ repeats: 'yearly', anchor: '2024-02-29' });
    expect(row(leapDraft, leap.d, 'Repeats')).toBe(describeSchedule({ repeats: 'yearly', anchor: '2024-02-29' }));
    const d = data();
    const contract: Paycheck = { ...(d.paychecks[0] as Paycheck), schedule: { repeats: 'contract', anchor: '2026-08-31', end: '2027-12-31' }, contractInterval: 'monthly' };
    const pd = { ...d, paychecks: [contract] };
    const draft = draftFromPaycheck(contract, pd, '2027-02-10');
    expect(draft.anchor).toBe('2027-02-28');
    expect(savedSchedule(draft)).toStrictEqual(contract.schedule);
    const longer = savedSchedule({ ...draft, end: '2028-03-31' });
    expect(longer.anchor).toBe('2026-08-31');
    expect(lands('paycheck', longer, '2027-02-10', '2027-05-01', 'monthly')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('a 31st bill shown on Feb 28: a new date carries its day along (the clamp counts as the same day)', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-03-31' });
    const draft = draftFromBill(bill, d, '2027-02-10');
    expect([draft.anchor, draft.dayOfMonth]).toEqual(['2027-02-28', '31']);
    expect(withAnchor(draft, '2027-05-15').dayOfMonth).toBe('15');
  });

  it('twice a month: no stored days prefills the 1st and 15th, and a new date never rewrites them', () => {
    const d = data();
    const stored: Paycheck = { ...(d.paychecks[0] as Paycheck), schedule: { repeats: 'semimonthly', anchor: '2026-12-09' } };
    const draft = draftFromPaycheck(stored, { ...d, paychecks: [stored] }, TODAY);
    expect([draft.anchor, draft.dayOfMonth, draft.secondDayOfMonth]).toEqual(['2027-02-01', '1', '15']);
    const moved = withAnchor(draft, '2027-02-15');
    expect([moved.dayOfMonth, moved.secondDayOfMonth]).toEqual(['1', '15']);
    expect(stepProblems(moved, 'due')).toEqual([]);
  });

  it('every few months with no stored count prefills 1 (the domain default), not the blank-form 3', () => {
    const { bill, d } = billWith({ repeats: 'every_n_months', anchor: '2026-10-05' });
    const draft = draftFromBill(bill, d, TODAY);
    expect([draft.anchor, draft.everyMonths]).toEqual(['2027-02-05', '1']);
    expect(lands('bill', savedSchedule({ ...draft, dayOfMonth: '5', notes: 'x' }), '2026-10-01', '2027-03-31')).toEqual(
      lands('bill', bill.schedule, '2026-10-01', '2027-03-31'),
    );
  });

  it('an anchor years back costs almost nothing (the form is built on every render of the edit screen)', () => {
    const { bill, d } = billWith({ repeats: 'daily', anchor: '2016-01-01' });
    const old = billWith({ repeats: 'weekly', anchor: '1990-01-01' });
    const started = performance.now();
    for (let i = 0; i < 20; i += 1) {
      expect(draftFromBill(bill, d, TODAY).anchor).toBe(TODAY);
      draftFromBill(old.bill, old.d, TODAY);
    }
    expect(performance.now() - started).toBeLessThan(200);
    expect(nextScheduledDate({ repeats: 'one_time', anchor: '2026-05-01' }, 'bill', TODAY)).toBe('2026-05-01');
    expect(nextScheduledDate({ repeats: 'irregular', anchor: '2026-05-01' }, 'paycheck', TODAY)).toBe('2026-05-01');
    expect(nextScheduledDate({ repeats: 'monthly', anchor: '2027-02-03' }, 'bill', TODAY)).toBe('2027-02-03');
  });
});

describe('moving the next date keeps the past: paid and received dates, balance left, account projections', () => {
  const paid = (kind: 'bill' | 'paycheck', templateId: string, date: string): OccurrenceRecord => ({
    id: `${kind}:${templateId}:${date}`, kind, templateId, scheduledDate: date, status: kind === 'bill' ? 'paid' : 'received',
  });
  const view = (list: { scheduledDate: string; date: string; status: string; amountCents: number }[]) =>
    list.map(({ scheduledDate, date, status, amountCents }) => ({ scheduledDate, date, status, amountCents }));

  /** A payoff bill first due Sep 17 (started then), Oct/Nov/Dec paid, loan balance as of Oct 1. */
  const payoffSetup = (): { d: FinanceData; bill: Bill } => {
    const base = data();
    const loan: Account = { id: 'acct-fake-loan', nickname: 'Fake loan', type: 'loan', balanceCents: 500000, balanceAsOf: '2026-10-01' };
    const bill: Bill = {
      id: 'bill-fake-payoff', name: 'Fake loan payment', amountCents: 10000, billType: 'payoff', paysAccountId: loan.id,
      schedule: { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17' },
    };
    const records = ['2026-10-17', '2026-11-17', '2026-12-17'].map((date) => paid('bill', bill.id, date));
    return { bill, d: { ...base, accounts: [...base.accounts, loan], bills: [bill], records: [...base.records, ...records] } };
  };
  const saveBill = (d: FinanceData, draft: Draft): { d: FinanceData; bill: Bill } => {
    const plan = planSave(draft, d, () => 'unused');
    const saved = plan.bill as Bill;
    const accounts = plan.account ? d.accounts.map((a) => (a.id === plan.account?.id ? (plan.account as Account) : a)) : d.accounts;
    return { bill: saved, d: { ...d, accounts, bills: d.bills.map((b) => (b.id === saved.id ? saved : b)) } };
  };
  const loanProjection = (d: FinanceData, end: string) =>
    projectAccounts(d, { start: '2027-01-01', end, label: 'test', isMonthFallback: true }, TODAY).find((p) => p.accountId === 'acct-fake-loan');

  it.each(['2027-02-18', '2027-03-17'])('a payoff bill moved to %s keeps every past and paid date and its balance left', (newDate) => {
    const before = payoffSetup();
    expect(balanceLeft(before.d, before.bill, TODAY)).toBe(470000);
    const after = saveBill(before.d, withAnchor(draftFromBill(before.bill, before.d, TODAY), newDate));
    expect(after.bill.schedule.anchor).toBe(newDate);
    const past = (d: FinanceData) => view(billOccurrences(d, '2026-08-01', addDays(TODAY, -1), TODAY));
    expect(past(after.d)).toEqual(past(before.d));
    expect(past(after.d).filter((o) => o.status === 'Paid').map((o) => o.date)).toEqual(['2026-10-17', '2026-11-17', '2026-12-17']);
    expect(balanceLeft(after.d, after.bill, TODAY)).toBe(470000);
    expect(loanProjection(after.d, TODAY)).toEqual(loanProjection(before.d, TODAY));
    // Nothing between today and the new date comes due; the new date and the ones after it do.
    expect(billOccurrences(after.d, TODAY, addDays(newDate, -1), TODAY)).toEqual([]);
    expect(billOccurrences(after.d, newDate, newDate, TODAY).map((o) => o.date)).toEqual([newDate]);
    // Reopened: the next date is the new one, an untouched save stores it byte for byte, a new month day keeps the past.
    const again = draftFromBill(after.bill, after.d, TODAY);
    expect([again.anchor, again.start]).toEqual([newDate, '']);
    expect(planSave(again, after.d, () => 'x').bill?.schedule).toStrictEqual(after.bill.schedule);
    const ended = saveBill(after.d, { ...again, dayOfMonth: '25' });
    expect(ended.bill.schedule.previous).toStrictEqual(after.bill.schedule.previous);
    expect(past(ended.d)).toEqual(past(before.d));
    expect(balanceLeft(ended.d, ended.bill, TODAY)).toBe(470000);
  });

  it('moved twice before the first new date: the empty middle rule is dropped, the past stays', () => {
    const before = payoffSetup();
    const once = saveBill(before.d, withAnchor(draftFromBill(before.bill, before.d, TODAY), '2027-02-18'));
    const twice = saveBill(once.d, withAnchor(draftFromBill(once.bill, once.d, TODAY), '2027-03-05'));
    expect(twice.bill.schedule.previous).toStrictEqual(once.bill.schedule.previous);
    expect(view(billOccurrences(twice.d, '2026-08-01', '2027-03-31', TODAY)).map((o) => o.date)).toEqual([
      '2026-09-17', '2026-10-17', '2026-11-17', '2026-12-17', '2027-01-17', '2027-03-05',
    ]);
    expect(balanceLeft(twice.d, twice.bill, TODAY)).toBe(470000);
  });

  const paycheckSetup = (schedule: Paycheck['schedule'], receivedOn: string[]): { d: FinanceData; paycheck: Paycheck } => {
    const base = data();
    const paycheck: Paycheck = { ...(base.paychecks[0] as Paycheck), id: 'pay-fake-move', schedule, holidayRule: 'before' };
    delete paycheck.contractInterval;
    const records = receivedOn.map((date) => paid('paycheck', paycheck.id, date));
    return { paycheck, d: { ...base, paychecks: [paycheck], setAsides: [], records } };
  };
  const savePaycheck = (d: FinanceData, draft: Draft): FinanceData => {
    const saved = planSave(draft, d, () => 'unused').paycheck as Paycheck;
    return { ...d, paychecks: d.paychecks.map((p) => (p.id === saved.id ? saved : p)) };
  };
  const pays = (d: FinanceData, from: string, to: string) => view(paycheckOccurrences(d, from, to, TODAY));

  it('a monthly paycheck moved from Feb 17 to May 17: no Feb, Mar or Apr pay, and the past and received ones stay', () => {
    const before = paycheckSetup({ repeats: 'monthly', anchor: '2026-08-17', dayOfMonth: 17, start: '2026-08-17' }, ['2026-11-17', '2026-12-17']);
    const draft = draftFromPaycheck(before.paycheck, before.d, TODAY);
    expect(draft.anchor).toBe('2027-02-17');
    const after = savePaycheck(before.d, withAnchor(draft, '2027-05-17'));
    expect(pays(after, TODAY, '2027-05-16')).toEqual([]);
    expect(pays(after, TODAY, '2027-06-30').map((o) => o.scheduledDate)).toEqual(['2027-05-17', '2027-06-17']);
    expect(pays(after, '2026-01-01', addDays(TODAY, -1))).toEqual(pays(before.d, '2026-01-01', addDays(TODAY, -1)));
    expect(pays(after, '2026-01-01', '2026-08-16')).toEqual([]);
    expect(pays(after, '2026-01-01', TODAY).filter((o) => o.status === 'Received').map((o) => o.scheduledDate)).toEqual(['2026-11-17', '2026-12-17']);
  });

  it('a biweekly paycheck moved from Jan 29 to Feb 5: no Jan 22 pay, nothing before its old start, received ones stay', () => {
    const before = paycheckSetup({ repeats: 'biweekly', anchor: '2026-10-09', start: '2026-10-09' }, ['2026-12-18', '2027-01-01', '2027-01-15']);
    const draft = draftFromPaycheck(before.paycheck, before.d, TODAY);
    expect(draft.anchor).toBe('2027-01-29');
    const after = savePaycheck(before.d, withAnchor(draft, '2027-02-05'));
    expect(pays(after, TODAY, '2027-02-04')).toEqual([]);
    expect(pays(after, TODAY, '2027-02-28').map((o) => o.scheduledDate)).toEqual(['2027-02-05', '2027-02-19']);
    expect(pays(after, '2026-01-01', addDays(TODAY, -1))).toEqual(pays(before.d, '2026-01-01', addDays(TODAY, -1)));
    expect(pays(after, '2026-01-01', '2026-10-08')).toEqual([]);
    expect(pays(after, '2026-01-01', TODAY).filter((o) => o.status === 'Received')).toHaveLength(3);
    // A paycheck with no start runs back as it always did; the move still adds nothing in between.
    const open = paycheckSetup({ repeats: 'biweekly', anchor: '2026-10-09' }, []);
    const openAfter = savePaycheck(open.d, withAnchor(draftFromPaycheck(open.paycheck, open.d, TODAY), '2027-02-05'));
    expect(pays(openAfter, '2026-01-01', addDays(TODAY, -1))).toEqual(pays(open.d, '2026-01-01', addDays(TODAY, -1)));
    expect(pays(openAfter, TODAY, '2027-02-04')).toEqual([]);
  });

  it('a contract paycheck moved keeps its past pay on the old interval', () => {
    const base = data();
    const contract: Paycheck = { ...(base.paychecks[0] as Paycheck), id: 'pay-fake-contract', schedule: { repeats: 'contract', anchor: '2026-11-06', end: '2027-12-31' }, contractInterval: 'biweekly' };
    const d = { ...base, paychecks: [contract], setAsides: [], records: [] };
    const draft = draftFromPaycheck(contract, d, TODAY);
    expect(draft.anchor).toBe('2027-01-29');
    const after = savePaycheck(d, withAnchor(draft, '2027-02-12'));
    expect(after.paychecks[0]?.schedule.previous?.repeats).toBe('biweekly');
    expect(pays(after, '2026-10-01', addDays(TODAY, -1))).toEqual(pays(d, '2026-10-01', addDays(TODAY, -1)));
    expect(pays(after, TODAY, '2027-02-11')).toEqual([]);
    expect(pays(after, TODAY, '2027-02-28').map((o) => o.scheduledDate)).toEqual(['2027-02-12', '2027-02-26']);
  });

  it('the review shows where the saved schedule lands next when only the month day changes (Jan already had its bill)', () => {
    const { bill, d } = payoffSetup();
    const draft = { ...draftFromBill(bill, d, TODAY), dayOfMonth: '20' };
    expect(draft.anchor).toBe('2027-02-17');
    expect(reviewRows(draft, d, TODAY).find((r) => r.label === 'Next date')?.value).toBe('Sat Feb 20, 2027');
    expect(stepProblems(draft, 'dates')).toEqual([]);
    const saved = saveBill(d, draft);
    expect(view(billOccurrences(saved.d, '2026-08-01', addDays(TODAY, -1), TODAY))).toEqual(view(billOccurrences(d, '2026-08-01', addDays(TODAY, -1), TODAY)));
    expect(balanceLeft(saved.d, saved.bill, TODAY)).toBe(470000);
    expect(reviewRows(draftFromBill(bill, d, TODAY), d, TODAY).find((r) => r.label === 'Next date')?.value).toMatch(/Feb 17/);
  });

  // Review round 4 (finding 2): a next date before today ended the old rule there and dropped the Dec 17 payment.
  it.each(['2026-12-01', '2026-11-20'])('a next date moved to the past (%s) is refused, so no paid date is dropped', (past) => {
    const { bill, d } = payoffSetup();
    const draft = withAnchor(draftFromBill(bill, d, TODAY), past);
    expect(stepProblems(draft, 'due')).toEqual(['Pick today or a later day for the next date. Past dates stay as they were.']);
    expect(allProblems(draft, false).map((p) => p.step)).toContain('due');
    // Today itself is fine.
    expect(stepProblems(withAnchor(draftFromBill(bill, d, TODAY), TODAY), 'due')).toEqual([]);
  });

  it('a bill paid early (Feb 17 marked before it came) stays paid when the next date moves past it', () => {
    const { bill, d: base } = payoffSetup();
    const d = { ...base, records: [...base.records, paid('bill', bill.id, '2027-02-17')] };
    const after = saveBill(d, withAnchor(draftFromBill(bill, d, TODAY), '2027-03-20'));
    expect(after.bill.schedule.previous?.end).toBe('2027-02-17');
    const all = (x: FinanceData) => view(billOccurrences(x, '2026-08-01', '2027-02-28', TODAY));
    expect(all(after.d)).toEqual(all(d));
    expect(all(after.d).filter((o) => o.status === 'Paid').map((o) => o.date)).toEqual(['2026-10-17', '2026-11-17', '2026-12-17', '2027-02-17']);
    expect(balanceLeft(after.d, after.bill, TODAY)).toBe(balanceLeft(d, bill, TODAY));
    // A new date before that early payment would leave it off the schedule: refused, with the day named.
    const before = withAnchor(draftFromBill(bill, d, TODAY), '2027-02-10');
    expect(stepProblems(before, 'due')).toEqual([]);
    expect(stepProblems(before, 'dates')).toEqual([
      'Your Feb 17 bill is already marked, and this change would drop it. Pick a next date after Feb 17, or undo that mark first.',
    ]);
  });

  it('a save-for-it yearly bill moved from Jun 1 to Jul 1 keeps saving this cycle (review round 4, finding 1)', () => {
    const base = data();
    const bill: Bill = { id: 'bill-fake-yearly', name: 'Fake yearly', amountCents: 90000, billType: 'fixed', saveForIt: true, schedule: { repeats: 'yearly', anchor: '2026-06-01' } };
    const d = { ...base, bills: [bill], records: [] };
    expect(isSaveForItBill(bill)).toBe(true);
    const reserve = (x: FinanceData) => computeCycle(x, cycleContaining(x, TODAY), TODAY).reserves.map((line) => [line.key, line.countedCents]);
    const draft = draftFromBill(bill, d, TODAY);
    expect(draft.anchor).toBe('2027-06-01');
    const after = saveBill(d, withAnchor(draft, '2027-07-01'));
    expect(after.bill.schedule.start).toBe('2027-07-01');
    expect(reserve(after.d)).toEqual(reserve(d));
    expect(reserve(after.d)).toHaveLength(1);
  });

  // Review round 4 (findings 4 and 5): the save path checks the whole stored schedule, previous rules and its size.
  it('a schedule moved many times is refused before it outgrows the database limit, with a plain reason', () => {
    const base = data();
    let bill: Bill = { id: 'bill-fake-moves', name: 'Fake moves', amountCents: 1000, billType: 'fixed', schedule: { repeats: 'monthly', anchor: '2025-01-05', dayOfMonth: 5 } };
    let refused: string[] = [];
    let moves = 0;
    for (; moves < 80; moves += 1) {
      const d = { ...base, bills: [bill], records: [] };
      const today = addDays(bill.schedule.anchor, 1);
      const draft = draftFromBill(bill, d, today);
      const moved = withAnchor(draft, addDays(draft.anchor, 1));
      refused = stepProblems(moved, 'dates');
      if (refused.length > 0) break;
      const schedule = savedSchedule(moved);
      expect(jsonbTextLength(schedule)).toBeLessThanOrEqual(MAX_SCHEDULE_BYTES);
      expect(validateSchedule(schedule)).toEqual([]);
      bill = { ...bill, schedule: schedule as Bill['schedule'] };
    }
    expect(moves).toBeGreaterThan(20);
    expect(refused).toEqual(['This has been changed too many times to save another change. Add it again as a new item instead.']);
  });

  // Review round 5 (finding 1): a typed start on a moved bill re-dated the past (Nov 17 -> Nov 25) or brought back a
  // date the move skipped (Jan 25); on an unmoved bill it dropped every past date, the overdue one included.
  describe('a typed start never moves the past', () => {
    const START_PAST = 'Pick today or a later day for the start. Past dates stay as they were.';
    const all = (x: FinanceData) => view(billOccurrences(x, '2026-08-01', '2027-04-30', TODAY));
    const movedSetup = () => {
      const { bill, d } = payoffSetup();
      return saveBill(d, withAnchor(draftFromBill(bill, d, TODAY), '2027-02-25'));
    };

    it.each([
      ['moved', '2026-11-01', START_PAST],
      ['moved', '2027-01-20', 'This bill has already started. Leave the start empty, or pick Feb 25 or a later day to start again then.'],
      ['unmoved', '2026-11-01', START_PAST],
      ['unmoved', TODAY, 'This bill has already started. Leave the start empty, or pick Feb 17 or a later day to start again then.'],
    ])('%s bill, start %s: refused', (which, start, text) => {
      const { bill, d } = which === 'moved' ? movedSetup() : payoffSetup();
      const draft = { ...draftFromBill(bill, d, TODAY), start };
      expect(stepProblems(draft, 'dates')).toEqual([text]);
      expect(allProblems(draft, false).map((p) => p.step)).toContain('dates');
    });

    it.each(['moved', 'unmoved'])('%s bill, a start after the next date restarts there and keeps every past date', (which) => {
      const before = which === 'moved' ? movedSetup() : payoffSetup();
      const draft = { ...draftFromBill(before.bill, before.d, TODAY), start: '2027-03-01' };
      expect(stepProblems(draft, 'dates')).toEqual([]);
      const after = saveBill(before.d, draft);
      const past = (x: FinanceData) => all(x).filter((o) => compare(o.scheduledDate, TODAY) < 0);
      expect(past(after.d)).toEqual(past(before.d));
      expect(past(after.d).map((o) => o.date)).toEqual(['2026-09-17', '2026-10-17', '2026-11-17', '2026-12-17', '2027-01-17']);
      expect(balanceLeft(after.d, after.bill, TODAY)).toBe(balanceLeft(before.d, before.bill, TODAY));
      // Nothing comes due between today and the new start.
      expect(billOccurrences(after.d, TODAY, '2027-02-28', TODAY)).toEqual([]);
    });

    it('an item not started yet keeps its own start rules: a later or earlier future start is saved as typed', () => {
      const base = data();
      const bill: Bill = { id: 'bill-fake-later', name: 'Fake later', amountCents: 2000, billType: 'fixed', schedule: { repeats: 'monthly', anchor: '2027-03-10', dayOfMonth: 10, start: '2027-03-10' } };
      const d = { ...base, bills: [bill], records: [] };
      const draft = draftFromBill(bill, d, TODAY);
      expect(draft.start).toBe('2027-03-10');
      for (const start of ['2027-02-01', '2027-04-01']) {
        const changed = { ...draft, start };
        expect(stepProblems(changed, 'dates')).toEqual([]);
        expect(savedSchedule(changed)).toStrictEqual({ ...bill.schedule, start });
      }
      expect(stepProblems({ ...draft, start: '2027-01-01' }, 'dates')).toEqual([START_PAST]);
    });

    it('a typed end before today is refused; a stored past end left as it is saves', () => {
      const base = data();
      const bill: Bill = { id: 'bill-fake-term', name: 'Fake term', amountCents: 2000, billType: 'fixed_term', schedule: { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2027-08-17' } };
      const d = { ...base, bills: [bill], records: [] };
      const draft = draftFromBill(bill, d, TODAY);
      expect(stepProblems({ ...draft, end: '2026-12-01' }, 'dates')).toEqual(['Pick today or a later day for the end. Past dates stay as they were.']);
      expect(stepProblems({ ...draft, end: TODAY }, 'dates')).toEqual([]);
      const ended: Bill = { ...bill, schedule: { ...bill.schedule, end: '2026-12-17' } };
      const again = draftFromBill(ended, { ...d, bills: [ended] }, TODAY);
      expect(stepProblems(again, 'dates')).toEqual([]);
      expect(planSave({ ...again, name: 'Fake term renamed' }, { ...d, bills: [ended] }, () => 'x').bill?.schedule).toStrictEqual(ended.schedule);
    });
  });

  // Review round 6 (findings 1 and 2): an ended item shows its stored anchor (long past), so a restart cut the old rule
  // off before its first date (Sep 17, Oct 17, Nov 17 vanished; a contract lost every payday), and a pushed or dropped
  // end brought back the dates between the old end and today as unconfirmed.
  describe('an ended item reopened keeps every past date', () => {
    const termBill: Bill = {
      id: 'bill-fake-ended', name: 'Fake ended term', amountCents: 10000, billType: 'fixed_term',
      schedule: { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2026-11-30' },
    };
    const termSetup = (paidOn: string[] = []): { d: FinanceData; bill: Bill } => {
      const base = data();
      return { bill: termBill, d: { ...base, bills: [termBill], records: paidOn.map((date) => paid('bill', termBill.id, date)) } };
    };
    const past = (x: FinanceData) => view(billOccurrences(x, '2026-08-01', addDays(TODAY, -1), TODAY));
    const ahead = (x: FinanceData, to: string) => view(billOccurrences(x, TODAY, to, TODAY)).map((o) => o.scheduledDate);
    const reopen = {
      'typed start': (draft: Draft): Draft => ({ ...draft, start: '2027-02-01', end: '2027-12-31' }),
      'moved next date': (draft: Draft): Draft => ({ ...withAnchor(draft, '2027-02-17'), end: '2027-12-31' }),
    };

    it.each([
      ['typed start', []],
      ['typed start', ['2026-10-17']],
      ['moved next date', []],
      ['moved next date', ['2026-10-17']],
    ] as const)('a fixed-term bill ended Nov 30, reopened by a %s (paid %j): past dates and the unpaid Nov 17 stay', (how, paidOn) => {
      const before = termSetup([...paidOn]);
      const draft = reopen[how](draftFromBill(before.bill, before.d, TODAY));
      expect(allProblems(draft, false)).toEqual([]);
      const after = saveBill(before.d, draft);
      expect(past(after.d)).toEqual(past(before.d));
      expect(past(after.d).map((o) => o.scheduledDate)).toEqual(['2026-09-17', '2026-10-17', '2026-11-17']);
      expect(past(after.d).filter((o) => o.status === 'Paid').map((o) => o.scheduledDate)).toEqual([...paidOn]);
      // Nothing between today and the restart comes due; the new rule runs from Feb 17 to its new end.
      expect(ahead(after.d, '2027-04-30')).toEqual(['2027-02-17', '2027-03-17', '2027-04-17']);
      // Reopened again, an untouched save stores it byte for byte.
      expect(planSave(draftFromBill(after.bill, after.d, TODAY), after.d, () => 'x').bill?.schedule).toStrictEqual(after.bill.schedule);
    });

    it('moving only the next date past the end is refused (it would have no date at all)', () => {
      const { bill, d } = termSetup();
      const draft = withAnchor(draftFromBill(bill, d, TODAY), '2027-02-17');
      expect(stepProblems(draft, 'dates')).toEqual(['The end date is before the next date. Pick a later end date, or an earlier next date.']);
    });

    const contract: Paycheck = {
      ...(data().paychecks[0] as Paycheck), id: 'pay-fake-ended', holidayRule: 'before', contractInterval: 'biweekly',
      schedule: { repeats: 'contract', anchor: '2026-10-09', start: '2026-10-09', end: '2026-12-31' },
    };
    const contractData = (): FinanceData => ({ ...data(), paychecks: [contract], setAsides: [], records: [] });
    const PAYDAYS = ['2026-10-09', '2026-10-23', '2026-11-06', '2026-11-20', '2026-12-04', '2026-12-18'];

    it.each([
      ['typed start', (draft: Draft): Draft => ({ ...draft, start: '2027-02-01', end: '2027-06-30' }), '2027-02-12'],
      ['moved next date', (draft: Draft): Draft => ({ ...withAnchor(draft, '2027-02-05'), end: '2027-06-30' }), '2027-02-05'],
    ] as const)('an ended contract paycheck reopened by a %s keeps every payday Oct 9 to Dec 18', (_how, change, first) => {
      const d = contractData();
      const draft = change(draftFromPaycheck(contract, d, TODAY));
      expect(allProblems(draft, false)).toEqual([]);
      const after = savePaycheck(d, draft);
      expect(pays(after, '2026-08-01', addDays(TODAY, -1))).toEqual(pays(d, '2026-08-01', addDays(TODAY, -1)));
      expect(pays(after, '2026-08-01', addDays(TODAY, -1)).map((o) => o.scheduledDate)).toEqual(PAYDAYS);
      expect(pays(after, TODAY, '2027-02-28').map((o) => o.scheduledDate)[0]).toBe(first);
      expect(pays(after, TODAY, addDays(first, -1))).toEqual([]);
    });

    it.each([
      ['an end pushed later', { end: '2027-03-31' }, ['2027-02-17', '2027-03-17']],
      ['fixed-term made fixed (no end)', { billType: 'fixed', end: '' }, ['2027-02-17', '2027-03-17', '2027-04-17']],
    ] as const)('%s brings back no date between the old end and today', (_how, changes, next) => {
      const before = termSetup();
      const draft = { ...draftFromBill(before.bill, before.d, TODAY), ...changes } as Draft;
      expect(allProblems(draft, false)).toEqual([]);
      const after = saveBill(before.d, draft);
      expect(past(after.d)).toEqual(past(before.d));
      expect(ahead(after.d, '2027-04-30')).toEqual(next);
    });

    it('a contract extended from Dec 31 to Mar 31 does not re-add the Jan 1 and Jan 15 pay', () => {
      const d = contractData();
      const after = savePaycheck(d, { ...draftFromPaycheck(contract, d, TODAY), end: '2027-03-31' });
      expect(pays(after, '2026-08-01', addDays(TODAY, -1))).toEqual(pays(d, '2026-08-01', addDays(TODAY, -1)));
      expect(pays(after, '2026-08-01', '2027-02-28').map((o) => o.scheduledDate)).toEqual([...PAYDAYS, '2027-01-29', '2027-02-12', '2027-02-26']);
    });

    it('a changed rule on an ended bill (new month day, new end) keeps the past on the old day', () => {
      const before = termSetup();
      const after = saveBill(before.d, { ...draftFromBill(before.bill, before.d, TODAY), dayOfMonth: '20', end: '2027-03-31' });
      expect(past(after.d)).toEqual(past(before.d));
      expect(ahead(after.d, '2027-03-31')).toEqual(['2027-01-20', '2027-02-20', '2027-03-20']);
    });

    it('one-time items: a past one made monthly keeps its date; a repeating one made one-time may not take a past date', () => {
      const base = data();
      const once: Bill = { id: 'bill-fake-once', name: 'Fake once', amountCents: 3000, billType: 'fixed', schedule: { repeats: 'one_time', anchor: '2026-09-17' } };
      const d = { ...base, bills: [once], records: [] };
      const monthly = saveBill(d, { ...draftFromBill(once, d, TODAY), repeats: 'monthly', dayOfMonth: '17' });
      expect(past(monthly.d)).toEqual(past(d));
      expect(ahead(monthly.d, '2027-03-31')).toEqual(['2027-02-17', '2027-03-17']);
      // A one-time item's own date may still be corrected into the past.
      const corrected = saveBill(d, withAnchor(draftFromBill(once, d, TODAY), '2026-09-20'));
      expect(past(corrected.d).map((o) => o.scheduledDate)).toEqual(['2026-09-20']);
      const ended = termSetup();
      const madeOnce = { ...draftFromBill(ended.bill, ended.d, TODAY), repeats: 'one_time', billType: 'one_time' } as Draft;
      expect(stepProblems(madeOnce, 'due')).toEqual(['Pick today or a later day for the next date. Past dates stay as they were.']);
    });
  });

  // Review round 7: an ended item opened in Edit showed its stored first date as "Next date" (Sep 17, long past).
  // Nothing it stores changes: the form still holds the stored anchor, and an untouched save is byte for byte.
  describe('an ended item shows no old next date', () => {
    const termBill: Bill = {
      id: 'bill-fake-ended7', name: 'Fake ended plan', amountCents: 10000, billType: 'fixed_term',
      schedule: { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2026-11-30' },
    };
    const contract: Paycheck = {
      ...(data().paychecks[0] as Paycheck), id: 'pay-fake-ended7', holidayRule: 'before', contractInterval: 'biweekly',
      schedule: { repeats: 'contract', anchor: '2026-10-09', start: '2026-10-09', end: '2026-12-31' },
    };
    const withBill = (b: Bill): FinanceData => ({ ...data(), bills: [b], records: [] });
    // `null`: no clock (reviewRows without today).
    const nextRow = (draft: Draft, d: FinanceData, today: string | null = TODAY) =>
      reviewRows(draft, d, today ?? undefined).find((r) => r.label === 'Next date')?.value;

    it('an untouched ended fixed-term bill says when it ended, and saves byte for byte', () => {
      const d = withBill(termBill);
      const draft = draftFromBill(termBill, d, TODAY);
      expect(nextRow(draft, d)).toBe('Ended Mon Nov 30, 2026');
      // The form keeps the stored date (the restart rules read it); only what is shown changes.
      expect(draft.anchor).toBe('2026-09-17');
      expect(endedWithNoNext(draft)).toBe('2026-11-30');
      expect(planSave({ ...draft, name: 'Fake renamed' }, d, () => 'x').bill?.schedule).toStrictEqual(termBill.schedule);
    });

    it('an ended contract paycheck says when it ended', () => {
      const d = { ...data(), paychecks: [contract], setAsides: [], records: [] };
      const draft = draftFromPaycheck(contract, d, TODAY);
      expect(nextRow(draft, d)).toBe('Ended Thu Dec 31, 2026');
      expect(endedWithNoNext(draft)).toBe('2026-12-31');
    });

    it('reopened (a later end), the Review shows the real next date again', () => {
      const d = withBill(termBill);
      const draft = { ...draftFromBill(termBill, d, TODAY), end: '2027-12-31' };
      expect(nextRow(draft, d)).toBe('Wed Feb 17, 2027');
      // Still ended as stored: the form hint reads the stored schedule, not the draft.
      expect(endedWithNoNext(draft)).toBe('2026-11-30');
    });

    it('a fixed-term bill with no date left before its end (end still ahead) says so', () => {
      const last: Bill = { ...termBill, id: 'bill-fake-last7', schedule: { ...termBill.schedule, end: '2027-01-20' } };
      const d = withBill(last);
      const draft = draftFromBill(last, d, TODAY);
      expect(nextRow(draft, d)).toBe('None left: it ends Wed Jan 20, 2027');
      expect(endedWithNoNext(draft)).toBe('2027-01-20');
    });

    it('a new fixed-term bill entered with a past end says it ended; one with a date ahead is untouched', () => {
      const d = data();
      const ended = withBillType(bill({ anchor: '2026-09-17', dayOfMonth: '17', end: '2026-11-30' }), 'fixed_term');
      expect(nextRow(ended, d)).toBe('Ended Mon Nov 30, 2026');
      expect(endedWithNoNext(ended)).toBeUndefined();
      const running = withBillType(bill({ anchor: '2027-02-17', dayOfMonth: '17', end: '2027-11-30' }), 'fixed_term');
      expect(nextRow(running, d)).toBe('Wed Feb 17, 2027');
      // Without today (no clock), the row shows the date as typed, as before.
      expect(nextRow(ended, d, null)).toBe('Thu Sep 17, 2026');
    });

    it('running items, one-time and irregular items keep their rows as before', () => {
      const d = data();
      const running = d.bills.find((b) => b.schedule.repeats === 'monthly' && b.schedule.end === undefined) as Bill;
      const draft = draftFromBill(running, d, TODAY);
      expect(nextRow(draft, d)).not.toMatch(/Ended|None left/);
      expect(endedWithNoNext(draft)).toBeUndefined();
      const once: Bill = { id: 'bill-fake-once7', name: 'Fake once', amountCents: 3000, billType: 'fixed', schedule: { repeats: 'one_time', anchor: '2026-09-17' } };
      const onceData = withBill(once);
      expect(reviewRows(draftFromBill(once, onceData, TODAY), onceData, TODAY).find((r) => r.label === 'Date')?.value).toBe('Thu Sep 17, 2026');
      expect(endedWithNoNext(draftFromBill(once, onceData, TODAY))).toBeUndefined();
    });
  });

  // Review round 8 (two follow-ups of round 7): a past one-time or irregular item made to repeat takes today's weekday
  // (its old date has no rule to borrow one from), and an irregular date moved before today is refused like any other.
  describe('round 8: an old one-time date lends no weekday, and an irregular date is not moved into the past', () => {
    // Thu Sep 17 2026 is long past on TODAY (Mon Jan 18 2027).
    const once: Bill = { id: 'bill-fake-once8', name: 'Fake once8', amountCents: 3000, billType: 'fixed', schedule: { repeats: 'one_time', anchor: '2026-09-17' } };
    const onceData = (): FinanceData => ({ ...data(), bills: [once], records: [] });
    const ahead = (x: FinanceData, to: string) => view(billOccurrences(x, TODAY, to, TODAY)).map((o) => o.scheduledDate);
    const past = (x: FinanceData) => view(billOccurrences(x, '2026-08-01', addDays(TODAY, -1), TODAY)).map((o) => o.scheduledDate);

    it('a past one-time bill made weekly starts on today, not on the old Thursday, and keeps its past date', () => {
      const d = onceData();
      const draft = withRepeats(draftFromBill(once, d, TODAY), 'weekly');
      expect(draft.anchor).toBe(TODAY);
      expect(allProblems(draft, false)).toEqual([]);
      const after = saveBill(d, draft);
      expect(ahead(after.d, '2027-02-01')).toEqual(['2027-01-18', '2027-01-25', '2027-02-01']);
      expect(past(after.d)).toEqual(['2026-09-17']);
    });

    it('made monthly (by the type step or the repeat step) the month day follows today, not the old 17th', () => {
      const d = onceData();
      const byType = withBillType(draftFromBill(once, d, TODAY), 'fixed');
      expect(byType).toMatchObject({ repeats: 'monthly', anchor: TODAY, dayOfMonth: '18' });
      const byRepeat = withRepeats(draftFromBill(once, d, TODAY), 'monthly');
      expect(byRepeat).toMatchObject({ anchor: TODAY, dayOfMonth: '18' });
      expect(ahead(saveBill(d, byRepeat).d, '2027-03-31')).toEqual(['2027-01-18', '2027-02-18', '2027-03-18']);
    });

    it('a date the person already moved is theirs: the weekday follows it', () => {
      const d = onceData();
      const moved = withRepeats(withAnchor(draftFromBill(once, d, TODAY), '2027-02-11'), 'weekly');
      expect(moved.anchor).toBe('2027-02-11');
      expect(ahead(saveBill(d, moved).d, '2027-02-25')).toEqual(['2027-02-11', '2027-02-18', '2027-02-25']);
    });

    it('looking at a repeat rule and going back puts the stored date back, so an untouched save stays byte for byte', () => {
      const d = onceData();
      const start = draftFromBill(once, d, TODAY);
      const back = withRepeats(withRepeats(start, 'weekly'), 'one_time');
      expect(back.anchor).toBe('2026-09-17');
      expect(planSave(back, d, () => 'x').bill?.schedule).toStrictEqual(once.schedule);
      // A one-time date the person typed as today is not turned back while the rule stays one-time.
      const typed = withAnchor(start, TODAY);
      expect(withRepeats(typed, 'one_time').anchor).toBe(TODAY);
    });

    it('a one-time bill still ahead keeps its date when made weekly', () => {
      const later: Bill = { ...once, id: 'bill-fake-later8', schedule: { repeats: 'one_time', anchor: '2027-02-11' } };
      const d = { ...data(), bills: [later], records: [] };
      expect(withRepeats(draftFromBill(later, d, TODAY), 'weekly').anchor).toBe('2027-02-11');
    });

    it('a past irregular paycheck made weekly takes today too (same class), and back again restores it', () => {
      const { paycheck, d } = paycheckSetup({ repeats: 'irregular', anchor: '2026-09-17' }, []);
      const weekly = withRepeats(draftFromPaycheck(paycheck, d, TODAY), 'weekly');
      expect(weekly.anchor).toBe(TODAY);
      expect(allProblems(weekly, false)).toEqual([]);
      const back = withRepeats(weekly, 'irregular');
      expect(back.anchor).toBe('2026-09-17');
      expect(allProblems(back, false)).toEqual([]);
      expect(planSave(back, d, () => 'x').paycheck?.schedule).toStrictEqual(paycheck.schedule);
    });

    const weeklyPay = () => paycheckSetup({ repeats: 'weekly', anchor: '2026-08-21', start: '2026-08-21' }, []);

    it('an irregular date moved before today is refused in plain words, on the step that picks irregular', () => {
      const { paycheck, d } = weeklyPay();
      const draft = { ...withAnchor(draftFromPaycheck(paycheck, d, TODAY), '2027-01-05'), repeats: 'irregular' } as Draft;
      expect(stepProblems(draft, 'repeats')).toEqual(['Pick today or a later day for the next date, or choose another repeat. Past dates stay as they were.']);
      expect(allProblems(draft, false).map((p) => p.step)).toEqual(['repeats']);
    });

    it('an irregular date today or later, or left as shown, is not refused; neither is an untouched irregular item', () => {
      const { paycheck, d } = weeklyPay();
      const fine = { ...withAnchor(draftFromPaycheck(paycheck, d, TODAY), '2027-01-20'), repeats: 'irregular' } as Draft;
      expect(allProblems(fine, false)).toEqual([]);
      const asShown = { ...draftFromPaycheck(paycheck, d, TODAY), repeats: 'irregular' } as Draft;
      expect(allProblems(asShown, false)).toEqual([]);
      const stored = paycheckSetup({ repeats: 'irregular', anchor: '2026-09-17' }, []);
      const untouched = { ...draftFromPaycheck(stored.paycheck, stored.d, TODAY), name: 'Renamed' };
      expect(allProblems(untouched, false)).toEqual([]);
      expect(planSave(untouched, stored.d, () => 'x').paycheck?.schedule).toStrictEqual(stored.paycheck.schedule);
    });
  });

  // Review round 5 (finding 3): a stored every-N-months schedule without a count blocked every edit, even a rename.
  it('a stored schedule the form cannot change is not re-judged: a rename saves it byte for byte', () => {
    const base = data();
    const bill: Bill = { id: 'bill-fake-nocount', name: 'Fake no count', amountCents: 2000, billType: 'fixed', schedule: { repeats: 'every_n_months', anchor: '2026-10-05', dayOfMonth: 5 } };
    const d = { ...base, bills: [bill], records: [] };
    expect(validateSchedule(bill.schedule)).not.toEqual([]);
    const draft = { ...draftFromBill(bill, d, TODAY), name: 'Fake renamed' };
    expect(draft.everyMonths).toBe('1');
    expect(allProblems(draft, false)).toEqual([]);
    expect(planSave(draft, d, () => 'x').bill?.schedule).toStrictEqual(bill.schedule);
  });
});
