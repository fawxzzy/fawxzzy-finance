import { describe, expect, it } from 'vitest';
import { cycleContaining } from '../cycles';
import {
  isBalanceOld,
  isDebtAccount,
  isValidLast4,
  OLD_BALANCE_DAYS,
  paycheckSplit,
  projectAccounts,
} from '../accounts';
import { paycheckOccurrences } from '../occurrences';
import type { Account, FinanceData, Occurrence } from '../types';
import { checking, emptyData, goldenData, GOLDEN_TODAY, monthlyBill, record, savings, visa } from './fixtures';

const AS_OF = '2027-01-14';
const withBalances = (extra: Partial<FinanceData> = {}): FinanceData => {
  const base = goldenData();
  return goldenData({
    accounts: [
      { ...checking, balanceCents: 100000, balanceAsOf: AS_OF },
      { ...savings, balanceCents: 50000, balanceAsOf: AS_OF },
      { ...visa, balanceCents: 20000, balanceAsOf: AS_OF },
    ],
    bills: base.bills,
    ...extra,
  });
};
const projected = (data: FinanceData, today = GOLDEN_TODAY) =>
  Object.fromEntries(projectAccounts(data, cycleContaining(data, GOLDEN_TODAY), today).map((p) => [p.accountId, p.projectedCents]));
const firstPaycheck = (data: FinanceData, today = GOLDEN_TODAY): Occurrence =>
  paycheckOccurrences(data, '2027-01-15', '2027-01-15', today)[0] as Occurrence;

describe('account helpers', () => {
  it('last4 is one to four digits and never a longer number', () => {
    expect(['1', '1234', '0042'].every(isValidLast4)).toBe(true);
    expect(['', '12345', '12a4', ' 123', '1234567890123456'].some(isValidLast4)).toBe(false);
  });

  it('cards and loans are debt accounts', () => {
    expect(isDebtAccount(visa)).toBe(true);
    expect(isDebtAccount({ id: 'l', nickname: 'Test loan', type: 'loan' })).toBe(true);
    expect([checking, savings, { id: 'c', nickname: 'Test cash', type: 'cash' as const }].some(isDebtAccount)).toBe(false);
  });

  it('a balance is old only after more than 30 days', () => {
    const account: Account = { ...checking, balanceCents: 1, balanceAsOf: '2027-01-01' };
    expect(OLD_BALANCE_DAYS).toBe(30);
    expect(isBalanceOld(account, '2027-01-31')).toBe(false);
    expect(isBalanceOld(account, '2027-02-01')).toBe(true);
    expect(isBalanceOld({ ...account, balanceAsOf: undefined }, '2030-01-01')).toBe(false);
    expect(isBalanceOld({ ...account, balanceCents: undefined }, '2030-01-01')).toBe(false);
  });
});

