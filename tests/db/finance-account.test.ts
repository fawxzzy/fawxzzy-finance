// @vitest-environment node
// Scratch-database proof for the account sync: the real *_finance_schema.sql and
// *_finance_set_aside_from_account.sql migrations (and the new rollback) run
// verbatim in an in-memory pglite Postgres, and rows built by the app's own
// field maps (src/data/supabase-rows.ts) are written and read back as two fake
// accounts through row level security. Stand-ins (not the real Supabase
// objects): roles anon / authenticated / service_role, schema auth with
// auth.users (id only) and auth.uid() reading request.jwt.claim.sub.
// All ids and values are fake.
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeSampleData, type FinanceData } from '../../src/domain';
import { COLLECTION_NAMES, type CollectionItem } from '../../src/data/mutations';
import {
  TABLES,
  UnstorableItemError,
  dataFromRows,
  idMapFor,
  idsIn,
  itemToRow,
  settingsToRow,
  type LoadedRows,
} from '../../src/data/supabase-rows';

// Files are found by suffix: a 14-digit stamp written out here can read as a
// Luhn-valid card number to privacy:check.
function readOnly(dir: string, suffix: string): string {
  const url = new URL(`../../supabase/${dir}/`, import.meta.url);
  const matches = readdirSync(url).filter((f) => f.endsWith(suffix));
  if (matches.length !== 1) throw new Error(`expected one ${dir}/*${suffix}, found ${matches.length}`);
  return readFileSync(new URL(matches[0] ?? '', url), 'utf8');
}

const SCHEMA = readOnly('migrations', '_finance_schema.sql');
const SCHEMA_ROLLBACK = readOnly('rollback', '_finance_schema.rollback.sql');
const FROM_ACCOUNT = readOnly('migrations', '_finance_set_aside_from_account.sql');
const FROM_ACCOUNT_ROLLBACK = readOnly('rollback', '_finance_set_aside_from_account.rollback.sql');

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = '2027-01-18T12:00:00.000Z';

const STUB_SQL = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  create schema other;
  create table other.keep (id integer primary key, label text not null);
  insert into other.keep values (1, 'untouched');
  insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
`;

const OWNER_TABLES = [...TABLES.map((t) => t.table), 'settings'] as const;

async function freshDb(withFromAccount = true): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(STUB_SQL);
  await db.exec(SCHEMA);
  if (withFromAccount) await db.exec(FROM_ACCOUNT);
  return db;
}

function asUser<T>(db: PGlite, sub: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]);
    await tx.exec('set local role authenticated');
    return fn(tx);
  });
}

/** Every object outside schema finance, with its definition fingerprint. */
async function outsideFinance(db: PGlite): Promise<string[]> {
  const res = await db.query<{ what: string }>(`
    select n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' ||
           coalesce((select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum)
                       from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '') as what
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('auth', 'other', 'public')
     order by 1`);
  return res.rows.map((r) => r.what);
}

async function columnsOf(db: PGlite, table: string): Promise<string[]> {
  const res = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_schema = 'finance' and table_name = $1 order by ordinal_position`,
    [table],
  );
  return res.rows.map((r) => r.column_name);
}

/** The rows the app's field maps build for `data`, parents first, as the Supabase repository sends them. */
async function rowsFor(data: FinanceData, userId: string): Promise<{ table: string; rows: Record<string, unknown>[] }[]> {
  const idOf = await idMapFor(
    userId,
    COLLECTION_NAMES.flatMap((name) => (data[name] as readonly CollectionItem<typeof name>[]).flatMap((item) => idsIn(name, item))),
  );
  const out = TABLES.map(({ collection, table }) => ({
    table,
    rows: (data[collection] as readonly CollectionItem<typeof collection>[]).flatMap((item) => {
      try {
        return [itemToRow(collection, item, userId, idOf, NOW) as Record<string, unknown>];
      } catch (error) {
        if (error instanceof UnstorableItemError) return [];
        throw error;
      }
    }),
  }));
  out.push({ table: 'settings', rows: [settingsToRow(data.settings, userId) as unknown as Record<string, unknown>] });
  return out;
}

const param = (value: unknown): unknown => (value !== null && typeof value === 'object' ? JSON.stringify(value) : value);

async function insertRows(tx: Transaction | PGlite, table: string, rows: Record<string, unknown>[]): Promise<void> {
  for (const row of rows) {
    const cols = Object.keys(row);
    const values = cols.map((_, i) => `$${i + 1}`).join(', ');
    await tx.query(`insert into finance.${table} (${cols.join(', ')}) values (${values})`, cols.map((c) => param(row[c])));
  }
}

async function writeAs(db: PGlite, userId: string, data: FinanceData): Promise<void> {
  const plan = await rowsFor(data, userId);
  await asUser(db, userId, async (tx) => {
    for (const { table, rows } of plan) await insertRows(tx, table, rows);
  });
}

