import { describe, expect, it } from 'vitest';
import { SAMPLE_PRESETS, compare, makeSampleData, occurrencesBetween, type Bill, type ContractInterval, type FinanceData, type Paycheck, type Schedule } from '../../domain';
import { describeSchedule } from '../bills/model';
import { reviewRows } from './Review';
import {
  NEW_ACCOUNT,
  allProblems,
  blankDraft,
  draftFromBill,
  draftFromPaycheck,
  planSave,
  savedSchedule,
  nextScheduledDate,
  stepProblems,
  stepsFor,
  withAnchor,
  withBillType,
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
    occurrencesBetween(kind === 'bill' ? { ...schedule, start: schedule.start ?? schedule.anchor } : schedule, from, to, interval);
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

  it('moving the next date after the roll restarts the bill there: nothing comes due between today and it', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-09-17' });
    const moved = savedSchedule(withAnchor(draftFromBill(bill, d, TODAY), '2027-05-17'));
    expect(moved).toStrictEqual({ repeats: 'monthly', anchor: '2027-05-17', dayOfMonth: 17 });
    expect(lands('bill', moved, TODAY, '2027-06-30')).toEqual(['2027-05-17', '2027-06-17']);
    // A stored past start is hidden, and dropped too when the date moves (else Feb to Apr would still come due).
    const started = billWith({ repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17' });
    const draft = draftFromBill(started.bill, started.d, TODAY);
    expect(draft.start).toBe('');
    expect(row(draft, started.d, 'Starts')).toBe('Already started');
    const restarted = withAnchor(draft, '2027-05-17');
    expect(lands('bill', savedSchedule(restarted), TODAY, '2027-06-30')).toEqual(['2027-05-17', '2027-06-17']);
    expect(row(restarted, started.d, 'Starts')).toBe('No start date');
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
    // A new month day keeps the phase too (not a restart that would drop the past).
    const newDay = savedSchedule({ ...draft, dayOfMonth: '20' });
    expect([newDay.anchor, newDay.start, newDay.dayOfMonth]).toEqual(['2026-03-31', '2026-03-31', 20]);
  });

  it('a new repeat rule restarts from the date shown when the old anchor would not land on it', () => {
    const { bill, d } = billWith({ repeats: 'monthly', anchor: '2026-09-17' });
    const weekly = savedSchedule({ ...draftFromBill(bill, d, TODAY), repeats: 'weekly' });
    expect(weekly.anchor).toBe('2027-02-17');
    expect(lands('bill', weekly, TODAY, '2027-02-28')).toEqual(['2027-02-17', '2027-02-24']);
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
