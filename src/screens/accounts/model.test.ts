import { describe, expect, it } from 'vitest';
import {
  cycleContaining,
  estimatePayoff,
  makeSampleData,
  paycheckOccurrences,
  paycheckSplit,
  projectAccounts,
  type Account,
  type FinanceData,
} from '../../domain';
import {
  accountRows,
  aprWords,
  balanceWords,
  canSplit,
  checkBalanceDraft,
  cycleLastDay,
  describePayoff,
  formatDay,
  isShort,
  parseBalanceInput,
  payoffRows,
  splitDraftOf,
  splitRows,
  withSplit,
  withoutBalance,
} from './model';

const TODAY = '2027-01-18';
const basic = makeSampleData(TODAY, 'basic');
const loans = makeSampleData(TODAY, 'cards-and-loans');

describe('accountRows', () => {
  it('uses the domain projection and nothing else', () => {
    const cycle = cycleContaining(basic, TODAY);
    const rows = accountRows(basic, cycle, TODAY);
    const expected = projectAccounts(basic, cycle, TODAY);
    expect(rows.map((row) => row.account.id)).toEqual(basic.accounts.map((account) => account.id));
    for (const row of rows) {
      expect(row.projection).toEqual(expected.find((entry) => entry.accountId === row.account.id));
    }
  });
  it('leaves an account with no balance without a projection, and marks cards and loans as debt', () => {
    const data: FinanceData = { ...loans, accounts: [...loans.accounts, { id: 'bare', nickname: 'Bare', type: 'savings' }] };
    const rows = accountRows(data, cycleContaining(data, TODAY), TODAY);
    expect(rows.find((row) => row.account.id === 'bare')?.projection).toBeUndefined();
    expect(rows.find((row) => row.account.id === 'sample-visa')?.debt).toBe(true);
    expect(rows.find((row) => row.account.id === 'sample-checking')?.debt).toBe(false);
  });
  it('flags a balance older than 30 days as old', () => {
    const rows = accountRows(loans, cycleContaining(loans, TODAY), TODAY);
    expect(rows.find((row) => row.account.id === 'sample-car-loan')?.old).toBe(true);
    expect(rows.find((row) => row.account.id === 'sample-visa')?.old).toBe(false);
  });
  it('tags only a money account that would go below zero as short', () => {
    const rows = accountRows(basic, cycleContaining(basic, TODAY), TODAY);
    const row = rows[0] as NonNullable<(typeof rows)[0]>;
    expect(isShort(row)).toBe(false);
    const negative = { ...row, projection: { ...(row.projection as NonNullable<typeof row.projection>), projectedCents: -1 } };
    expect(isShort(negative)).toBe(true);
    expect(isShort({ ...negative, debt: true })).toBe(false);
    expect(isShort({ ...row, projection: undefined })).toBe(false);
  });
});

describe('words', () => {
  it('says the balance and its date, or that none is typed in', () => {
    const rows = accountRows(loans, cycleContaining(loans, TODAY), TODAY);
    const visa = rows.find((row) => row.account.id === 'sample-visa') as NonNullable<(typeof rows)[0]>;
    expect(balanceWords(visa, TODAY)).toBe('Owed $800.00 on Jan 13');
    const bare = { account: { id: 'x', nickname: 'X', type: 'cash' as const }, debt: false, old: false };
    expect(balanceWords(bare, TODAY)).toBe('No balance typed in yet');
  });
  it('shows the year only when it is not this year', () => {
    expect(formatDay('2027-03-04', TODAY)).toBe('Mar 4');
    expect(formatDay('2031-03-04', TODAY)).toBe('Mar 4, 2031');
  });
  it('the last day of a cycle is the day before its end', () => {
    expect(cycleLastDay(cycleContaining(basic, TODAY))).toBe('2027-01-28');
  });
});

