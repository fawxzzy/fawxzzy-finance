// Field maps between the app's records (src/domain/types.ts) and the rows of Supabase schema `finance`
// (supabase/migrations/*_finance_schema.sql, docs/DATABASE.md). Pure: no network, no clock except the
// `now` the caller passes. Money stays integer cents end to end; dates stay `YYYY-MM-DD`.
//
// Ids: the database keys every row by uuid, while ids made on a device look like `bill-<uuid>`
// (and test samples use names like `sample-rent`). `remoteId` turns any app id into a uuid that is
// stable for one account, so a re-run import, a later edit or a remove all hit the same row, and two
// accounts that hold the same device id never collide. An id that already is a uuid stays as it is when it
// is one of THIS account's own row ids (what a load returns); a uuid that is not (another account's row id
// carried in on the same device data) is hashed per account like any other id, so two accounts never share
// a primary key and a row of one account is never read or overwritten from the other.
import { occurrenceId, type Account, type Bill, type FinanceData, type OccurrenceRecord, type Paycheck, type SetAside, type Settings, type SpendLog } from '../domain';
import { billTypeOf } from '../screens/bills/model';
import { DEFAULT_SETTINGS, type CollectionItem, type CollectionName } from './mutations';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** A uuid for an app id, stable per account. SHA-256 of `finance:<userId>:<id>`, version nibble 8 (custom). */
export async function remoteId(
  userId: string,
  id: string,
  subtle: SubtleCrypto = globalThis.crypto.subtle,
  isOwn?: (rowId: string) => boolean,
): Promise<string> {
  // `isOwn` omitted: every uuid is taken as the account's own. Given: only a uuid it recognises stays.
  if (isUuid(id) && (isOwn === undefined || isOwn(id.toLowerCase()))) return id.toLowerCase();
  const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(`finance:${userId}:${id}`)));
  const bytes = digest.slice(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Maps app ids to row ids. Built by `idMapFor` so the row builders below stay synchronous. */
export type IdOf = (id: string) => string;

/** Every app id an item carries (its own id and the ids it points at). */
export function idsIn<K extends CollectionName>(collection: K, item: CollectionItem<K>): string[] {
  const ids: (string | undefined)[] = [];
  switch (collection) {
    case 'accounts':
    case 'spendLog':
      ids.push(item.id);
      break;
    case 'bills': {
      const bill = item as Bill;
      ids.push(bill.id, bill.accountId, bill.paysAccountId);
      break;
    }
    case 'paychecks': {
      const paycheck = item as Paycheck;
      ids.push(paycheck.id, paycheck.depositAccountId, paycheck.remainderAccountId);
      break;
    }
    case 'setAsides': {
      const setAside = item as SetAside;
      ids.push(setAside.id, setAside.fromPaycheckId, setAside.fromAccountId, setAside.toAccountId);
      break;
    }
    case 'records':
      ids.push((item as OccurrenceRecord).templateId);
      break;
  }
  return ids.filter((id): id is string => typeof id === 'string' && id !== '');
}

export async function idMapFor(userId: string, ids: Iterable<string>, isOwn?: (rowId: string) => boolean): Promise<IdOf> {
  const map = new Map<string, string>();
  for (const id of ids) if (!map.has(id)) map.set(id, await remoteId(userId, id, globalThis.crypto.subtle, isOwn));
  return (id) => {
    const mapped = map.get(id);
    if (mapped === undefined) throw new Error('remote id was not prepared');
    return mapped;
  };
}

// ---------------------------------------------------------------------------
// Row shapes (only the columns the app reads or writes)
// ---------------------------------------------------------------------------

export interface AccountRow {
  id: string;
  user_id: string;
  nickname: string;
  type: Account['type'];
  last4: string | null;
  balance_cents: number | null;
  balance_as_of: string | null;
}

export interface BillRow {
  id: string;
  user_id: string;
  name: string;
  amount_cents: number;
  bill_type: NonNullable<Bill['billType']>;
  schedule: Bill['schedule'];
  paid_from_account_id: string | null;
  pays_account_id: string | null;
  icon: string | null;
  color: string | null;
  category: string | null;
  notes: string | null;
  date_is_estimate: boolean;
  auto_mark_paid: boolean;
  save_for_it: boolean;
  apr_bps: number | null;
  paused_at: string | null;
  paused_reason: string | null;
}

/** `split` holds the paycheck's split choices; it is null when neither is set. */
export interface PaycheckSplit {
  coverBills?: true;
  remainderAccountId?: string;
}

export interface PaycheckRow {
  id: string;
  user_id: string;
  name: string;
  amount_cents: number;
  /** The app schedule, plus `contractInterval` for `repeats: 'contract'` (there is no column for it). */
  schedule: Paycheck['schedule'] & { contractInterval?: Paycheck['contractInterval'] };
  deposit_account_id: string | null;
  holiday_rule: Paycheck['holidayRule'];
  is_primary: boolean;
  split: PaycheckSplit | null;
  icon: string | null;
  color: string | null;
}

export interface SetAsideRow {
  id: string;
  user_id: string;
  name: string;
  amount_cents: number;
  to_account_id: string;
  from_paycheck_id: string | null;
  /** Added by the follow-up migration *_finance_set_aside_from_account.sql. */
  from_account_id: string | null;
  enabled: boolean;
  icon: string | null;
  color: string | null;
}

export interface RecordRow {
  /** Database key; only present on rows read back (writes go by the identity below). */
  id?: string;
  user_id: string;
  kind: OccurrenceRecord['kind'];
  template_id: string;
  scheduled_date: string;
  status: OccurrenceRecord['status'];
  actual_amount_cents: number | null;
  actual_date: string | null;
  override_amount_cents: number | null;
  override_date: string | null;
  note: string | null;
  manual: boolean;
}

export interface SpendLogRow {
  id: string;
  user_id: string;
  logged_on: string;
  amount_cents: number;
  category: string | null;
  note: string | null;
}

export interface SettingsRow {
  user_id: string;
  data: Settings;
}

/** A set-aside the database cannot hold: `to_account_id` is required there. */
export class UnstorableItemError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnstorableItemError';
  }
}

