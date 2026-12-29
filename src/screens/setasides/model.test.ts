import { describe, expect, it } from 'vitest';
import { makeSampleData, type FinanceData, type SetAside } from '../../domain';
import { appliesNowhere, checkSetAsideDraft, draftOf, newSetAsideId, routeWords, sourcePaycheck, type SetAsideDraft } from './model';

const TODAY = '2027-01-18';
const data = makeSampleData(TODAY, 'busy');
const good: SetAsideDraft = {
  name: ' Food   and gas ',
  amount: '200',
  toAccountId: 'sample-groceries',
  fromPaycheckId: '',
  fromAccountId: '',
  enabled: true,
  icon: '',
  color: '',
};
const problem = (draft: SetAsideDraft, on: FinanceData = data, existing?: SetAside): string | null => {
  const result = checkSetAsideDraft(draft, on, existing);
  return result.ok ? null : result.problem;
};

describe('checkSetAsideDraft', () => {
  it('builds a set-aside with a tidy name, cents and only the fields that were picked', () => {
    expect(checkSetAsideDraft(good, data)).toEqual({
      ok: true,
      setAside: { name: 'Food and gas', amountCents: 20000, enabled: true, toAccountId: 'sample-groceries' },
    });
    const full = checkSetAsideDraft({ ...good, fromPaycheckId: 'sample-side-gig', fromAccountId: 'sample-checking', enabled: false }, data);
    expect(full).toEqual({
      ok: true,
      setAside: { name: 'Food and gas', amountCents: 20000, enabled: false, toAccountId: 'sample-groceries', fromPaycheckId: 'sample-side-gig', fromAccountId: 'sample-checking' },
    });
  });
  it('asks for a name, a real amount and a destination in plain sentences', () => {
    expect(problem({ ...good, name: '  ' })).toMatch(/name/);
    expect(problem({ ...good, name: 'x'.repeat(41) })).toMatch(/40/);
    expect(problem({ ...good, amount: '' })).toMatch(/amount/);
    expect(problem({ ...good, amount: '12.345' })).toMatch(/amount/);
    expect(problem({ ...good, amount: '0' })).toMatch(/more than zero/);
    expect(problem({ ...good, amount: '999999999' })).toMatch(/too large/);
    expect(problem({ ...good, toAccountId: '' })).toMatch(/Pick the account/);
    expect(problem({ ...good, toAccountId: '' }, { ...data, accounts: [] })).toMatch(/Add an account first/);
  });
  it('refuses accounts or paychecks that are gone, and a transfer into the same account', () => {
    expect(problem({ ...good, toAccountId: 'gone' })).toMatch(/no longer/);
    expect(problem({ ...good, fromAccountId: 'gone' })).toMatch(/no longer/);
    expect(problem({ ...good, fromPaycheckId: 'gone' })).toMatch(/no longer/);
    expect(problem({ ...good, fromAccountId: 'sample-groceries' })).toMatch(/same account/);
  });
  it('keeps fields the form does not show when editing, and drops cleared choices', () => {
    const existing = { id: 's', name: 'Old', amountCents: 100, enabled: true, fromPaycheckId: 'sample-side-gig', fromAccountId: 'sample-checking', toAccountId: 'sample-savings', extra: 1 } as SetAside;
    const result = checkSetAsideDraft({ ...draftOf(existing), name: 'New', fromPaycheckId: '', fromAccountId: '' }, data, existing);
    expect(result).toEqual({ ok: true, setAside: { name: 'New', amountCents: 100, enabled: true, toAccountId: 'sample-savings', extra: 1 } });
  });
});

describe('draftOf and words', () => {
  const groceries = data.setAsides[0] as SetAside;
  it('a new draft is on and empty; an existing one round-trips', () => {
    expect(draftOf(null)).toEqual({ name: '', amount: '', toAccountId: '', fromPaycheckId: '', fromAccountId: '', enabled: true, icon: '', color: '' });
    expect(draftOf(groceries)).toMatchObject({ name: 'Sample Groceries', amount: '200.00', toAccountId: 'sample-groceries', fromAccountId: 'sample-checking' });
  });
  it('names the route: paycheck, optional source account, destination', () => {
    expect(routeWords(data, groceries)).toBe('Sample Paycheck (from Sample Checking) to Sample Groceries Fund');
    expect(routeWords(data, { ...groceries, fromAccountId: undefined })).toBe('Sample Paycheck to Sample Groceries Fund');
    expect(routeWords(data, { ...groceries, fromPaycheckId: 'sample-side-gig' })).toContain('Sample Side Gig');
    expect(routeWords(data, { ...groceries, fromPaycheckId: 'gone' })).toContain('a paycheck you removed');
    expect(routeWords({ ...data, paychecks: [] }, groceries)).toContain('your paycheck');
    expect(routeWords(data, { ...groceries, toAccountId: undefined })).toContain('no account yet');
  });
  it('finds the source paycheck, defaulting to the primary one', () => {
    expect(sourcePaycheck(data, groceries)?.id).toBe('sample-paycheck');
    expect(sourcePaycheck(data, { ...groceries, fromPaycheckId: 'sample-side-gig' })?.id).toBe('sample-side-gig');
    expect(sourcePaycheck(data, { ...groceries, fromPaycheckId: 'gone' })).toBeNull();
    expect(appliesNowhere(data, { ...groceries, fromPaycheckId: 'gone' })).toBe(true);
    expect(appliesNowhere(data, groceries)).toBe(false);
  });
  it('makes unique ids', () => {
    expect(newSetAsideId()).not.toBe(newSetAsideId());
    expect(newSetAsideId()).toMatch(/^setaside-/);
  });
});

describe('set-aside icon and color', () => {
  it('is optional: a record stored without them loads as blank and saves without them', () => {
    const older: SetAside = { id: 'old', name: 'Old', amountCents: 5000, enabled: true, toAccountId: 'sample-groceries' };
    expect(draftOf(older)).toMatchObject({ icon: '', color: '' });
    const saved = checkSetAsideDraft(draftOf(older), data, older);
    expect(saved.ok && saved.setAside).not.toHaveProperty('icon');
    expect(saved.ok && saved.setAside).not.toHaveProperty('color');
  });
  it('saves a picked icon and color, loads them back, and clearing removes them', () => {
    const made = checkSetAsideDraft({ ...good, icon: 'cart', color: 'teal' }, data);
    expect(made).toMatchObject({ ok: true, setAside: { icon: 'cart', color: 'teal' } });
    const stored = { id: 'x', ...(made.ok ? made.setAside : ({} as never)) } as SetAside;
    expect(draftOf(stored)).toMatchObject({ icon: 'cart', color: 'teal' });
    const cleared = checkSetAsideDraft({ ...draftOf(stored), icon: '', color: '' }, data, stored);
    expect(cleared.ok && cleared.setAside).not.toHaveProperty('icon');
    expect(cleared.ok && cleared.setAside).not.toHaveProperty('color');
  });
  it('keeps a stored #hex color and refuses a value outside the set in a plain sentence', () => {
    expect(checkSetAsideDraft({ ...good, color: '#1a73e8' }, data)).toMatchObject({ ok: true, setAside: { color: '#1a73e8' } });
    expect(problem({ ...good, icon: 'rocket' })).toMatch(/icon/);
    expect(problem({ ...good, color: 'mauve' })).toMatch(/color/);
  });
});