describe('balance form', () => {
  const checking: Account = { id: 'c', nickname: 'Check', type: 'checking' };
  const card: Account = { id: 'v', nickname: 'Card', type: 'credit_card' };
  it('parses dollars, a dollar sign and (for money accounts only) a leading minus', () => {
    expect(parseBalanceInput('2,500.5', false)).toBe(250050);
    expect(parseBalanceInput('$12', false)).toBe(1200);
    expect(parseBalanceInput('-12.50', true)).toBe(-1250);
    expect(parseBalanceInput('-12.50', false)).toBeNull();
    expect(parseBalanceInput('12.345', false)).toBeNull();
    expect(parseBalanceInput('abc', true)).toBeNull();
    expect(parseBalanceInput('-', true)).toBeNull();
  });
  it('builds the account with its balance and date, keeping every other field', () => {
    const result = checkBalanceDraft({ ...checking, last4: '1234' }, '250.00', '2027-01-10', TODAY);
    expect(result).toEqual({ ok: true, account: { ...checking, last4: '1234', balanceCents: 25000, balanceAsOf: '2027-01-10' } });
  });
  it('says in plain words what is wrong', () => {
    const bad = (account: Account, amount: string, asOf: string) => {
      const result = checkBalanceDraft(account, amount, asOf, TODAY);
      return result.ok ? null : result.problem;
    };
    expect(bad(checking, 'x', TODAY)).toMatch(/Type the balance/);
    expect(bad(card, 'x', TODAY)).toMatch(/what you owe/);
    expect(bad(card, '-5', TODAY)).toMatch(/what you owe/);
    expect(bad(checking, '5', '')).toMatch(/Pick the date/);
    expect(bad(checking, '5', '2027-02-30')).toMatch(/Pick the date/);
    expect(bad(checking, '5', '2027-01-19')).toMatch(/future/);
    expect(bad(checking, '5', TODAY)).toBeNull();
  });
  it('clears a balance without touching the rest', () => {
    const cleared = withoutBalance({ ...checking, last4: '9', balanceCents: 5, balanceAsOf: TODAY });
    expect(cleared).toEqual({ ...checking, last4: '9' });
    expect('balanceCents' in cleared).toBe(false);
  });
});

describe('splitRows', () => {
  it('lists the domain split of the paycheck in the cycle', () => {
    const cycle = cycleContaining(basic, TODAY);
    const [row] = splitRows(basic, cycle, TODAY);
    const occurrence = paycheckOccurrences(basic, cycle.start, cycleLastDay(cycle), TODAY)[0] as NonNullable<ReturnType<typeof paycheckOccurrences>[0]>;
    const parts = paycheckSplit(basic, occurrence, TODAY);
    expect(row?.occurrence?.date).toBe(occurrence.date);
    expect(row?.parts.map((part) => part.amountCents)).toEqual(parts.map((part) => part.amountCents));
    expect(row?.parts.map((part) => part.kind)).toEqual(['setaside', 'remainder']);
    expect(row?.parts[0]?.accountName).toBe('Sample Groceries Fund');
    expect(row?.isSplit).toBe(true);
    // The parts add up to the paycheck.
    expect(row?.parts.reduce((total, part) => total + part.amountCents, 0)).toBe(occurrence.amountCents);
  });
  it('carries the icon and color of the set-aside behind a split part, and nothing for the other parts', () => {
    const styled: FinanceData = { ...basic, setAsides: basic.setAsides.map((setAside) => ({ ...setAside, icon: 'cart', color: 'teal' })) };
    const [row] = splitRows(styled, cycleContaining(styled, TODAY), TODAY);
    expect(row?.parts[0]?.look).toMatchObject({ icon: 'cart', color: 'teal' });
    expect(row?.parts[1]?.look).toBeUndefined();
  });
  it('shows one whole-paycheck part when nothing is split', () => {
    const data: FinanceData = { ...basic, setAsides: [] };
    const [row] = splitRows(data, cycleContaining(data, TODAY), TODAY);
    expect(row?.parts).toHaveLength(1);
    expect(row?.parts[0]?.kind).toBe('remainder');
    expect(row?.isSplit).toBe(false);
  });
  it('lists no parts when the paycheck has no payday in the cycle, and never for an irregular one', () => {
    const irregular: FinanceData = {
      ...basic,
      paychecks: [...basic.paychecks, { id: 'odd', name: 'Odd Job', amountCents: 5000, schedule: { repeats: 'irregular', anchor: TODAY }, holidayRule: 'before' }],
    };
    const rows = splitRows(irregular, cycleContaining(irregular, TODAY), TODAY);
    expect(rows.find((row) => row.paycheck.id === 'odd')?.parts).toEqual([]);
    expect(canSplit(irregular.paychecks[1] as NonNullable<(typeof irregular.paychecks)[1]>)).toBe(false);
    expect(canSplit(basic.paychecks[0] as NonNullable<(typeof basic.paychecks)[0]>)).toBe(true);
  });
});

