import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, emptyFinanceData } from '../../data/mutations';
import { settingsToRow } from '../../data/supabase-rows';
import { makeSampleData, type Account, type FinanceData } from '../../domain';
import { accountTypeLabel, accountUse, checkAccountDraft, describeUse, newAccountId } from './accounts';
import { billsRenamed, categoryList, categoryUsage, checkCategoryName, DEFAULT_CATEGORIES, MAX_CATEGORIES, MAX_CATEGORY_LENGTH } from './categories';
import { exportData, exportFilename, exportText, downloadExport, EXPORT_FORMAT } from './exportData';

const TODAY = '2027-01-18';
const sample = (): FinanceData => makeSampleData(TODAY, 'basic');

describe('categories', () => {
  it('refuses a new category past the most there is room for, and the longest list still fits an account', () => {
    const full = Array.from({ length: MAX_CATEGORIES }, (_v, i) => `Category ${i}`);
    const refused = checkCategoryName('One more', full);
    expect(refused.ok).toBe(false);
    expect(checkCategoryName('Category 3 renamed', full, 'Category 3').ok).toBe(true);
    const longest = Array.from({ length: MAX_CATEGORIES }, (_v, i) => `${'é'.repeat(MAX_CATEGORY_LENGTH - 3)}${String(i).padStart(3, '0')}`);
    expect(() => settingsToRow({ ...DEFAULT_SETTINGS, categories: longest }, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).not.toThrow();
  });

  it('starts from the built-in list and adds any category a bill already uses', () => {
    expect(categoryList(emptyFinanceData())).toEqual([...DEFAULT_CATEGORIES]);
    const data = sample();
    const first = data.bills[0];
    expect(first).toBeTruthy();
    const withOdd: FinanceData = { ...data, bills: [{ ...(first as NonNullable<typeof first>), category: 'Pets' }] };
    expect(categoryList(withOdd)).toContain('Pets');
    expect(categoryList({ ...withOdd, settings: { ...withOdd.settings, categories: ['Pets', 'Fun'] } })).toEqual(['Pets', 'Fun']);
  });
  it('counts bills per category, ignoring case', () => {
    const data = sample();
    const first = data.bills[0] as NonNullable<(typeof data.bills)[0]>;
    const bills = [{ ...first, category: 'Housing' }, { ...first, id: 'b2', category: 'housing' }, { ...first, id: 'b3', category: 'Car' }];
    expect(categoryUsage(bills, 'HOUSING')).toBe(2);
    expect(categoryUsage(bills, 'Nope')).toBe(0);
  });
  it('checks names: empty, too long, duplicate, and a rename may keep its own name', () => {
    const list = ['Housing', 'Car'];
    expect(checkCategoryName('  ', list)).toMatchObject({ ok: false });
    expect(checkCategoryName('x'.repeat(MAX_CATEGORY_LENGTH + 1), list)).toMatchObject({ ok: false });
    expect(checkCategoryName('car', list)).toMatchObject({ ok: false, problem: 'You already have a category called Car.' });
    expect(checkCategoryName('car', list, 'Car')).toEqual({ ok: true, name: 'car' });
    expect(checkCategoryName('  Pet   food ', list)).toEqual({ ok: true, name: 'Pet food' });
  });
  it('rewrites only the bills that carry the old name', () => {
    const data = sample();
    const first = data.bills[0] as NonNullable<(typeof data.bills)[0]>;
    const bills = [{ ...first, id: 'a', category: 'Car' }, { ...first, id: 'b', category: 'Housing' }];
    const changed = billsRenamed(bills, 'car', 'Auto');
    expect(changed.map((b) => [b.id, b.category])).toEqual([['a', 'Auto']]);
  });
});

describe('accounts', () => {
  const draft = { nickname: ' Main  checking ', type: 'checking' as const, last4: '1234' };
  it('accepts a good draft, tidies the nickname and keeps balances it did not edit', () => {
    const existing: Account = { id: 'a1', nickname: 'Old', type: 'savings', balanceCents: 500, balanceAsOf: TODAY };
    const checked = checkAccountDraft(draft, existing);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.account).toMatchObject({ nickname: 'Main checking', type: 'checking', last4: '1234', balanceCents: 500, balanceAsOf: TODAY });
      expect('id' in checked.account).toBe(false);
    }
  });
  it('drops last4 when blank and refuses a long number or a missing nickname', () => {
    const blank = checkAccountDraft({ ...draft, last4: '' });
    expect(blank.ok && 'last4' in blank.account).toBe(false);
    expect(checkAccountDraft({ ...draft, last4: '12345' })).toMatchObject({ ok: false });
    expect(checkAccountDraft({ ...draft, last4: '12a4' })).toMatchObject({ ok: false });
    expect(checkAccountDraft({ ...draft, nickname: '   ' })).toMatchObject({ ok: false });
    expect(checkAccountDraft({ ...draft, nickname: 'n'.repeat(41) })).toMatchObject({ ok: false });
  });
  it('labels types and makes unique ids', () => {
    expect(accountTypeLabel('credit_card')).toBe('Credit card');
    expect(accountTypeLabel('weird' as never)).toBe('weird');
    expect(newAccountId()).not.toBe(newAccountId());
    expect(newAccountId()).toMatch(/^acct-/);
  });
  it('finds everything that points at an account and says it in words', () => {
    const data = sample();
    const used = data.bills.find((b) => b.accountId);
    expect(used).toBeTruthy();
    const use = accountUse(data, used?.accountId ?? '');
    expect(use.bills).toBeGreaterThan(0);
    expect(use.total).toBe(use.bills + use.paychecks + use.setAsides);
    expect(accountUse(data, 'nobody').total).toBe(0);
    expect(describeUse({ bills: 3, paychecks: 1, setAsides: 0, total: 4 })).toBe('3 bills and 1 paycheck');
    expect(describeUse({ bills: 1, paychecks: 2, setAsides: 1, total: 4 })).toBe('1 bill, 2 paychecks and 1 set-aside');
    expect(describeUse({ bills: 0, paychecks: 0, setAsides: 0, total: 0 })).toBe('nothing');
  });
});

