// Accounts: balance projection, "old" balances, paycheck split. Contract: DOMAIN-RULES section 8.
// Debt accounts (credit_card, loan) hold what is owed: charges raise it, payments lower it.
import { cycleContaining, primaryPaycheck } from './cycles';
import { addDays, compare, diffDays, minDate } from './dates';
import { billOccurrences, paycheckOccurrences } from './occurrences';
import type { Account, Cents, Cycle, FinanceData, IsoDate, Occurrence, Paycheck, SetAside } from './types';

/** A balance older than this many days is labelled "old". */
export const OLD_BALANCE_DAYS = 30;

export function isValidLast4(value: string): boolean {
  return /^\d{1,4}$/.test(value);
}

export function isDebtAccount(account: Account): boolean {
  return account.type === 'credit_card' || account.type === 'loan';
}

export function isBalanceOld(account: Account, today: IsoDate): boolean {
  if (account.balanceCents === undefined || account.balanceAsOf === undefined) return false;
  return diffDays(today, account.balanceAsOf) > OLD_BALANCE_DAYS;
}

export interface SplitPart {
  kind: 'setaside' | 'coverBills' | 'remainder';
  label: string;
  /** The set-aside this part comes from (kind 'setaside' only), so a screen can show its icon and colour. */
  setAsideId?: string;
  accountId?: string;
  amountCents: Cents;
}

function setAsidesOf(data: FinanceData, paycheck: Paycheck): SetAside[] {
  const primaryId = primaryPaycheck(data)?.id;
  return data.setAsides.filter(
    (setAside) => setAside.enabled && (setAside.fromPaycheckId ?? primaryId) === paycheck.id,
  );
}

/** A set-aside drawn from an account other than the paycheck's deposit account is a plain transfer. */
function isSplitPart(setAside: SetAside, paycheck: Paycheck): boolean {
  return setAside.fromAccountId === undefined || setAside.fromAccountId === paycheck.depositAccountId;
}

/** Σ this cycle's non-skipped bills paid from `accountId` (cash that must be there, card payments included). */
function billsPaidFrom(data: FinanceData, cycle: Cycle, accountId: string, today: IsoDate): Cents {
  const paidFrom = new Set(data.bills.filter((bill) => bill.accountId === accountId).map((bill) => bill.id));
  return billOccurrences(data, cycle.start, addDays(cycle.end, -1), today)
    .filter((occurrence) => paidFrom.has(occurrence.templateId) && occurrence.status !== 'Skipped')
    .reduce((total, occurrence) => total + occurrence.amountCents, 0);
}

/**
 * How one paycheck occurrence is split on payday: the fixed set-aside parts, then an optional
 * part that keeps this cycle's bills in the deposit account, then whatever is left.
 * With no split configured the whole paycheck is one remainder part in the deposit account.
 */
export function paycheckSplit(data: FinanceData, occurrence: Occurrence, today: IsoDate): SplitPart[] {
  const paycheck = data.paychecks.find((candidate) => candidate.id === occurrence.templateId);
  if (!paycheck || occurrence.status === 'Skipped') return [];
  const fixed: SplitPart[] = setAsidesOf(data, paycheck)
    .filter((setAside) => isSplitPart(setAside, paycheck))
    .map((setAside) => ({
      kind: 'setaside' as const,
      label: setAside.name,
      setAsideId: setAside.id,
      amountCents: setAside.amountCents,
      ...(setAside.toAccountId ? { accountId: setAside.toAccountId } : {}),
    }));
  const fixedTotal = fixed.reduce((total, part) => total + part.amountCents, 0);
  const parts = [...fixed];
  let coverTotal = 0;
  if (paycheck.coverBills && paycheck.depositAccountId) {
    const needed = billsPaidFrom(data, cycleContaining(data, occurrence.date), paycheck.depositAccountId, today);
    coverTotal = Math.min(needed, Math.max(0, occurrence.amountCents - fixedTotal));
    parts.push({
      kind: 'coverBills',
      label: 'Covers this cycle’s bills',
      accountId: paycheck.depositAccountId,
      amountCents: coverTotal,
    });
  }
  const remainderAccountId = paycheck.remainderAccountId ?? paycheck.depositAccountId;
  parts.push({
    kind: 'remainder',
    label: 'What is left',
    ...(remainderAccountId ? { accountId: remainderAccountId } : {}),
    amountCents: Math.max(0, occurrence.amountCents - fixedTotal - coverTotal),
  });
  return parts;
}

