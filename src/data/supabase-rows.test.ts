// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BILL_COLOR_NAMES, BILL_ICONS, isStoredBillColor, makeSampleData, type Account, type Bill, type FinanceData, type OccurrenceRecord, type Paycheck, type SetAside, type Settings, type SpendLog } from '../domain';
import { NEW_ACCOUNT, blankDraft, parseApr, stepProblems } from '../screens/edit/draft';
import { COLLECTION_NAMES, DEFAULT_SETTINGS, type CollectionItem } from './mutations';
import {
  TABLES,
  accountToRow,
  UnstorableItemError,
  billFromRow,
  billToRow,
  MAX_SETTINGS_BYTES,
  SettingsTooBigError,
  settingsToRow,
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

// Every sample below is `satisfies Required<T>`: it must list EVERY key of the app type. Adding a field to
// the app type without adding it here fails typecheck; adding it here without mapping it in supabase-rows.ts
// fails the round-trip tests below (the row map would drop it).
const fullAccount = {
  id: 'acct-test-checking',
  nickname: 'Test checking',
  type: 'checking',
  last4: '0001',
  balanceCents: 123456,
  balanceAsOf: '2027-01-01',
} satisfies Required<Account>;

const fullBill = {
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
} satisfies Required<Bill>;

const fullPaycheck = {
  id: 'pay-test-contract',
  name: 'Test contract pay',
  amountCents: 150000,
  schedule: { repeats: 'contract', anchor: '2027-01-08', end: '2027-06-30' },
  holidayRule: 'after',
  contractInterval: 'biweekly',
  depositAccountId: 'acct-test-checking',
  isPrimary: true,
  coverBills: true,
  remainderAccountId: 'acct-test-savings',
  icon: 'bolt',
  color: 'green',
} satisfies Required<Paycheck>;

const fullSetAside = {
  id: 'sa-test',
  name: 'Test move',
  amountCents: 2000,
  enabled: false,
  fromPaycheckId: 'pay-test-contract',
  fromAccountId: 'acct-test-checking',
  toAccountId: 'acct-test-savings',
  icon: 'home',
  color: 'teal',
} satisfies Required<SetAside>;

const fullSpend = { id: 'spend-test', date: '2027-01-16', amountCents: 1250, note: 'Fake lunch', category: 'Food' } satisfies Required<SpendLog>;

const fullSettings = {
  allowanceEnabled: true,
  allowanceCents: 5000,
  reminderDaysBefore: 3,
  remindersEnabled: false,
  savingsTargetCents: 75000,
  categories: ['Food', 'Cards'],
} satisfies Required<Settings>;

const fullRecord = {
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
} satisfies Required<OccurrenceRecord>;

const handMade: FinanceData = {
  accounts: [
    fullAccount,
    { id: 'acct-test-savings', nickname: 'Test savings', type: 'savings' },
    { id: 'acct-test-card', nickname: 'Test card', type: 'credit_card' },
  ],
  paychecks: [fullPaycheck],
  bills: [fullBill],
  setAsides: [fullSetAside],
  records: [fullRecord],
  spendLog: [fullSpend],
  settings: fullSettings,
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
  it('stores a colour trimmed, so a space-padded #hex never exceeds the 32-character column', async () => {
    const idOf = await idOfAll(USER_A, handMade);
    const padded = `   #12abef${' '.repeat(40)}`;
    expect(billToRow({ ...fullBill, color: padded }, USER_A, idOf, NOW).color).toBe('#12abef');
    expect(billToRow({ ...fullBill, color: '   ' }, USER_A, idOf, NOW).color).toBeNull();
  });

  it('rounds a third APR decimal to the nearest basis point', async () => {
    const idOf = await idOfAll(USER_A, handMade);
    expect(billToRow({ ...fullBill, apr: 24.999 }, USER_A, idOf, NOW).apr_bps).toBe(2500);
    expect(billToRow({ ...fullBill, apr: 24.994 }, USER_A, idOf, NOW).apr_bps).toBe(2499);
  });

  it('refuses settings that would not fit the 16000-byte settings column, before anything is sent', () => {
    const small: Settings = { ...DEFAULT_SETTINGS, categories: ['Housing', 'Car'] };
    expect(settingsToRow(small, USER_A).data).toEqual(small);
    const huge: Settings = { ...DEFAULT_SETTINGS, categories: Array.from({ length: 800 }, (_v, i) => `Category number ${i}`) };
    expect(() => settingsToRow(huge, USER_A)).toThrow(SettingsTooBigError);
    expect(MAX_SETTINGS_BYTES).toBeLessThan(16000);
  });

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

  it('round-trips a changed schedule with its earlier rule (Schedule.previous lives in the schedule jsonb)', async () => {
    const previous = { repeats: 'monthly', anchor: '2026-09-17', dayOfMonth: 17, start: '2026-09-17', end: '2027-02-16' };
    const changed: FinanceData = {
      ...handMade,
      bills: handMade.bills.map((bill) => ({ ...bill, schedule: { repeats: 'monthly', anchor: '2027-02-18', dayOfMonth: 18, start: '2027-02-18', previous } })),
      paychecks: handMade.paychecks.map((paycheck) => ({ ...paycheck, schedule: { ...paycheck.schedule, start: '2027-02-05', previous: { repeats: 'biweekly', anchor: '2026-10-09', end: '2027-01-28' } } })),
    };
    const back = dataFromRows(await toRows(changed, USER_A));
    expect(back).toEqual(await remapped(changed, USER_A));
    expect(back.bills[0]?.schedule.previous).toEqual(previous);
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

describe('nothing the app saves is dropped by a row map', () => {
  const keysOf = (items: readonly object[]) => items.map((item) => Object.keys(item).sort());

  it('gives back exactly the keys of each full sample, entity by entity', async () => {
    const back = dataFromRows(await toRows(handMade, USER_A));
    const want = await remapped(handMade, USER_A);
    expect(keysOf(back.accounts)).toEqual(keysOf(want.accounts));
    expect(keysOf(back.paychecks)).toEqual(keysOf(want.paychecks));
    expect(keysOf(back.bills)).toEqual(keysOf(want.bills));
    expect(keysOf(back.setAsides)).toEqual(keysOf(want.setAsides));
    expect(keysOf(back.records)).toEqual(keysOf(want.records));
    expect(keysOf(back.spendLog)).toEqual(keysOf(want.spendLog));
    expect(Object.keys(back.settings).sort()).toEqual(Object.keys(want.settings).sort());
    // The three "look" entities carry icon and color through the row and back, unchanged.
    expect(back.paychecks[0]).toMatchObject({ icon: 'bolt', color: 'green' });
    expect(back.setAsides[0]).toMatchObject({ icon: 'home', color: 'teal', fromAccountId: want.setAsides[0]!.fromAccountId });
    expect(back.bills[0]).toMatchObject({ icon: 'card', color: 'blue' });
  });

  it('writes null for an icon or color that is not set, and reads null back as absent', async () => {
    const idOf = await idOfAll(USER_A, handMade);
    const { icon: _i, color: _c, ...plainPaycheck } = fullPaycheck;
    const { icon: _si, color: _sc, ...plainSetAside } = fullSetAside;
    expect(paycheckToRow(plainPaycheck, USER_A, idOf)).toMatchObject({ icon: null, color: null });
    expect(setAsideToRow(plainSetAside, USER_A, idOf)).toMatchObject({ icon: null, color: null });
    const paycheckBack = dataFromRows({ ...(await toRows(handMade, USER_A)), paychecks: [{ ...paycheckToRow(plainPaycheck, USER_A, idOf) }] }).paychecks[0]!;
    expect(paycheckBack).not.toHaveProperty('icon');
    expect(paycheckBack).not.toHaveProperty('color');
    const setAsideBack = dataFromRows({ ...(await toRows(handMade, USER_A)), set_asides: [{ ...setAsideToRow(plainSetAside, USER_A, idOf) }] }).setAsides[0]!;
    expect(setAsideBack).not.toHaveProperty('icon');
    expect(setAsideBack).not.toHaveProperty('color');
  });

  // The row maps against the live schema: every key a map writes is a column, and every column the maps
  // leave alone is on this list on purpose (server-managed, or no app field for it).
  const MIGRATIONS = join(__dirname, '..', '..', 'supabase', 'migrations');
  function schemaColumns(): Map<string, Set<string>> {
    const sql = readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => readFileSync(join(MIGRATIONS, name), 'utf8'))
      .join('\n');
    const tables = new Map<string, Set<string>>();
    for (const match of sql.matchAll(/create table finance\.(\w+) \(\n([\s\S]*?)\n\);/g)) {
      const columns = new Set<string>();
      for (const line of match[2]!.split('\n')) {
        const column = /^ {2}(\w+) /.exec(line)?.[1];
        if (column && column !== 'constraint') columns.add(column);
      }
      tables.set(match[1]!, columns);
    }
    for (const match of sql.matchAll(/alter table finance\.(\w+) add column (\w+)/g)) tables.get(match[1]!)?.add(match[2]!);
    return tables;
  }
  const UNMAPPED: Record<string, readonly string[]> = {
    accounts: ['sort_order', 'archived_at', 'created_at', 'updated_at'],
    paychecks: ['created_at', 'updated_at'],
    bills: ['balance_cents', 'balance_as_of', 'created_at', 'updated_at'],
    set_asides: ['created_at', 'updated_at'],
    occurrence_records: ['id', 'created_at', 'updated_at'],
    spend_logs: ['created_at', 'updated_at'],
    settings: ['updated_at'],
  };

  it('writes only columns the schema has, and leaves unwritten only the columns listed above', async () => {
    const schema = schemaColumns();
    const rows = (await toRows(handMade, USER_A)) as unknown as Record<string, object[]>;
    expect([...schema.keys()].filter((table) => table in UNMAPPED).sort()).toEqual(Object.keys(UNMAPPED).sort());
    for (const [table, allowedUnmapped] of Object.entries(UNMAPPED)) {
      const columns = schema.get(table);
      expect(columns, `table ${table} in the migrations`).toBeDefined();
      const written = new Set(Object.keys(rows[table]![0]!));
      expect([...written].filter((key) => !columns!.has(key)), `${table}: keys with no column`).toEqual([]);
      expect([...columns!].filter((column) => !written.has(column) && !allowedUnmapped.includes(column)), `${table}: columns no map writes`).toEqual([]);
    }
  });

  it('builds the account row from the full account sample', async () => {
    const idOf = await idOfAll(USER_A, handMade);
    expect(accountToRow(fullAccount, USER_A, idOf)).toMatchObject({ last4: '0001', balance_cents: 123456, balance_as_of: '2027-01-01' });
  });
});

describe('APR is one grammar for the form and the row', () => {
  const aprRow = async (apr: number) => {
    const data = makeSampleData('2027-01-18', 'busy');
    const bill: Bill = { ...data.bills[0]!, apr };
    const idOf = await idOfAll(USER_A, { ...data, bills: [bill] });
    return billToRow(bill, USER_A, idOf, NOW);
  };

  it('every value the form accepts (0.00 to 100.00) is stored as typed and read back unchanged', async () => {
    const data = makeSampleData('2027-01-18', 'busy');
    const bill0 = data.bills[0]!;
    const idOf = await idOfAll(USER_A, { ...data, bills: [bill0] });
    for (let n = 0; n <= 10000; n++) {
      const value = n / 100;
      const forms = new Set([value.toFixed(2), String(value)]);
      for (const typed of forms) {
        for (const text of [typed, `${typed}%`, ` ${typed} % `]) {
          expect(parseApr(text), text).toBe(value);
        }
      }
      const row = billToRow({ ...bill0, apr: value }, USER_A, idOf, NOW);
      expect(row.apr_bps).toBe(n);
      expect(billFromRow(row).apr, String(n)).toBe(value);
    }
  });

  it('refuses every 3-decimal value and anything above 100', () => {
    const accepted: string[] = [];
    for (let n = 0; n <= 100000; n++) {
      if (n % 10 === 0) continue;
      const text = (n / 1000).toFixed(3);
      if (parseApr(text) !== null || parseApr(`${text}%`) !== null) accepted.push(text);
    }
    expect(accepted).toEqual([]);
    for (const text of ['100.01', '101', '1000', '-1', 'abc', '5.', '.5', '1e2']) expect(parseApr(text), text).toBeNull();
    expect(stepProblems({ ...blankDraft('bill', '2027-01-18', makeSampleData('2027-01-18', 'busy')), billType: 'payoff', payAccountId: NEW_ACCOUNT, apr: '24.999' }, 'payoff').join(' ')).toMatch(/at most 2 decimals/);
  });

  it('keeps a 0% rate', async () => {
    expect(billFromRow(await aprRow(0))).toHaveProperty('apr', 0);
  });
});

describe('icon and color fit their columns', () => {
  it('every picker icon id is within 64 characters and every colour within 32', () => {
    for (const id of BILL_ICONS.map((icon) => icon.id)) expect(id.length).toBeLessThanOrEqual(64);
    for (const name of BILL_COLOR_NAMES) expect(name.length).toBeLessThanOrEqual(32);
    for (const hex of ['#abc', '#' + 'aB1'.repeat(2)]) {
      expect(isStoredBillColor(hex)).toBe(true);
      expect(hex.length).toBeLessThanOrEqual(32);
    }
  });
});

describe('a uuid stays only when it is one of the account own row ids', () => {
  it('hashes another account uuid per account and keeps an own one', async () => {
    const mine = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const theirs = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const isOwn = (id: string) => id === mine;
    expect(await remoteId(USER_B, mine, undefined, isOwn)).toBe(mine);
    const moved = await remoteId(USER_B, theirs, undefined, isOwn);
    expect(moved).not.toBe(theirs);
    expect(isUuid(moved)).toBe(true);
    expect(await remoteId(USER_A, theirs, undefined, isOwn)).not.toBe(moved); // per account
    expect(await remoteId(USER_B, theirs, undefined, isOwn)).toBe(moved); // stable
    expect(await remoteId(USER_B, theirs)).toBe(theirs); // no isOwn: every uuid is taken as own (pure map helpers)
  });
});