describe('split settings', () => {
  const paycheck = basic.paychecks[0] as NonNullable<(typeof basic.paychecks)[0]>;
  it('reads and applies the cover-bills and remainder choices', () => {
    expect(splitDraftOf(paycheck)).toEqual({ coverBills: false, remainderAccountId: '' });
    const set = withSplit(paycheck, { coverBills: true, remainderAccountId: 'sample-savings' });
    expect(set.coverBills).toBe(true);
    expect(set.remainderAccountId).toBe('sample-savings');
    expect(splitDraftOf(set)).toEqual({ coverBills: true, remainderAccountId: 'sample-savings' });
  });
  it('leaves the optional fields off at their defaults, so a reset really resets', () => {
    const set = withSplit(paycheck, { coverBills: true, remainderAccountId: 'sample-savings' });
    const reset = withSplit(set, { coverBills: false, remainderAccountId: '' });
    expect(reset).toEqual(paycheck);
    expect('coverBills' in reset).toBe(false);
    expect('remainderAccountId' in withSplit(paycheck, { coverBills: false, remainderAccountId: paycheck.depositAccountId as string })).toBe(false);
  });
  it('a saved split changes the domain split: cover-bills adds a part, a remainder account moves the rest', () => {
    const next = withSplit(paycheck, { coverBills: true, remainderAccountId: 'sample-savings' });
    const data: FinanceData = { ...basic, paychecks: [next] };
    const [row] = splitRows(data, cycleContaining(data, TODAY), TODAY);
    expect(row?.parts.map((part) => part.kind)).toEqual(['setaside', 'coverBills', 'remainder']);
    expect(row?.parts.at(-1)?.accountName).toBe('Sample Savings');
  });
});

describe('payoffRows', () => {
  it('lists every bill that pays an account with the domain balance and estimate', () => {
    const rows = payoffRows(loans, TODAY);
    expect(rows.map((row) => row.bill.id).sort()).toEqual(['sample-car-loan-payment', 'sample-student-loan-payment', 'sample-visa-payment']);
    const car = rows.find((row) => row.bill.id === 'sample-car-loan-payment') as NonNullable<(typeof rows)[0]>;
    expect(car.estimate).toEqual(estimatePayoff(loans, car.bill, TODAY));
    expect(car.leftCents).toBeLessThanOrEqual(1500000);
  });
  it('lists nothing when no bill pays an account', () => {
    expect(payoffRows(basic, TODAY)).toEqual([]);
  });
  it('describes each kind of estimate in one plain sentence', () => {
    const rows = payoffRows(loans, TODAY);
    const car = rows.find((row) => row.bill.id === 'sample-car-loan-payment') as NonNullable<(typeof rows)[0]>;
    expect(car.estimate.kind).toBe('date');
    expect(describePayoff(car)).toMatch(/^Paid off around [A-Z][a-z]{2} \d{1,2}, \d{4}, after \d+ payments\.$/);
    expect(describePayoff({ ...car, estimate: { kind: 'paid_off' } })).toBe('Nothing left to pay.');
    expect(describePayoff({ ...car, estimate: { kind: 'never' } })).toMatch(/does not pay off in 50 years/);
    expect(describePayoff({ ...car, estimate: { kind: 'date', date: '2027-02-01', payments: 1, balanceCents: 5 } })).toMatch(/after 1 payment\./);
    expect(describePayoff({ ...car, estimate: { kind: 'unknown' }, bill: { ...car.bill, paused: true } })).toMatch(/paused/);
    expect(describePayoff({ ...car, estimate: { kind: 'unknown' }, account: { id: 'a', nickname: 'A', type: 'loan' } })).toMatch(/Type the balance/);
    expect(describePayoff({ ...car, estimate: { kind: 'unknown' } })).toBe('No payoff date yet.');
  });
  it('words the interest rate', () => {
    expect(aprWords({ id: 'b', name: 'B', amountCents: 1, schedule: { repeats: 'monthly', anchor: TODAY }, apr: 6.5 })).toBe('6.5% a year');
    expect(aprWords({ id: 'b', name: 'B', amountCents: 1, schedule: { repeats: 'monthly', anchor: TODAY } })).toBe('No interest rate set');
  });
});