export interface AccountProjection {
  accountId: string;
  nickname: string;
  /** The balance typed in by the user. */
  startCents: Cents;
  asOf: IsoDate;
  /** What should be there after the cycle's events. For cards and loans this is what is owed. */
  projectedCents: Cents;
  /** The typed balance is older than 30 days. */
  isOld: boolean;
}

interface Movement {
  date: IsoDate;
  accountId: string;
  /** Signed change in the account's own balance (owed amount for debt accounts). */
  deltaCents: Cents;
}

function movements(data: FinanceData, from: IsoDate, to: IsoDate, today: IsoDate): Movement[] {
  const byId = new Map(data.accounts.map((account) => [account.id, account]));
  const list: Movement[] = [];
  const moneyIn = (date: IsoDate, accountId: string | undefined, cents: Cents): void => {
    const account = accountId === undefined ? undefined : byId.get(accountId);
    if (account) list.push({ date, accountId: account.id, deltaCents: isDebtAccount(account) ? -cents : cents });
  };
  const moneyOut = (date: IsoDate, accountId: string | undefined, cents: Cents): void => moneyIn(date, accountId, -cents);

  for (const occurrence of paycheckOccurrences(data, from, to, today)) {
    if (occurrence.status === 'Skipped') continue;
    for (const part of paycheckSplit(data, occurrence, today)) moneyIn(occurrence.date, part.accountId, part.amountCents);
    const paycheck = data.paychecks.find((candidate) => candidate.id === occurrence.templateId);
    if (!paycheck) continue;
    for (const setAside of setAsidesOf(data, paycheck)) {
      if (isSplitPart(setAside, paycheck)) continue;
      moneyOut(occurrence.date, setAside.fromAccountId, setAside.amountCents);
      moneyIn(occurrence.date, setAside.toAccountId, setAside.amountCents);
    }
  }
  const bills = new Map(data.bills.map((bill) => [bill.id, bill]));
  for (const occurrence of billOccurrences(data, from, to, today)) {
    const bill = bills.get(occurrence.templateId);
    if (!bill || occurrence.status === 'Skipped') continue;
    moneyOut(occurrence.date, bill.accountId, occurrence.amountCents);
    moneyIn(occurrence.date, bill.paysAccountId, occurrence.amountCents);
  }
  return list;
}

/**
 * Per account with a typed balance: start at that balance on its date, apply every event dated
 * after it and before the end of `cycle`. Accounts with no balance are left out.
 */
export function projectAccounts(data: FinanceData, cycle: Cycle, today: IsoDate): AccountProjection[] {
  const tracked = data.accounts.filter(
    (account): account is Account & { balanceCents: Cents; balanceAsOf: IsoDate } =>
      account.balanceCents !== undefined && account.balanceAsOf !== undefined,
  );
  if (tracked.length === 0) return [];
  const earliest = tracked.map((account) => account.balanceAsOf).reduce(minDate);
  const last = addDays(cycle.end, -1);
  const events = compare(addDays(earliest, 1), last) <= 0 ? movements(data, addDays(earliest, 1), last, today) : [];
  return tracked.map((account) => ({
    accountId: account.id,
    nickname: account.nickname,
    startCents: account.balanceCents,
    asOf: account.balanceAsOf,
    projectedCents:
      account.balanceCents +
      events
        .filter((event) => event.accountId === account.id && compare(event.date, account.balanceAsOf) > 0)
        .reduce((total, event) => total + event.deltaCents, 0),
    isOld: isBalanceOld(account, today),
  }));
}