const orNull = <T>(value: T | undefined): T | null => (value === undefined ? null : value);
/** A colour as stored: trimmed, because the column holds 32 characters and a space-padded #hex would be refused whole. */
const colorOrNull = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? null : trimmed;
};
const opt = <K extends string, T>(key: K, value: T | null | undefined): { [P in K]?: T } =>
  (value === null || value === undefined ? {} : { [key]: value }) as { [P in K]?: T };
const flag = <K extends string>(key: K, value: boolean): { [P in K]?: true } => (value ? { [key]: true } : {}) as { [P in K]?: true };
const ref = (idOf: IdOf, id: string | undefined): string | null => (id === undefined || id === '' ? null : idOf(id));

// ---------------------------------------------------------------------------
// App -> row
// ---------------------------------------------------------------------------

export function accountToRow(account: Account, userId: string, idOf: IdOf): AccountRow {
  return {
    id: idOf(account.id),
    user_id: userId,
    nickname: account.nickname,
    type: account.type,
    last4: orNull(account.last4),
    balance_cents: orNull(account.balanceCents),
    balance_as_of: orNull(account.balanceAsOf),
  };
}

/** `now` stamps `paused_at` for a bill that is paused; the app keeps only the yes/no. */
export function billToRow(bill: Bill, userId: string, idOf: IdOf, now: string): BillRow {
  return {
    id: idOf(bill.id),
    user_id: userId,
    name: bill.name,
    amount_cents: bill.amountCents,
    bill_type: billTypeOf(bill),
    schedule: bill.schedule,
    paid_from_account_id: ref(idOf, bill.accountId),
    pays_account_id: ref(idOf, bill.paysAccountId),
    icon: orNull(bill.icon),
    color: colorOrNull(bill.color),
    category: orNull(bill.category),
    notes: orNull(bill.notes),
    date_is_estimate: bill.dateIsEstimate === true,
    auto_mark_paid: bill.autoMarkPaid === true,
    save_for_it: bill.saveForIt === true,
    // APR percent (24.99) to basis points (2499). The app types at most 2 decimals; older or imported data with a
    // third (24.999) rounds to the nearest basis point here and reads back as 25.
    apr_bps: bill.apr === undefined ? null : Math.round(bill.apr * 100),
    paused_at: bill.paused === true ? now : null,
    paused_reason: orNull(bill.pausedReason),
  };
}

export function paycheckToRow(paycheck: Paycheck, userId: string, idOf: IdOf): PaycheckRow {
  const split: PaycheckSplit = {
    ...flag('coverBills', paycheck.coverBills === true),
    ...(paycheck.remainderAccountId ? { remainderAccountId: idOf(paycheck.remainderAccountId) } : {}),
  };
  return {
    id: idOf(paycheck.id),
    user_id: userId,
    name: paycheck.name,
    amount_cents: paycheck.amountCents,
    schedule: { ...paycheck.schedule, ...opt('contractInterval', paycheck.contractInterval) },
    deposit_account_id: ref(idOf, paycheck.depositAccountId),
    holiday_rule: paycheck.holidayRule,
    is_primary: paycheck.isPrimary === true,
    split: Object.keys(split).length > 0 ? split : null,
    icon: orNull(paycheck.icon),
    color: colorOrNull(paycheck.color),
  };
}

