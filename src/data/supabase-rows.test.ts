// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { makeSampleData, type Bill, type FinanceData, type OccurrenceRecord, type Paycheck, type SetAside } from '../domain';
import { COLLECTION_NAMES, DEFAULT_SETTINGS, type CollectionItem } from './mutations';
import {
  TABLES,
  UnstorableItemError,
  billToRow,
  dataFromRows,
  idMapFor,
  idsIn,
  isUuid,
  itemToRow,
  paycheckToRow,
  recordFromRow,
  recordToRow,
  remoteId,
  setAsideToRow,
  settingsFromRow,
  spendLogToRow,
  tableOf,
  type LoadedRows,
} from './supabase-rows';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = '2027-01-18T12:00:00.000Z';

async function idOfAll(userId: string, data: FinanceData) {
  return idMapFor(
    userId,
    COLLECTION_NAMES.flatMap((name) => (data[name] as readonly CollectionItem<typeof name>[]).flatMap((item) => idsIn(name, item))),
  );
}

async function toRows(data: FinanceData, userId: string): Promise<LoadedRows> {
  const idOf = await idOfAll(userId, data);
  const out: Record<string, unknown[]> = { settings: [{ user_id: userId, data: data.settings }] };
  for (const { collection, table } of TABLES) {
    out[table] = (data[collection] as readonly CollectionItem<typeof collection>[]).map((item) => itemToRow(collection, item, userId, idOf, NOW));
  }
  return out as unknown as LoadedRows;
}

/** `data` with every app id swapped for the account's row id (what a load returns). */
async function remapped(data: FinanceData, userId: string): Promise<FinanceData> {
  const idOf = await idOfAll(userId, data);
  const re = (id: string | undefined) => (id === undefined ? undefined : idOf(id));
  const pick = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
  return {
    accounts: data.accounts.map((a) => pick({ ...a, id: idOf(a.id) })),
    paychecks: data.paychecks.map((p) => pick({ ...p, id: idOf(p.id), depositAccountId: re(p.depositAccountId), remainderAccountId: re(p.remainderAccountId) })),
    bills: data.bills.map((b) => pick({ ...b, id: idOf(b.id), accountId: re(b.accountId), paysAccountId: re(b.paysAccountId) })),
    setAsides: data.setAsides.map((s) =>
      pick({ ...s, id: idOf(s.id), fromPaycheckId: re(s.fromPaycheckId), fromAccountId: re(s.fromAccountId), toAccountId: re(s.toAccountId) }),
    ),
    records: data.records.map((r) => {
      const templateId = idOf(r.templateId);
      return pick({ ...r, templateId, id: `${r.kind}:${templateId}:${r.scheduledDate}` });
    }),
    spendLog: data.spendLog.map((e) => pick({ ...e, id: idOf(e.id) })),
    settings: data.settings,
  };
}

const fullBill: Bill = {
  id: 'bill-test-card',
  name: 'Test card payment',
  amountCents: 4500,
  schedule: { repeats: 'monthly', anchor: '2027-01-05', dayOfMonth: 5 },
  category: 'Cards',
  accountId: 'acct-test-checking',
  paysAccountId: 'acct-test-card',
  autoMarkPaid: true,
  dateIsEstimate: true,
  saveForIt: true,
  apr: 24.99,
  paused: true,
  pausedReason: 'testing',
  billType: 'payoff',
  icon: 'card',
  color: 'blue',
  notes: 'Fake note',
};

const fullPaycheck: Paycheck = {
  id: 'pay-test-contract',
  name: 'Test contract pay',
  amountCents: 150000,
  schedule: { repeats: 'contract', anchor: '2027-01-08', end: '2027-06-30' },
  holidayRule: 'after',
  contractInterval: { every: 2, unit: 'weeks' } as Paycheck['contractInterval'],
  depositAccountId: 'acct-test-checking',
  isPrimary: true,
  coverBills: true,
  remainderAccountId: 'acct-test-savings',
};

const fullRecord: OccurrenceRecord = {
  id: 'bill:bill-test-card:2027-01-05',
  kind: 'bill',
  templateId: 'bill-test-card',
  scheduledDate: '2027-01-05',
  status: 'paid',
  actualAmountCents: 4400,
  actualDate: '2027-01-04',
  overrideAmountCents: 4600,
  overrideDate: '2027-01-06',
  note: 'Fake',
  manual: true,
};

const handMade: FinanceData = {
  accounts: [
    { id: 'acct-test-checking', nickname: 'Test checking', type: 'checking', last4: '0001', balanceCents: 123456, balanceAsOf: '2027-01-01' },
    { id: 'acct-test-savings', nickname: 'Test savings', type: 'savings' },
    { id: 'acct-test-card', nickname: 'Test card', type: 'credit_card' },
  ],
  paychecks: [fullPaycheck],
  bills: [fullBill],
  setAsides: [
    { id: 'sa-test', name: 'Test move', amountCents: 2000, enabled: false, fromPaycheckId: 'pay-test-contract', fromAccountId: 'acct-test-checking', toAccountId: 'acct-test-savings' },
  ],
  records: [fullRecord],
  spendLog: [{ id: 'spend-test', date: '2027-01-16', amountCents: 1250, note: 'Fake lunch', category: 'Food' }],
  settings: { ...DEFAULT_SETTINGS, allowanceEnabled: true, allowanceCents: 5000, categories: ['Food', 'Cards'] },
};

