import { describe, expect, it } from 'vitest';
import { makeSampleData, type FinanceData } from '../../domain';
import { MAX_SPEND_NOTE, blankSpendForm, checkSpendForm, parseAllowance, spendingView } from './model';

const TODAY = '2027-01-18';

describe('checkSpendForm', () => {
  const form = (changes = {}) => ({ ...blankSpendForm(TODAY), amount: '12.50', ...changes });
  it('turns dollars into integer cents and drops empty note and category', () => {
    expect(checkSpendForm(form(), TODAY)).toEqual({ ok: true, entry: { date: TODAY, amountCents: 1250 } });
    expect(checkSpendForm(form({ note: ' lunch ', category: ' Eating out ' }), TODAY)).toEqual({
      ok: true,
      entry: { date: TODAY, amountCents: 1250, note: 'lunch', category: 'Eating out' },
    });
  });
  it('says what is wrong in plain sentences', () => {
    expect(checkSpendForm(form({ amount: '' }), TODAY)).toMatchObject({ ok: false, problems: ['Enter the amount like 12.50.'] });
    expect(checkSpendForm(form({ amount: '0' }), TODAY)).toMatchObject({ ok: false, problems: ['The amount has to be more than $0.00.'] });
    expect(checkSpendForm(form({ date: '' }), TODAY)).toMatchObject({ ok: false, problems: ['Pick the day you spent it.'] });
    expect(checkSpendForm(form({ date: '2027-01-19' }), TODAY)).toMatchObject({ ok: false });
    expect(checkSpendForm(form({ note: 'x'.repeat(MAX_SPEND_NOTE + 1) }), TODAY)).toMatchObject({ ok: false });
  });
  it('allows an earlier day, for logging a week at once', () => {
    expect(checkSpendForm(form({ date: '2027-01-12' }), TODAY).ok).toBe(true);
  });
  it('refuses a day before the cycle start (the list only shows this cycle) with a plain sentence', () => {
    const cycleStart = '2027-01-10';
    expect(checkSpendForm(form({ date: '2027-01-09' }), TODAY, cycleStart)).toEqual({
      ok: false,
      problems: ['Pick a day in this cycle, Jan 10 or later. Earlier days are not shown here.'],
    });
    expect(checkSpendForm(form({ date: '2027-01-10' }), TODAY, cycleStart).ok).toBe(true);
  });
  it('reports several problems at once', () => {
    const result = checkSpendForm(form({ amount: 'abc', date: 'nope' }), TODAY);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems).toHaveLength(2);
  });
});

describe('parseAllowance', () => {
  it('accepts a positive dollar amount only', () => {
    expect(parseAllowance('30')).toBe(3000);
    expect(parseAllowance('30.5')).toBe(3050);
    expect(parseAllowance('0')).toBeNull();
    expect(parseAllowance('')).toBeNull();
    expect(parseAllowance('abc')).toBeNull();
  });
});

describe('spendingView', () => {
  const data = (): FinanceData => {
    const d = makeSampleData(TODAY, 'basic');
    return {
      ...d,
      settings: { ...d.settings, allowanceEnabled: true, allowanceCents: 3000 },
      spendLog: [
        { id: 's1', date: TODAY, amountCents: 1000, category: 'Groceries' },
        { id: 's2', date: TODAY, amountCents: 500 },
        { id: 's3', date: '2020-01-01', amountCents: 99900 },
      ],
    };
  };
  it('takes today, the cycle allowance and the entries from the domain', () => {
    const view = spendingView(data(), TODAY);
    expect(view.today).toEqual({ enabled: true, perDayCents: 3000, spentCents: 1500, leftCents: 1500 });
    expect(view.allowance.enabled).toBe(true);
    expect(view.allowance.perDayCents).toBe(3000);
    expect(view.allowance.totalCents).toBe(3000 * view.allowance.days);
    expect(view.allowance.loggedCents).toBe(1500);
    expect(view.loggedCents).toBe(1500);
    expect(view.entries.map((entry) => entry.id)).toEqual(['s1', 's2']);
    expect(view.byCategory).toEqual([
      { category: 'Groceries', cents: 1000 },
      { category: 'Uncategorized', cents: 500 },
    ]);
  });
  it('with the allowance off shows no allowance but still lists what was logged', () => {
    const d = data();
    const view = spendingView({ ...d, settings: { ...d.settings, allowanceEnabled: false } }, TODAY);
    expect(view.allowance.enabled).toBe(false);
    expect(view.today.leftCents).toBe(0);
    expect(view.entries).toHaveLength(2);
  });
});
