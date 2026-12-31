import { describe, expect, it } from 'vitest';
import { SAMPLE_PRESETS, compare, makeSampleData, occurrencesBetween, type ContractInterval, type FinanceData, type Paycheck, type Schedule } from '../../domain';
import {
  NEW_ACCOUNT,
  allProblems,
  blankDraft,
  buildSchedule,
  draftFromBill,
  draftFromPaycheck,
  planSave,
  rollAnchorForward,
  stepProblems,
  stepsFor,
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

describe('editing a stored item prefills the NEXT date, never a past one', () => {
  const sameDates = (kind: 'bill' | 'paycheck', before: Schedule, after: Schedule, from: string, to: string, interval?: ContractInterval): void => {
    const lands = (schedule: Schedule): string[] =>
      occurrencesBetween(kind === 'bill' ? { ...schedule, start: schedule.start ?? schedule.anchor } : schedule, from, to, interval);
    expect(lands(after)).toEqual(lands(before));
  };

  it('every sample preset: the prefilled date is on or after today and the item lands on exactly the same dates', () => {
    for (const preset of SAMPLE_PRESETS) {
      const d = makeSampleData(TODAY, preset);
      for (const stored of d.bills) {
        const draft = draftFromBill(stored, d, TODAY);
        if (stored.schedule.repeats !== 'one_time') expect(compare(draft.anchor, TODAY), `${preset} ${stored.name}`).toBeGreaterThanOrEqual(0);
        sameDates('bill', stored.schedule, buildSchedule(draft), '2024-01-01', '2030-12-31');
      }
      for (const stored of d.paychecks) {
        const draft = draftFromPaycheck(stored, d, TODAY);
        if (stored.schedule.repeats !== 'one_time' && stored.schedule.repeats !== 'irregular') {
          expect(compare(draft.anchor, TODAY), `${preset} ${stored.name}`).toBeGreaterThanOrEqual(0);
        }
        sameDates('paycheck', stored.schedule, buildSchedule(draft), '2024-01-01', '2030-12-31', stored.contractInterval);
      }
    }
  });

  it('a bill keeps its old first date as its start, so nothing appears before it', () => {
    const rolled = rollAnchorForward({ repeats: 'monthly', anchor: '2026-03-31' }, 'bill', TODAY);
    expect(rolled).toEqual({ repeats: 'monthly', anchor: '2027-01-31', start: '2026-03-31', dayOfMonth: 31 });
    sameDates('bill', { repeats: 'monthly', anchor: '2026-03-31' }, rolled, '2025-01-01', '2030-12-31');
  });

  it('a clamp that would change the dates is skipped: Feb 29 every year, the 31st landing on a short month', () => {
    const leap = rollAnchorForward({ repeats: 'yearly', anchor: '2024-02-29' }, 'bill', TODAY);
    expect(leap.anchor).toBe('2028-02-29');
    sameDates('bill', { repeats: 'yearly', anchor: '2024-02-29' }, leap, '2024-01-01', '2040-12-31');
    const contract = { repeats: 'contract' as const, anchor: '2026-08-31', end: '2027-12-31' };
    const rolled = rollAnchorForward(contract, 'paycheck', '2027-02-10', 'monthly');
    expect(rolled.anchor).toBe('2027-03-31');
    sameDates('paycheck', contract, rolled, '2026-01-01', '2028-12-31', 'monthly');
  });

  it('a date already ahead, a one-time item and an irregular paycheck keep their stored date', () => {
    expect(rollAnchorForward({ repeats: 'monthly', anchor: '2027-02-03' }, 'bill', TODAY).anchor).toBe('2027-02-03');
    expect(rollAnchorForward({ repeats: 'one_time', anchor: '2026-05-01' }, 'bill', TODAY).anchor).toBe('2026-05-01');
    expect(rollAnchorForward({ repeats: 'irregular', anchor: '2026-05-01' }, 'paycheck', TODAY).anchor).toBe('2026-05-01');
  });

  it('a twice-a-month schedule with no stored days prefills the domain defaults, the 1st and the 15th', () => {
    const d = data();
    const first = d.paychecks[0] as Paycheck;
    const stored: Paycheck = { ...first, schedule: { repeats: 'semimonthly', anchor: '2026-12-09' } };
    const draft = draftFromPaycheck(stored, { ...d, paychecks: [stored] }, TODAY);
    expect([draft.dayOfMonth, draft.secondDayOfMonth]).toEqual(['1', '15']);
    sameDates('paycheck', stored.schedule, buildSchedule(draft), '2026-01-01', '2028-12-31');
  });
});