describe('remoteId', () => {
  it('makes a uuid that is stable for one account and different for another', async () => {
    const a1 = await remoteId(USER_A, 'bill-x');
    expect(isUuid(a1)).toBe(true);
    expect(a1[14]).toBe('8');
    expect(['8', '9', 'a', 'b']).toContain(a1[19]);
    expect(await remoteId(USER_A, 'bill-x')).toBe(a1);
    expect(await remoteId(USER_B, 'bill-x')).not.toBe(a1);
    expect(await remoteId(USER_A, 'bill-y')).not.toBe(a1);
  });

  it('keeps an id that already is a uuid (lowercased)', async () => {
    const id = '0B4C11CC-5445-40EC-A9ED-33D5A6C4E28E';
    expect(await remoteId(USER_A, id)).toBe(id.toLowerCase());
  });

  it('refuses an id the map was not built for', async () => {
    const idOf = await idMapFor(USER_A, ['a']);
    expect(() => idOf('b')).toThrow(/not prepared/);
  });
});

describe('field maps', () => {
  it('names the columns as the schema does', async () => {
    const idOf = await idOfAll(USER_A, handMade);
    const bill = billToRow(fullBill, USER_A, idOf, NOW);
    expect(bill).toMatchObject({ amount_cents: 4500, bill_type: 'payoff', apr_bps: 2499, paused_at: NOW, icon: 'card', color: 'blue', notes: 'Fake note' });
    expect(bill.paid_from_account_id).toBe(idOf('acct-test-checking'));
    const pay = paycheckToRow(fullPaycheck, USER_A, idOf);
    expect(pay.schedule).toMatchObject({ repeats: 'contract', contractInterval: fullPaycheck.contractInterval });
    expect(pay.split).toEqual({ coverBills: true, remainderAccountId: idOf('acct-test-savings') });
    expect(spendLogToRow(handMade.spendLog[0]!, USER_A, idOf)).toMatchObject({ logged_on: '2027-01-16', amount_cents: 1250 });
    const record = recordToRow(fullRecord, USER_A, idOf);
    expect(record).not.toHaveProperty('id');
    expect(record).toMatchObject({ template_id: idOf('bill-test-card'), actual_amount_cents: 4400, override_date: '2027-01-06' });
    expect(setAsideToRow(handMade.setAsides[0]!, USER_A, idOf).from_account_id).toBe(idOf('acct-test-checking'));
  });

  it('works out bill_type for an older bill without one', async () => {
    const { billType: _drop, ...older } = fullBill;
    const idOf = await idOfAll(USER_A, handMade);
    expect(billToRow(older, USER_A, idOf, NOW).bill_type).toMatch(/^(fixed|fixed_term|variable|payoff|one_time)$/);
  });

  it('refuses a set-aside without a target account', async () => {
    const loose: SetAside = { id: 'sa-loose', name: 'Loose', amountCents: 1, enabled: true };
    const idOf = await idMapFor(USER_A, ['sa-loose']);
    expect(() => setAsideToRow(loose, USER_A, idOf)).toThrow(UnstorableItemError);
  });

  it('round-trips every field of a hand-made data set', async () => {
    expect(dataFromRows(await toRows(handMade, USER_A))).toEqual(await remapped(handMade, USER_A));
  });

  it.each(['basic', 'busy', 'three-paycheck-month', 'overdue', 'cards-and-loans'] as const)('round-trips the %s sample', async (preset) => {
    const data = makeSampleData('2027-01-18', preset);
    const storable = { ...data, setAsides: data.setAsides.filter((s) => s.toAccountId) };
    const back = dataFromRows(await toRows(storable, USER_A));
    const expected = await remapped(storable, USER_A);
    // billType is always stored; a sample bill without one comes back with the worked-out type.
    expect(back.bills.map(({ billType: _b, ...rest }) => rest)).toEqual(expected.bills.map(({ billType: _b, ...rest }) => rest));
    expect({ ...back, bills: [] }).toEqual({ ...expected, bills: [] });
  });

  it('reads bigint money sent as a string and fills missing settings with the defaults', () => {
    const record = recordFromRow({
      user_id: USER_A,
      kind: 'paycheck',
      template_id: USER_B,
      scheduled_date: '2027-01-15',
      status: 'received',
      actual_amount_cents: '200000' as unknown as number,
      actual_date: null,
      override_amount_cents: null,
      override_date: null,
      note: null,
      manual: false,
    });
    expect(record).toEqual({ id: `paycheck:${USER_B}:2027-01-15`, kind: 'paycheck', templateId: USER_B, scheduledDate: '2027-01-15', status: 'received', actualAmountCents: 200000 });
    expect(settingsFromRow(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('lists parents before children and knows every collection', () => {
    expect(TABLES.map((t) => t.table)).toEqual(['accounts', 'paychecks', 'bills', 'set_asides', 'occurrence_records', 'spend_logs']);
    for (const name of COLLECTION_NAMES) expect(tableOf(name)).toBeTruthy();
  });
});