describe('paycheckSplit', () => {
  it('golden: the set-aside goes to savings and the rest to the deposit account', () => {
    const data = goldenData();
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY)).toEqual([
      { kind: 'setaside', label: 'Test Groceries', setAsideId: 'groceries', accountId: 'savings', amountCents: 20000 },
      { kind: 'remainder', label: 'What is left', accountId: 'checking', amountCents: 180000 },
    ]);
  });

  it('without a split the whole paycheck lands in the deposit account', () => {
    const data = goldenData({ setAsides: [] });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY)).toEqual([
      { kind: 'remainder', label: 'What is left', accountId: 'checking', amountCents: 200000 },
    ]);
  });

  it('a paycheck with no deposit account has a remainder with no account', () => {
    const data = goldenData({ setAsides: [] });
    const paycheck = { ...(data.paychecks[0] as FinanceData['paychecks'][number]), depositAccountId: undefined };
    const detached = { ...data, paychecks: [paycheck] };
    const [part] = paycheckSplit(detached, firstPaycheck(detached), GOLDEN_TODAY);
    expect(part).toEqual({ kind: 'remainder', label: 'What is left', amountCents: 200000 });
  });

  it('covers this cycle’s bills from the deposit account, then the remainder', () => {
    const base = goldenData();
    const data = goldenData({ paychecks: [{ ...(base.paychecks[0] as FinanceData['paychecks'][number]), coverBills: true }] });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY).map((p) => [p.kind, p.amountCents, p.accountId])).toEqual([
      ['setaside', 20000, 'savings'],
      ['coverBills', 131000, 'checking'],
      ['remainder', 49000, 'checking'],
    ]);
  });

  it('cover-bills skips skipped bills and is capped at what is left of the paycheck', () => {
    const base = goldenData();
    const small = { ...(base.paychecks[0] as FinanceData['paychecks'][number]), coverBills: true, amountCents: 100000 };
    const capped = goldenData({ paychecks: [small] });
    expect(paycheckSplit(capped, firstPaycheck(capped), GOLDEN_TODAY).map((p) => [p.kind, p.amountCents])).toEqual([
      ['setaside', 20000],
      ['coverBills', 80000],
      ['remainder', 0],
    ]);
    const skipped = goldenData({
      paychecks: [{ ...small, amountCents: 200000 }],
      records: [record('bill', 'rent', '2027-01-17', { status: 'skipped' })],
    });
    expect(paycheckSplit(skipped, firstPaycheck(skipped), GOLDEN_TODAY).find((p) => p.kind === 'coverBills')?.amountCents).toBe(41000);
  });

  it('cover-bills needs a deposit account', () => {
    const base = goldenData({ setAsides: [] });
    const data = { ...base, paychecks: [{ ...(base.paychecks[0] as FinanceData['paychecks'][number]), coverBills: true, depositAccountId: undefined }] };
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY).map((p) => p.kind)).toEqual(['remainder']);
  });

  it('sends the remainder to remainderAccountId when set', () => {
    const base = goldenData();
    const data = goldenData({ paychecks: [{ ...(base.paychecks[0] as FinanceData['paychecks'][number]), remainderAccountId: 'savings' }] });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY).at(-1)).toMatchObject({ kind: 'remainder', accountId: 'savings', amountCents: 180000 });
  });

  it('a set-aside drawn from another account is a transfer, not a part of the split; disabled ones are ignored', () => {
    const data = goldenData({
      setAsides: [
        { id: 't', name: 'Test transfer', amountCents: 5000, enabled: true, fromAccountId: 'savings', toAccountId: 'checking' },
        { id: 'off', name: 'Test off', amountCents: 7000, enabled: false },
      ],
    });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY).map((p) => [p.kind, p.amountCents])).toEqual([['remainder', 200000]]);
  });

  it('a set-aside drawn from the deposit account is part of the split', () => {
    const data = goldenData({ setAsides: [{ id: 's', name: 'Test same', amountCents: 5000, enabled: true, fromAccountId: 'checking', toAccountId: 'savings' }] });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY)[0]).toMatchObject({ kind: 'setaside', amountCents: 5000, accountId: 'savings' });
  });

  it('a set-aside with no target account has a part with no account', () => {
    const data = goldenData({ setAsides: [{ id: 's', name: 'Test loose', amountCents: 5000, enabled: true }] });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY)[0]).toEqual({ kind: 'setaside', label: 'Test loose', setAsideId: 's', amountCents: 5000 });
  });

  it('a skipped paycheck or unknown template has no split', () => {
    const data = goldenData({ records: [record('paycheck', 'main', '2027-01-15', { status: 'skipped' })] });
    expect(paycheckSplit(data, firstPaycheck(data), GOLDEN_TODAY)).toEqual([]);
    const ghost: Occurrence = { ...firstPaycheck(goldenData()), templateId: 'ghost' };
    expect(paycheckSplit(goldenData(), ghost, GOLDEN_TODAY)).toEqual([]);
  });
});