/** True when the database can hold this set-aside (`to_account_id` is required there). The one rule `setAsideToRow` enforces. */
export function isStorableSetAside(setAside: SetAside): setAside is SetAside & { toAccountId: string } {
  return Boolean(setAside.toAccountId);
}

/**
 * Per collection, how many items the database cannot hold. Needs no ids, no network and no reads, so a
 * caller can refuse before touching anything. Keep it in step with every `UnstorableItemError` thrown below.
 */
export function unstorableCountsOf(data: { setAsides: readonly SetAside[] }): Partial<Record<CollectionName, number>> {
  const counts: Partial<Record<CollectionName, number>> = {};
  const loose = data.setAsides.filter((setAside) => !isStorableSetAside(setAside)).length;
  if (loose > 0) counts.setAsides = loose;
  return counts;
}

export function setAsideToRow(setAside: SetAside, userId: string, idOf: IdOf): SetAsideRow {
  if (!isStorableSetAside(setAside)) {
    throw new UnstorableItemError(`Set-aside "${setAside.name}" needs an account to move the money into.`);
  }
  return {
    id: idOf(setAside.id),
    user_id: userId,
    name: setAside.name,
    amount_cents: setAside.amountCents,
    to_account_id: idOf(setAside.toAccountId),
    from_paycheck_id: ref(idOf, setAside.fromPaycheckId),
    from_account_id: ref(idOf, setAside.fromAccountId),
    enabled: setAside.enabled,
    icon: orNull(setAside.icon),
    color: colorOrNull(setAside.color),
  };
}

export function recordToRow(record: OccurrenceRecord, userId: string, idOf: IdOf): RecordRow {
  return {
    user_id: userId,
    kind: record.kind,
    template_id: idOf(record.templateId),
    scheduled_date: record.scheduledDate,
    status: record.status,
    actual_amount_cents: orNull(record.actualAmountCents),
    actual_date: orNull(record.actualDate),
    override_amount_cents: orNull(record.overrideAmountCents),
    override_date: orNull(record.overrideDate),
    note: orNull(record.note),
    manual: record.manual === true,
  };
}

export function spendLogToRow(entry: SpendLog, userId: string, idOf: IdOf): SpendLogRow {
  return {
    id: idOf(entry.id),
    user_id: userId,
    logged_on: entry.date,
    amount_cents: entry.amountCents,
    category: orNull(entry.category),
    note: orNull(entry.note),
  };
}

/**
 * The settings column holds at most 16000 bytes of jsonb text. Postgres writes jsonb with a space after every
 * colon and comma, which JSON.stringify does not, so this keeps well under the column limit.
 */
export const MAX_SETTINGS_BYTES = 12000;

export function settingsByteLength(settings: Settings): number {
  return new TextEncoder().encode(JSON.stringify(settings)).length;
}

export class SettingsTooBigError extends Error {
  constructor() {
    super('settings are too big to store');
    this.name = 'SettingsTooBigError';
  }
}

export function settingsToRow(settings: Settings, userId: string): SettingsRow {
  if (settingsByteLength(settings) > MAX_SETTINGS_BYTES) throw new SettingsTooBigError();
  return { user_id: userId, data: settings };
}

// ---------------------------------------------------------------------------
// Row -> app (PostgREST returns bigint as a JSON number while it fits; Number() guards a string)
// ---------------------------------------------------------------------------

const cents = (value: number | string): number => Number(value);
const centsOpt = (value: number | string | null): number | undefined => (value === null ? undefined : Number(value));

export function accountFromRow(row: AccountRow): Account {
  return {
    id: row.id,
    nickname: row.nickname,
    type: row.type,
    ...opt('last4', row.last4),
    ...opt('balanceCents', centsOpt(row.balance_cents)),
    ...opt('balanceAsOf', row.balance_as_of),
  };
}

export function billFromRow(row: BillRow): Bill {
  return {
    id: row.id,
    name: row.name,
    amountCents: cents(row.amount_cents),
    schedule: row.schedule,
    ...opt('category', row.category),
    ...opt('accountId', row.paid_from_account_id),
    ...opt('paysAccountId', row.pays_account_id),
    ...flag('autoMarkPaid', row.auto_mark_paid),
    ...flag('dateIsEstimate', row.date_is_estimate),
    ...flag('saveForIt', row.save_for_it),
    ...opt('apr', row.apr_bps === null ? null : row.apr_bps / 100),
    ...flag('paused', row.paused_at !== null),
    ...opt('pausedReason', row.paused_reason),
    billType: row.bill_type,
    ...opt('icon', row.icon),
    ...opt('color', row.color),
    ...opt('notes', row.notes),
  };
}