describe('data export', () => {
  it('wraps the data with a format, version and the local date', () => {
    const file = exportData(sample(), TODAY);
    expect(file).toMatchObject({ format: EXPORT_FORMAT, version: 1, exportedOn: TODAY });
    expect(file.data.bills.length).toBe(sample().bills.length);
    expect(exportFilename(TODAY)).toBe('fawxzzy-finance-2027-01-18.json');
  });
  const LONG = ['12345', '67890'].join('');
  it('includes the icon and color of bills, paychecks and set-asides', () => {
    const data = sample();
    const [bill] = data.bills;
    const [paycheck] = data.paychecks;
    const [setAside] = data.setAsides;
    if (!bill || !paycheck || !setAside) throw new Error('sample has all three');
    const styled: FinanceData = {
      ...data,
      bills: [{ ...bill, icon: 'home', color: 'blue' }],
      paychecks: [{ ...paycheck, icon: 'bolt', color: 'amber' }],
      setAsides: [{ ...setAside, icon: 'cart', color: 'teal' }],
    };
    const file = exportData(styled, TODAY);
    expect(file.data.paychecks[0]).toMatchObject({ icon: 'bolt', color: 'amber' });
    expect(file.data.setAsides[0]).toMatchObject({ icon: 'cart', color: 'teal' });
    expect(file.data.bills[0]).toMatchObject({ icon: 'home', color: 'blue' });
    expect(exportData(data, TODAY).data.setAsides[0]).not.toHaveProperty('icon');
  });
  it('never carries an account number: only a nickname, a type and 1 to 4 last digits', () => {
    const data = sample();
    const dirty: FinanceData = { ...data, accounts: [...data.accounts, { id: 'z', nickname: 'Bad', type: 'checking', last4: LONG } as Account] };
    const file = exportData(dirty, TODAY);
    for (const account of file.data.accounts) {
      if (account.last4 !== undefined) expect(account.last4).toMatch(/^\d{1,4}$/);
    }
    expect(exportText(dirty, TODAY)).not.toContain(LONG);
    expect(file.data.accounts.find((a) => a.id === 'z')?.last4).toBeUndefined();
  });
  it('does not change the data it was given and ends with a newline', () => {
    const data = sample();
    const snapshot = JSON.stringify(data);
    const text = exportText(data, TODAY);
    expect(JSON.stringify(data)).toBe(snapshot);
    expect(text.endsWith('\n')).toBe(true);
    expect(JSON.parse(text).data.settings).toEqual(data.settings);
  });
  it('downloads through a link click, and says false when the browser cannot', () => {
    const made: string[] = [];
    const real = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = () => {
      made.push('url');
      return 'blob:test';
    };
    URL.revokeObjectURL = () => undefined;
    const clicked: string[] = [];
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      clicked.push(this.download);
    };
    try {
      expect(downloadExport(sample(), TODAY)).toBe(true);
      expect(clicked).toEqual(['fawxzzy-finance-2027-01-18.json']);
      URL.createObjectURL = undefined as never;
      expect(downloadExport(sample(), TODAY)).toBe(false);
    } finally {
      HTMLAnchorElement.prototype.click = orig;
      URL.createObjectURL = real.create;
      URL.revokeObjectURL = real.revoke;
    }
  });
});

describe('export carries the bill look and notes, and the spend category', () => {
  it('round-trips icon, color and notes on a bill and category on a spend entry', () => {
    const data = sample();
    const [first] = data.bills;
    if (!first) throw new Error('sample has bills');
    const withExtras: FinanceData = {
      ...data,
      bills: [{ ...first, icon: 'phone', color: 'teal', notes: 'Sample note' }],
      spendLog: [{ id: 's1', date: TODAY, amountCents: 1250, category: 'Groceries' }],
    };
    const parsed = JSON.parse(exportText(withExtras, TODAY)) as { data: FinanceData };
    expect(parsed.data.bills[0]).toMatchObject({ icon: 'phone', color: 'teal', notes: 'Sample note' });
    expect(parsed.data.spendLog[0]).toMatchObject({ category: 'Groceries', amountCents: 1250 });
  });
});
