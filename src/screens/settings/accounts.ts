// Accounts for Paid from: a nickname, a type and optionally the last four digits. Never a full number.
import { isValidLast4, type Account, type AccountType, type FinanceData } from '../../domain';

export const ACCOUNT_TYPES: readonly { id: AccountType; label: string }[] = [
  { id: 'checking', label: 'Checking' },
  { id: 'savings', label: 'Savings' },
  { id: 'credit_card', label: 'Credit card' },
  { id: 'loan', label: 'Loan' },
  { id: 'cash', label: 'Cash' },
];

export const accountTypeLabel = (type: AccountType): string => ACCOUNT_TYPES.find((entry) => entry.id === type)?.label ?? type;

export interface AccountDraft {
  nickname: string;
  type: AccountType;
  last4: string;
}

export type AccountCheck = { ok: true; account: Omit<Account, 'id'> } | { ok: false; problem: string };

/** Turns what was typed into an account (keeping balances the person set elsewhere), or says what to fix. */
export function checkAccountDraft(draft: AccountDraft, existing?: Account): AccountCheck {
  const nickname = draft.nickname.trim().replace(/\s+/g, ' ');
  if (nickname === '') return { ok: false, problem: 'Give the account a nickname, like Main checking.' };
  if (nickname.length > 40) return { ok: false, problem: 'Keep the nickname to 40 letters or fewer.' };
  const last4 = draft.last4.trim();
  if (last4 !== '' && !isValidLast4(last4)) return { ok: false, problem: 'Last digits: up to 4 numbers. Never type the full account number.' };
  const { id: _id, nickname: _nickname, type: _type, last4: _last4, ...kept } = existing ?? ({} as Account);
  return { ok: true, account: { ...kept, nickname, type: draft.type, ...(last4 !== '' ? { last4 } : {}) } };
}

export interface AccountUse {
  bills: number;
  paychecks: number;
  setAsides: number;
  total: number;
}

/** Everything that points at an account (paid from, pays, deposit, remainder, set-aside from/to). */
export function accountUse(data: FinanceData, id: string): AccountUse {
  const bills = data.bills.filter((bill) => bill.accountId === id || bill.paysAccountId === id).length;
  const paychecks = data.paychecks.filter((paycheck) => paycheck.depositAccountId === id || paycheck.remainderAccountId === id).length;
  const setAsides = data.setAsides.filter((setAside) => setAside.fromAccountId === id || setAside.toAccountId === id).length;
  return { bills, paychecks, setAsides, total: bills + paychecks + setAsides };
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "3 bills and 1 paycheck", for the message that says why an account cannot be removed yet. */
export function describeUse(use: AccountUse): string {
  const parts = [
    use.bills ? count(use.bills, 'bill', 'bills') : '',
    use.paychecks ? count(use.paychecks, 'paycheck', 'paychecks') : '',
    use.setAsides ? count(use.setAsides, 'set-aside', 'set-asides') : '',
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? 'nothing');
}

export function newAccountId(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `acct-${random}`;
}
