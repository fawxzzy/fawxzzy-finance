// Pure parts of the Set-asides screen: the form check, names and the words on each row.
// A set-aside's effect on the cycle is computed only by src/domain (computeCycle, paycheckSplit);
// nothing here adds money up.
import { isBillIcon, isStoredBillColor, primaryPaycheck, type Account, type FinanceData, type Paycheck, type SetAside } from '../../domain';
import { centsToInput, parseMoneyInput } from '../../shell/money-input';

export const NAME_MAX = 40;
/** The most one set-aside can move each payday: $99,999,999.99 fits the money input; keep it sensible. */
export const AMOUNT_MAX_CENTS = 99_999_999;

export interface SetAsideDraft {
  name: string;
  amount: string;
  /** Account id the money lands in; required. */
  toAccountId: string;
  /** Paycheck id, or '' for the primary paycheck. */
  fromPaycheckId: string;
  /** Account id the money leaves, or '' for the paycheck's deposit account. */
  fromAccountId: string;
  enabled: boolean;
  /** One of BILL_ICONS, or '' for none. */
  icon: string;
  /** One of BILL_COLOR_NAMES (or a stored #hex), or '' for none. */
  color: string;
}

export function draftOf(setAside: SetAside | null): SetAsideDraft {
  return {
    name: setAside?.name ?? '',
    amount: setAside ? centsToInput(setAside.amountCents) : '',
    toAccountId: setAside?.toAccountId ?? '',
    fromPaycheckId: setAside?.fromPaycheckId ?? '',
    fromAccountId: setAside?.fromAccountId ?? '',
    enabled: setAside?.enabled ?? true,
    icon: setAside?.icon ?? '',
    color: setAside?.color ?? '',
  };
}

export type SetAsideCheck = { ok: true; setAside: Omit<SetAside, 'id'> } | { ok: false; problem: string };

/** Turns the form into a set-aside (keeping fields the form does not show), or says in plain words what to fix. */
export function checkSetAsideDraft(draft: SetAsideDraft, data: FinanceData, existing?: SetAside): SetAsideCheck {
  const name = draft.name.trim().replace(/\s+/g, ' ');
  if (name === '') return { ok: false, problem: 'Give it a name, like Groceries.' };
  if (name.length > NAME_MAX) return { ok: false, problem: `Keep the name to ${NAME_MAX} letters or fewer.` };
  const cents = parseMoneyInput(draft.amount);
  if (cents === null) return { ok: false, problem: 'Type the amount like 200 or 200.50.' };
  if (cents <= 0) return { ok: false, problem: 'The amount has to be more than zero.' };
  if (cents > AMOUNT_MAX_CENTS) return { ok: false, problem: 'That amount is too large for one payday.' };
  if (draft.toAccountId === '') {
    return { ok: false, problem: data.accounts.length === 0 ? 'Add an account first, then pick where the money goes.' : 'Pick the account the money moves to.' };
  }
  if (!data.accounts.some((account) => account.id === draft.toAccountId)) return { ok: false, problem: 'That account is no longer in your list. Pick another.' };
  if (draft.fromAccountId !== '' && !data.accounts.some((account) => account.id === draft.fromAccountId)) {
    return { ok: false, problem: 'That account is no longer in your list. Pick another.' };
  }
  if (draft.fromAccountId !== '' && draft.fromAccountId === draft.toAccountId) {
    return { ok: false, problem: 'It cannot move money from an account into the same account.' };
  }
  if (draft.fromPaycheckId !== '' && !data.paychecks.some((paycheck) => paycheck.id === draft.fromPaycheckId)) {
    return { ok: false, problem: 'That paycheck is no longer in your list. Pick another.' };
  }
  if (draft.icon !== '' && !isBillIcon(draft.icon)) return { ok: false, problem: 'Pick an icon from the list, or choose none.' };
  if (draft.color !== '' && !isStoredBillColor(draft.color)) return { ok: false, problem: 'Pick a color from the list, or choose none.' };
  const { id: _id, name: _name, amountCents: _amount, enabled: _enabled, fromPaycheckId: _p, fromAccountId: _f, toAccountId: _t, icon: _i, color: _c, ...kept } =
    existing ?? ({} as SetAside);
  return {
    ok: true,
    setAside: {
      ...kept,
      name,
      amountCents: cents,
      enabled: draft.enabled,
      toAccountId: draft.toAccountId,
      ...(draft.icon !== '' ? { icon: draft.icon } : {}),
      ...(draft.color !== '' ? { color: draft.color.trim() } : {}),
      ...(draft.fromPaycheckId !== '' ? { fromPaycheckId: draft.fromPaycheckId } : {}),
      ...(draft.fromAccountId !== '' ? { fromAccountId: draft.fromAccountId } : {}),
    },
  };
}

export function newSetAsideId(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `setaside-${random}`;
}

const nickname = (accounts: readonly Account[], id: string | undefined): string | null =>
  id === undefined ? null : (accounts.find((account) => account.id === id)?.nickname ?? null);

/** The paycheck a set-aside comes out of: the named one, else the primary paycheck. Null when there is none. */
export function sourcePaycheck(data: FinanceData, setAside: SetAside): Paycheck | null {
  if (setAside.fromPaycheckId !== undefined) return data.paychecks.find((paycheck) => paycheck.id === setAside.fromPaycheckId) ?? null;
  return primaryPaycheck(data) ?? null;
}

/** "Sample Paycheck to Sample Groceries Fund", with a note when a part of the route is missing. */
export function routeWords(data: FinanceData, setAside: SetAside): string {
  const paycheck = sourcePaycheck(data, setAside);
  const from = paycheck?.name ?? (setAside.fromPaycheckId !== undefined ? 'a paycheck you removed' : 'your paycheck');
  const to = nickname(data.accounts, setAside.toAccountId) ?? 'no account yet';
  const out = nickname(data.accounts, setAside.fromAccountId);
  return `${from}${out ? ` (from ${out})` : ''} to ${to}`;
}


/** A set-aside whose paycheck was removed applies nothing (DOMAIN-RULES section 11). */
export function appliesNowhere(data: FinanceData, setAside: SetAside): boolean {
  return setAside.fromPaycheckId !== undefined && !data.paychecks.some((paycheck) => paycheck.id === setAside.fromPaycheckId);
}