describe('projectAccounts', () => {
  it('golden: applies the split, bills and card charges after the typed balances', () => {
    expect(projected(withBalances())).toEqual({ checking: 149000, savings: 70000, visa: 21500 });
  });

  it('reports the typed balance, date and nickname alongside the projection', () => {
    const [first] = projectAccounts(withBalances(), cycleContaining(withBalances(), GOLDEN_TODAY), GOLDEN_TODAY);
    expect(first).toEqual({ accountId: 'checking', nickname: 'Test Checking', startCents: 100000, asOf: AS_OF, projectedCents: 149000, isOld: false });
  });

  it('only events dated after the balance date count', () => {
    const data = withBalances({
      accounts: [{ ...checking, balanceCents: 100000, balanceAsOf: '2027-01-17' }],
    });
    expect(projected(data)).toEqual({ checking: 100000 + 0 - 35000 - 6000 });
  });

  it('events on or after the cycle end are not applied', () => {
    const data = withBalances({ accounts: [{ ...checking, balanceCents: 100000, balanceAsOf: AS_OF }] });
    const short = projectAccounts(data, { start: '2027-01-15', end: '2027-01-18', label: 'x', isMonthFallback: false }, GOLDEN_TODAY);
    expect(short[0]?.projectedCents).toBe(100000 + 180000 - 90000);
  });

  it('a balance dated at or after the end leaves the projection at the typed balance', () => {
    const data = withBalances({ accounts: [{ ...checking, balanceCents: 777, balanceAsOf: '2027-02-01' }] });
    expect(projected(data)).toEqual({ checking: 777 });
  });

  it('uses each account’s own balance date', () => {
    const data = withBalances({
      accounts: [
        { ...checking, balanceCents: 100000, balanceAsOf: '2027-01-10' },
        { ...savings, balanceCents: 50000, balanceAsOf: '2027-01-15' },
      ],
    });
    expect(projected(data)).toEqual({ checking: 149000, savings: 50000 });
  });

  it('leaves out accounts with no balance and returns nothing when none is tracked', () => {
    expect(projectAccounts(goldenData(), cycleContaining(goldenData(), GOLDEN_TODAY), GOLDEN_TODAY)).toEqual([]);
    const half = withBalances({ accounts: [{ ...checking, balanceCents: 5 }, { ...savings, balanceAsOf: AS_OF }] });
    expect(projectAccounts(half, cycleContaining(half, GOLDEN_TODAY), GOLDEN_TODAY)).toEqual([]);
  });

  it('flags a balance older than 30 days', () => {
    const data = withBalances();
    const result = projectAccounts(data, cycleContaining(data, GOLDEN_TODAY), '2027-03-01');
    expect(result.every((p) => p.isOld)).toBe(true);
  });

  it('a card payment lowers the owed amount and the paying account', () => {
    const data = withBalances({
      bills: [monthlyBill('visa-pay', '2027-01-26', 10000, { accountId: 'checking', paysAccountId: 'visa' })],
      setAsides: [],
    });
    expect(projected(data)).toEqual({ checking: 100000 + 200000 - 10000, savings: 50000, visa: 20000 - 10000 });
  });

  it('a payment toward a loan lowers what is owed', () => {
    const data = withBalances({
      accounts: [
        { ...checking, balanceCents: 100000, balanceAsOf: AS_OF },
        { id: 'loan', nickname: 'Test Loan', type: 'loan', balanceCents: 500000, balanceAsOf: AS_OF },
      ],
      bills: [monthlyBill('loan-pay', '2027-01-26', 25000, { accountId: 'checking', paysAccountId: 'loan' })],
      setAsides: [],
    });
    expect(projected(data)).toEqual({ checking: 100000 + 200000 - 25000, loan: 475000 });
  });

  it('skipped bills and paychecks are excluded', () => {
    const data = withBalances({
      records: [
        record('bill', 'rent', '2027-01-17', { status: 'skipped' }),
        record('paycheck', 'main', '2027-01-15', { status: 'skipped' }),
      ],
    });
    expect(projected(data)).toEqual({ checking: 100000 - 35000 - 6000, savings: 50000, visa: 21500 });
  });

  it('a set-aside from another account moves money between those accounts only', () => {
    const data = withBalances({
      bills: [],
      setAsides: [{ id: 't', name: 'Test transfer', amountCents: 5000, enabled: true, fromAccountId: 'savings', toAccountId: 'checking' }],
    });
    expect(projected(data)).toEqual({ checking: 100000 + 200000 + 5000, savings: 50000 - 5000, visa: 20000 });
  });

  it('works with no paychecks at all', () => {
    const data = emptyData({
      accounts: [{ ...checking, balanceCents: 1000, balanceAsOf: '2027-01-01' }],
      bills: [monthlyBill('x', '2027-01-20', 300, { accountId: 'checking' })],
    });
    const cycle = cycleContaining(data, '2027-01-10');
    expect(projectAccounts(data, cycle, '2027-01-10')[0]?.projectedCents).toBe(1000 - 300);
  });
});