/** Rows as PostgREST returns them: JSON (dates as YYYY-MM-DD, bigint as numbers). */
async function readAs(db: PGlite, userId: string): Promise<LoadedRows> {
  return asUser(db, userId, async (tx) => {
    const out: Record<string, unknown[]> = {};
    for (const table of OWNER_TABLES) {
      const res = await tx.query<{ rows: unknown[] }>(
        `select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]'::jsonb) as rows
           from (select *${table === 'settings' ? ', updated_at as created_at, user_id as id' : ''} from finance.${table}) t`,
      );
      out[table] = res.rows[0]?.rows ?? [];
    }
    return out as unknown as LoadedRows;
  });
}

async function countAs(db: PGlite, userId: string, table: string): Promise<number> {
  return asUser(db, userId, async (tx) => {
    const res = await tx.query<{ n: number }>(`select count(*)::int as n from finance.${table}`);
    return res.rows[0]?.n ?? -1;
  });
}

const byId = <T extends { id: string }>(list: readonly T[]): T[] => [...list].sort((a, b) => a.id.localeCompare(b.id));

function sorted(data: FinanceData): FinanceData {
  return {
    accounts: byId(data.accounts),
    paychecks: byId(data.paychecks),
    bills: byId(data.bills),
    setAsides: byId(data.setAsides),
    records: byId(data.records),
    spendLog: byId(data.spendLog),
    settings: data.settings,
  };
}

async function sentAsData(data: FinanceData, userId: string): Promise<FinanceData> {
  const plan = await rowsFor(data, userId);
  const rows = Object.fromEntries(plan.map(({ table, rows: r }) => [table, r])) as unknown as LoadedRows;
  return dataFromRows(rows);
}

describe('finance set_asides.from_account_id migration', { timeout: 60_000 }, () => {
  it('refuses to run before the schema migration and changes nothing', async () => {
    const db = new PGlite();
    await db.exec(STUB_SQL);
    const before = await outsideFinance(db);
    await expect(db.exec(FROM_ACCOUNT)).rejects.toThrow(/FINANCE_SCHEMA_MISSING/);
    await db.exec('rollback');
    expect(await outsideFinance(db)).toEqual(before);
    await db.close();
  });

  it('adds only the one column, its foreign key and index, and refuses a second run', async () => {
    const db = await freshDb(false);
    const outsideBefore = await outsideFinance(db);
    const columnsBefore = Object.fromEntries(await Promise.all(OWNER_TABLES.map(async (t) => [t, await columnsOf(db, t)])));
    await db.exec(FROM_ACCOUNT);
    expect(await outsideFinance(db)).toEqual(outsideBefore);
    for (const table of OWNER_TABLES) {
      const expected = table === 'set_asides' ? [...(columnsBefore[table] as string[]), 'from_account_id'] : columnsBefore[table];
      expect(await columnsOf(db, table)).toEqual(expected);
    }
    const objects = await db.query<{ name: string }>(
      `select conname as name from pg_constraint where conname = 'set_asides_from_account_fkey'
       union all select indexname from pg_indexes where schemaname = 'finance' and indexname = 'set_asides_from_account_idx'`,
    );
    expect(objects.rows.map((r) => r.name).sort()).toEqual(['set_asides_from_account_fkey', 'set_asides_from_account_idx']);
    await expect(db.exec(FROM_ACCOUNT)).rejects.toThrow(/FINANCE_FROM_ACCOUNT_EXISTS/);
    await db.exec('rollback');
    expect(await columnsOf(db, 'set_asides')).toContain('from_account_id');
    await db.close();
  });
});

