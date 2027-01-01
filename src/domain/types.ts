// Types only. Contract: docs/DOMAIN-RULES.md. Money is integer cents; dates are local calendar dates.

/** Local calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;
/** Integer cents. Never a float. */
export type Cents = number;

export type BillRepeats =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'semimonthly'
  | 'monthly'
  | 'every_n_months'
  | 'yearly'
  | 'one_time';

export type PaycheckRepeats =
  | 'weekly'
  | 'biweekly'
  | 'semimonthly'
  | 'monthly'
  | 'irregular'
  | 'contract'
  | 'one_time';

/** The five kinds of bill the form offers (database column `bill_type`). */
export type BillType = 'fixed' | 'fixed_term' | 'variable' | 'payoff' | 'one_time';

export type ContractInterval = 'weekly' | 'biweekly' | 'monthly';
export type HolidayRule = 'before' | 'after';
export type AccountType = 'checking' | 'savings' | 'credit_card' | 'loan' | 'cash';
export type OccurrenceKind = 'bill' | 'paycheck' | 'setaside';

export interface Schedule<R extends string = string> {
  repeats: R;
  anchor: IsoDate;
  dayOfMonth?: number;
  secondDayOfMonth?: number;
  everyMonths?: number;
  start?: IsoDate;
  end?: IsoDate;
  /**
   * The rule this schedule replaced when its date or rule was changed (it restarted on `start`): dates before
   * `start` come from `previous` (bounded by its own `start`/`end`). Present only with a `start`, which is then the
   * restart day, not the bill's own start: the bill's own start (or none) is the `start` of the first rule in the
   * chain (`firstStart`), and a bill without one still has no dates before that rule's anchor (`withBillStarts`).
   * DOMAIN-RULES section 2.
   */
  previous?: Schedule;
}

export interface Account {
  id: string;
  nickname: string;
  type: AccountType;
  /** At most 4 digits; never a full account number. */
  last4?: string;
  balanceCents?: Cents;
  balanceAsOf?: IsoDate;
}

export interface Bill {
  id: string;
  name: string;
  amountCents: Cents;
  schedule: Schedule<BillRepeats>;
  category?: string;
  /** Account the bill is paid from. */
  accountId?: string;
  /** Set when this bill is the payment of a credit-card or loan account. */
  paysAccountId?: string;
  autoMarkPaid?: boolean;
  dateIsEstimate?: boolean;
  /** Yearly or every_n_months bills: reserve a share each cycle. */
  saveForIt?: boolean;
  /** APR percent, for payoff estimates on loans and cards. */
  apr?: number;
  paused?: boolean;
  pausedReason?: string;
  /** What kind of bill this is. Absent on older records; the Bills screen then works it out from the other fields. */
  billType?: BillType;
  /** One of BILL_ICONS (billStyle.ts). Drawn on the Bills list and the Calendar day list. */
  icon?: string;
  /** One of BILL_COLOR_NAMES (billStyle.ts). The calendar dot colour; absent means a colour picked from the id. */
  color?: string;
  /** Free text, optional. */
  notes?: string;
}

export interface Paycheck {
  id: string;
  name: string;
  amountCents: Cents;
  schedule: Schedule<PaycheckRepeats>;
  holidayRule: HolidayRule;
  /** Required with `repeats: 'contract'`; the schedule must also carry an `end`. */
  contractInterval?: ContractInterval;
  depositAccountId?: string;
  isPrimary?: boolean;
  /** Optional part of the paycheck that covers this cycle's bills from the deposit account. */
  coverBills?: boolean;
  /** Account that receives "whatever is left" of a split paycheck; defaults to the deposit account. */
  remainderAccountId?: string;
  /** One of BILL_ICONS (billStyle.ts). Optional; drawn beside the paycheck's name. */
  icon?: string;
  /** One of BILL_COLOR_NAMES (billStyle.ts). Optional; the paycheck's Calendar dot and badge colour. */
  color?: string;
}

export interface SetAside {
  id: string;
  name: string;
  amountCents: Cents;
  enabled: boolean;
  /** Defaults to the primary paycheck when absent. */
  fromPaycheckId?: string;
  fromAccountId?: string;
  toAccountId?: string;
  /** One of BILL_ICONS (billStyle.ts). Optional; drawn beside the set-aside's name. */
  icon?: string;
  /** One of BILL_COLOR_NAMES (billStyle.ts). Optional; the colour of the set-aside's badge. */
  color?: string;
}

export type BillStatus =
  | 'Skipped'
  | 'Paid'
  | 'AutoMarked'
  | 'Unconfirmed'
  | 'EstimatedDate'
  | 'Expected';

export type PaycheckStatus = 'Skipped' | 'Received' | 'Unconfirmed' | 'Expected';
export type OccurrenceStatus = BillStatus | PaycheckStatus;
export type RecordStatus = 'paid' | 'skipped' | 'received' | null;

/** Stored override of a generated occurrence, keyed by identity. */
export interface OccurrenceRecord {
  /** `${kind}:${templateId}:${scheduledDate}` */
  id: string;
  kind: OccurrenceKind;
  templateId: string;
  scheduledDate: IsoDate;
  status: RecordStatus;
  actualAmountCents?: Cents;
  actualDate?: IsoDate;
  overrideAmountCents?: Cents;
  overrideDate?: IsoDate;
  note?: string;
  /** Irregular paychecks: a record with no generated twin. */
  manual?: boolean;
}

/** A generated (and record-merged) occurrence ready to display and sum. */
export interface Occurrence {
  id: string;
  kind: OccurrenceKind;
  templateId: string;
  scheduledDate: IsoDate;
  /** Effective date after holiday shift and overrides. */
  date: IsoDate;
  amountCents: Cents;
  status: OccurrenceStatus;
  movedFrom?: IsoDate;
}

export interface Settings {
  allowanceEnabled: boolean;
  allowanceCents: Cents;
  reminderDaysBefore: number;
  remindersEnabled: boolean;
  savingsTargetCents?: Cents;
  /** The category names offered on bills; absent means the built-in list. */
  categories?: string[];
}

export interface SpendLog {
  id: string;
  date: IsoDate;
  amountCents: Cents;
  note?: string;
  /** Optional category of a quick-log amount. */
  category?: string;
}

/** Half-open span `[start, end)` between two primary paydays (or a calendar month). */
export interface Cycle {
  start: IsoDate;
  end: IsoDate;
  label: string;
  /** True when no primary paycheck exists and the cycle is a calendar month. */
  isMonthFallback: boolean;
}

/** Everything the domain needs to answer questions about one person's bills. */
export interface FinanceData {
  accounts: Account[];
  bills: Bill[];
  paychecks: Paycheck[];
  setAsides: SetAside[];
  records: OccurrenceRecord[];
  settings: Settings;
  spendLog: SpendLog[];
}
