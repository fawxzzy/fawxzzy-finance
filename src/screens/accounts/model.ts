// Pure parts of the Accounts screen: what each row says and the little checks behind its two forms.
// Every number comes from src/domain (projectAccounts, paycheckSplit, balanceLeft, estimatePayoff);
// this file only joins those results to names and words.
import {
  addDays,
  balanceLeft,
  estimatePayoff,
  formatCents,
  formatShort,
  isBalanceOld,
  isDebtAccount,
  isValidIsoDate,
  lookOf,
  parseIso,
  paycheckOccurrences,
  paycheckSplit,
  projectAccounts,
  type Account,
  type AccountProjection,
  type Bill,
  type Cents,
  type Cycle,
  type FinanceData,
  type IsoDate,
  type Occurrence,
  type Paycheck,
  type PayoffEstimate,
  type SplitPart,
  type Styled,
} from '../../domain';
import { parseMoneyInput } from '../../shell/money-input';

/* ---------- Balances and projection ---------- */

export interface AccountRow {
  account: Account;
  /** Cards and loans hold what is owed, not what is available. */
  debt: boolean;
  /** Set only for accounts with a typed balance and its date. */
  projection?: AccountProjection;
  /** A typed balance older than 30 days (domain rule). */
  old: boolean;
}

/** One row per account, in the person's own order, with the domain's projection to the end of `cycle`. */
export function accountRows(data: FinanceData, cycle: Cycle, today: IsoDate): AccountRow[] {
  const projections = new Map(projectAccounts(data, cycle, today).map((projection) => [projection.accountId, projection]));
  return data.accounts.map((account) => {
    const projection = projections.get(account.id);
    return { account, debt: isDebtAccount(account), ...(projection ? { projection } : {}), old: isBalanceOld(account, today) };
  });
}

/** "Jan 15" for this year, "Jan 15, 2031" for any other. */
export function formatDay(date: IsoDate, today: IsoDate): string {
  const { year } = parseIso(date);
  return year === parseIso(today).year ? formatShort(date) : `${formatShort(date)}, ${year}`;
}

/** The last day a cycle covers (its end is exclusive). */
export const cycleLastDay = (cycle: Cycle): IsoDate => addDays(cycle.end, -1);

/** What a row says about the money now: "$2,500.00 on Jan 15", or "Owed $800.00 on Jan 13" for a card. */
export function balanceWords(row: AccountRow, today: IsoDate): string {
  const { account } = row;
  if (account.balanceCents === undefined || account.balanceAsOf === undefined) return 'No balance typed in yet';
  const amount = formatCents(account.balanceCents);
  return `${row.debt ? 'Owed ' : ''}${amount} on ${formatDay(account.balanceAsOf, today)}`;
}

/** Whether the projected number deserves an amber "Short" tag: money accounts that would dip below zero. */
export function isShort(row: AccountRow): boolean {
  return !row.debt && row.projection !== undefined && row.projection.projectedCents < 0;
}

/* ---------- Balance form ---------- */

/** "1250.40", "$1,250.40", or with a leading minus for an overdrawn money account. Null when it is not an amount. */
export function parseBalanceInput(text: string, allowNegative: boolean): Cents | null {
  const trimmed = text.trim();
  if (trimmed.startsWith('-')) {
    if (!allowNegative) return null;
    const cents = parseMoneyInput(trimmed.slice(1));
    return cents === null ? null : -cents;
  }
  return parseMoneyInput(trimmed);
}

export type BalanceCheck = { ok: true; account: Account } | { ok: false; problem: string };

/** Turns the typed balance and date into the account to save, or says in plain words what to fix. */
export function checkBalanceDraft(account: Account, amount: string, asOf: string, today: IsoDate): BalanceCheck {
  const debt = isDebtAccount(account);
  const cents = parseBalanceInput(amount, !debt);
  if (cents === null) {
    return {
      ok: false,
      problem: debt ? 'Type what you owe like 800 or 800.50.' : 'Type the balance like 2500 or 2500.50. A minus sign works for an overdrawn account.',
    };
  }
  if (!isValidIsoDate(asOf)) return { ok: false, problem: 'Pick the date this balance was true.' };
  if (asOf > today) return { ok: false, problem: 'The balance date cannot be in the future.' };
  return { ok: true, account: { ...account, balanceCents: cents, balanceAsOf: asOf } };
}

/** The account with its typed balance and date taken off. */
export function withoutBalance(account: Account): Account {
  const { balanceCents: _cents, balanceAsOf: _asOf, ...rest } = account;
  return rest;
}

/* ---------- Paycheck split ---------- */