describe('finance rows per account', { timeout: 60_000 }, () => {
  let db: PGlite;
  const dataA = makeSampleData('2027-01-18', 'busy');

  beforeAll(async () => {
    db = await freshDb();
    await writeAs(db, USER_A, dataA);
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  it('stores every field the app keeps: what was sent comes back the same', async () => {
    const back = dataFromRows(await readAs(db, USER_A));
    expect(sorted(back)).toEqual(sorted(await sentAsData(dataA, USER_A)));
    expect(back.bills.length).toBe(dataA.bills.length);
    expect(back.records.length).toBe(dataA.records.length);
  });

  it('keeps a set-aside source account (from_account_id) through the database', async () => {
    const withSource = dataA.setAsides.filter((s) => s.fromAccountId && s.toAccountId);
    expect(withSource.length).toBeGreaterThan(0);
    const back = dataFromRows(await readAs(db, USER_A));
    expect(back.setAsides.filter((s) => s.fromAccountId).length).toBe(withSource.length);
  });

  it('shows another account none of the rows and lets it change none', async () => {
    for (const table of OWNER_TABLES) {
      expect(await countAs(db, USER_A, table)).toBeGreaterThan(0);
      expect(await countAs(db, USER_B, table)).toBe(0);
    }
    const changed = await asUser(db, USER_B, async (tx) => {
      let n = 0;
      for (const table of OWNER_TABLES) {
        const set = table === 'settings' ? `data = '{}'::jsonb` : 'updated_at = now()';
        n += (await tx.query(`update finance.${table} set ${set}`)).affectedRows ?? 0;
        n += (await tx.query(`delete from finance.${table}`)).affectedRows ?? 0;
      }
      return n;
    });
    expect(changed).toBe(0);
    for (const table of OWNER_TABLES) expect(await countAs(db, USER_A, table)).toBeGreaterThan(0);
  });

  it('refuses a row written for another account', async () => {
    await expect(
      asUser(db, USER_B, (tx) =>
        tx.query(`insert into finance.accounts (user_id, nickname, type) values ($1, 'Test checking', 'checking')`, [USER_A]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('lets two accounts hold the same device ids without a collision', async () => {
    await writeAs(db, USER_B, dataA);
    const backB = dataFromRows(await readAs(db, USER_B));
    expect(backB.bills.length).toBe(dataA.bills.length);
    const backA = dataFromRows(await readAs(db, USER_A));
    expect(sorted(backA)).toEqual(sorted(await sentAsData(dataA, USER_A)));
    const idsA = new Set(backA.bills.map((b) => b.id));
    expect(backB.bills.some((b) => idsA.has(b.id))).toBe(false);
  });

  it('cannot point a set-aside at another account’s account', async () => {
    const accountOfA = (await readAs(db, USER_A)).accounts[0]?.id;
    const ownTarget = (await readAs(db, USER_B)).accounts[0]?.id;
    expect(accountOfA && ownTarget).toBeTruthy();
    await expect(
      asUser(db, USER_B, (tx) =>
        tx.query(
          `insert into finance.set_asides (user_id, name, amount_cents, to_account_id, from_account_id) values ($1, 'Test move', 100, $2, $3)`,
          [USER_B, ownTarget, accountOfA],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('finance from_account_id delete and rollback', { timeout: 60_000 }, () => {
  it('clears only from_account_id when the source account is deleted', async () => {
    const db = await freshDb();
    const ids = await asUser(db, USER_A, async (tx) => {
      const from = await tx.query<{ id: string }>(`insert into finance.accounts (nickname, type) values ('Test checking', 'checking') returning id`);
      const to = await tx.query<{ id: string }>(`insert into finance.accounts (nickname, type) values ('Test savings', 'savings') returning id`);
      const fromId = from.rows[0]?.id;
      const toId = to.rows[0]?.id;
      await tx.query(`insert into finance.set_asides (name, amount_cents, to_account_id, from_account_id) values ('Test move', 100, $1, $2)`, [toId, fromId]);
      await tx.query(`delete from finance.accounts where id = $1`, [fromId]);
      return { toId };
    });
    const rows = await db.query<{ to_account_id: string; from_account_id: string | null; user_id: string }>(
      `select to_account_id, from_account_id, user_id from finance.set_asides`,
    );
    expect(rows.rows).toEqual([{ to_account_id: ids.toId, from_account_id: null, user_id: USER_A }]);
    await db.close();
  });

  it('rolls back to exactly the schema before it, keeping every row', async () => {
    const db = await freshDb(false);
    const columnsBefore = await columnsOf(db, 'set_asides');
    await db.exec(FROM_ACCOUNT);
    await writeAs(db, USER_A, makeSampleData('2027-01-18', 'busy'));
    const countBefore = await countAs(db, USER_A, 'set_asides');
    const outsideBefore = await outsideFinance(db);
    await db.exec(FROM_ACCOUNT_ROLLBACK);
    expect(await columnsOf(db, 'set_asides')).toEqual(columnsBefore);
    expect(await countAs(db, USER_A, 'set_asides')).toBe(countBefore);
    expect(await outsideFinance(db)).toEqual(outsideBefore);
    const left = await db.query(
      `select 1 from pg_constraint where conname = 'set_asides_from_account_fkey'
       union all select 1 from pg_indexes where indexname = 'set_asides_from_account_idx'`,
    );
    expect(left.rows).toEqual([]);
    await expect(db.exec(FROM_ACCOUNT_ROLLBACK)).rejects.toThrow(/FINANCE_FROM_ACCOUNT_MISSING/);
    await db.exec('rollback');
    await db.close();
  });

  it('refuses to roll back while another object depends on the column, and changes nothing', async () => {
    const db = await freshDb();
    await db.exec(`create view other.sources as select from_account_id from finance.set_asides`);
    await expect(db.exec(FROM_ACCOUNT_ROLLBACK)).rejects.toThrow(/FINANCE_FROM_ACCOUNT_DEPENDENTS/);
    await db.exec('rollback');
    expect(await columnsOf(db, 'set_asides')).toContain('from_account_id');
    await db.close();
  });

  it('leaves the whole-schema rollback working after it', async () => {
    const db = await freshDb();
    const keep = await db.query(`select label from other.keep`);
    await db.exec(SCHEMA_ROLLBACK);
    expect((await db.query(`select to_regnamespace('finance') as n`)).rows).toEqual([{ n: null }]);
    expect((await db.query(`select label from other.keep`)).rows).toEqual(keep.rows);
    await db.close();
  });
});