export function paycheckFromRow(row: PaycheckRow): Paycheck {
  const { contractInterval, ...schedule } = row.schedule;
  return {
    id: row.id,
    name: row.name,
    amountCents: cents(row.amount_cents),
    schedule,
    holidayRule: row.holiday_rule,
    ...opt('contractInterval', contractInterval),
    ...opt('depositAccountId', row.deposit_account_id),
    ...flag('isPrimary', row.is_primary),
    ...flag('coverBills', row.split?.coverBills === true),
    ...opt('remainderAccountId', row.split?.remainderAccountId),
    ...opt('icon', row.icon),
    ...opt('color', row.color),
  };
}

export function setAsideFromRow(row: SetAsideRow): SetAside {
  return {
    id: row.id,
    name: row.name,
    amountCents: cents(row.amount_cents),
    enabled: row.enabled,
    ...opt('fromPaycheckId', row.from_paycheck_id),
    ...opt('fromAccountId', row.from_account_id),
    toAccountId: row.to_account_id,
    ...opt('icon', row.icon),
    ...opt('color', row.color),
  };
}

export function recordFromRow(row: RecordRow): OccurrenceRecord {
  return {
    id: occurrenceId(row.kind, row.template_id, row.scheduled_date),
    kind: row.kind,
    templateId: row.template_id,
    scheduledDate: row.scheduled_date,
    status: row.status,
    ...opt('actualAmountCents', centsOpt(row.actual_amount_cents)),
    ...opt('actualDate', row.actual_date),
    ...opt('overrideAmountCents', centsOpt(row.override_amount_cents)),
    ...opt('overrideDate', row.override_date),
    ...opt('note', row.note),
    ...flag('manual', row.manual),
  };
}

export function spendLogFromRow(row: SpendLogRow): SpendLog {
  return {
    id: row.id,
    date: row.logged_on,
    amountCents: cents(row.amount_cents),
    ...opt('note', row.note),
    ...opt('category', row.category),
  };
}

export function settingsFromRow(row: SettingsRow | undefined): Settings {
  return { ...DEFAULT_SETTINGS, ...(row?.data ?? {}) };
}

/** Table per collection, in an order where parents come before the rows that point at them. */
export const TABLES: readonly { collection: CollectionName; table: string }[] = [
  { collection: 'accounts', table: 'accounts' },
  { collection: 'paychecks', table: 'paychecks' },
  { collection: 'bills', table: 'bills' },
  { collection: 'setAsides', table: 'set_asides' },
  { collection: 'records', table: 'occurrence_records' },
  { collection: 'spendLog', table: 'spend_logs' },
];

export function tableOf(collection: CollectionName): string {
  const found = TABLES.find((entry) => entry.collection === collection);
  if (!found) throw new Error(`no table for ${collection}`);
  return found.table;
}

/** Builds the row for any collection item; `now` is only used for a paused bill. */
export function itemToRow<K extends CollectionName>(collection: K, item: CollectionItem<K>, userId: string, idOf: IdOf, now: string): object {
  switch (collection) {
    case 'accounts':
      return accountToRow(item as Account, userId, idOf);
    case 'bills':
      return billToRow(item as Bill, userId, idOf, now);
    case 'paychecks':
      return paycheckToRow(item as Paycheck, userId, idOf);
    case 'setAsides':
      return setAsideToRow(item as SetAside, userId, idOf);
    case 'records':
      return recordToRow(item as OccurrenceRecord, userId, idOf);
    default:
      return spendLogToRow(item as SpendLog, userId, idOf);
  }
}

export interface LoadedRows {
  accounts: AccountRow[];
  paychecks: PaycheckRow[];
  bills: BillRow[];
  set_asides: SetAsideRow[];
  occurrence_records: RecordRow[];
  spend_logs: SpendLogRow[];
  settings: SettingsRow[];
}

export function dataFromRows(rows: LoadedRows): FinanceData {
  return {
    accounts: rows.accounts.map(accountFromRow),
    paychecks: rows.paychecks.map(paycheckFromRow),
    bills: rows.bills.map(billFromRow),
    setAsides: rows.set_asides.map(setAsideFromRow),
    records: rows.occurrence_records.map(recordFromRow),
    spendLog: rows.spend_logs.map(spendLogFromRow),
    settings: settingsFromRow(rows.settings[0]),
  };
}