export interface SplitPartRow {
  kind: SplitPart['kind'];
  label: string;
  /** The icon and colour of the set-aside this part comes from (kind 'setaside'); undefined for the other parts. */
  look: Styled | undefined;
  /** Account nickname, or null when the part has no account to land in. */
  accountName: string | null;
  amountCents: Cents;
}

export interface SplitRow {
  paycheck: Paycheck;
  /** The payday inside the cycle, when there is one. */
  occurrence: Occurrence | undefined;
  parts: SplitPartRow[];
  /** More than the whole paycheck landing in one account. */
  isSplit: boolean;
}

const setAsideLook = (data: FinanceData, id: string): Styled | undefined => {
  const setAside = data.setAsides.find((candidate) => candidate.id === id);
  return setAside ? lookOf(setAside) : undefined;
};

/** Each paycheck's split on its payday in `cycle`, straight from the domain. Irregular paychecks list no parts. */
export function splitRows(data: FinanceData, cycle: Cycle, today: IsoDate): SplitRow[] {
  const names = new Map(data.accounts.map((account) => [account.id, account.nickname]));
  const occurrences = paycheckOccurrences(data, cycle.start, cycleLastDay(cycle), today);
  return data.paychecks.map((paycheck) => {
    const occurrence = occurrences.find((candidate) => candidate.templateId === paycheck.id);
    const parts = occurrence ? paycheckSplit(data, occurrence, today) : [];
    return {
      paycheck,
      occurrence,
      parts: parts.map((part) => ({
        kind: part.kind,
        label: part.label,
        look: part.setAsideId !== undefined ? setAsideLook(data, part.setAsideId) : undefined,
        accountName: part.accountId ? (names.get(part.accountId) ?? null) : null,
        amountCents: part.amountCents,
      })),
      isSplit: parts.some((part) => part.kind !== 'remainder'),
    };
  });
}

export interface SplitDraft {
  coverBills: boolean;
  /** Account id, or '' for the deposit account. */
  remainderAccountId: string;
}

export function splitDraftOf(paycheck: Paycheck): SplitDraft {
  return { coverBills: paycheck.coverBills === true, remainderAccountId: paycheck.remainderAccountId ?? '' };
}

/** The paycheck with its split settings applied; default settings leave the optional fields off. */
export function withSplit(paycheck: Paycheck, draft: SplitDraft): Paycheck {
  const { coverBills: _cover, remainderAccountId: _remainder, ...rest } = paycheck;
  return {
    ...rest,
    ...(draft.coverBills ? { coverBills: true } : {}),
    ...(draft.remainderAccountId !== '' && draft.remainderAccountId !== paycheck.depositAccountId
      ? { remainderAccountId: draft.remainderAccountId }
      : {}),
  };
}

/** A paycheck that never lands on a schedule has no payday to split. */
export function canSplit(paycheck: Paycheck): boolean {
  return paycheck.schedule.repeats !== 'irregular';
}

/* ---------- Payoff ---------- */

export interface PayoffRow {
  bill: Bill;
  account: Account;
  /** The domain's balance left (typed balance minus payments marked paid since). */
  leftCents: Cents | undefined;
  estimate: PayoffEstimate;
}

/** Every bill that pays down an account, with its balance left and estimated payoff. Paused bills stay listed. */
export function payoffRows(data: FinanceData, today: IsoDate): PayoffRow[] {
  const rows: PayoffRow[] = [];
  for (const bill of data.bills) {
    const account = data.accounts.find((candidate) => candidate.id === bill.paysAccountId);
    if (!account) continue;
    rows.push({ bill, account, leftCents: balanceLeft(data, bill, today), estimate: estimatePayoff(data, bill, today) });
  }
  return rows;
}

/** One plain sentence for the estimate. */
export function describePayoff(row: PayoffRow): string {
  const { estimate, bill } = row;
  switch (estimate.kind) {
    case 'date': {
      const { year } = parseIso(estimate.date);
      const when = `${formatShort(estimate.date)}, ${year}`;
      return `Paid off around ${when}, after ${estimate.payments} ${estimate.payments === 1 ? 'payment' : 'payments'}.`;
    }
    case 'paid_off':
      return 'Nothing left to pay.';
    case 'never':
      return 'At this payment and rate it does not pay off in 50 years. A bigger payment or a lower rate changes that.';
    case 'unknown':
      if (bill.paused) return 'This bill is paused, so there is no payoff date.';
      if (row.account.balanceCents === undefined || row.account.balanceAsOf === undefined) {
        return 'Type the balance and its date to see a payoff date.';
      }
      return 'No payoff date yet.';
  }
}

/** The interest rate line under a payoff row. */
export function aprWords(bill: Bill): string {
  return bill.apr === undefined ? 'No interest rate set' : `${bill.apr}% a year`;
}
