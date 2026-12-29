import { describe, expect, it } from 'vitest';
import { makeSampleData, type FinanceData } from '../../domain';
import { NEW_ACCOUNT, allProblems, blankDraft, draftFromBill, draftFromPaycheck, planSave, stepProblems, stepsFor, withBillType, type Draft } from './draft';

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
