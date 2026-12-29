// @vitest-environment node
// Scratch-database proof for supabase/migrations/*_finance_schema.sql.
// Runs the real migration and rollback files verbatim in an in-memory pglite
// Postgres. Stand-ins (not the real Supabase objects): roles anon /
// authenticated / service_role, schema auth with auth.users (id only) and
// auth.uid() reading request.jwt.claim.sub. All ids and values are fake.
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Files are found by suffix: a 14-digit stamp written out here can read as a
// Luhn-valid card number to privacy:check.
function readOnly(dir: string, suffix: string): string {
  const url = new URL(`../../supabase/${dir}/`, import.meta.url);
  const matches = readdirSync(url).filter((f) => f.endsWith(suffix));
  if (matches.length !== 1) throw new Error(`expected one ${dir}/*${suffix}, found ${matches.length}`);
  return readFileSync(new URL(matches[0] ?? '', url), 'utf8');
}

const MIGRATION = readOnly('migrations', '_finance_schema.sql');
const ROLLBACK = readOnly('rollback', '_finance_schema.rollback.sql');

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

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

type Role = 'anon' | 'authenticated' | 'service_role';
interface Refs {
  accountId: string;
  paycheckId: string;
}
interface OwnerTable {
  table: string;
  insert: (userId: string, refs: Refs) => [string, unknown[]];
  update: string;
  key: 'id' | 'user_id';
  resetOwn?: string;
}

let endpointSeq = 0;

const OWNER_TABLES: OwnerTable[] = [
  {
    table: 'accounts',
    insert: (u) => [
      `insert into finance.accounts (user_id, nickname, type, last4) values ($1, 'Test checking', 'checking', '0001')`,
      [u],
    ],
    update: `nickname = 'Renamed'`,
    key: 'id',
  },
  {
    table: 'paychecks',
    insert: (u, r) => [
      `insert into finance.paychecks (user_id, name, amount_cents, schedule, deposit_account_id, is_primary)
       values ($1, 'Test pay', 200000, '{"repeats":"biweekly","anchor":"2027-01-15"}', $2, true)`,
      [u, r.accountId],
    ],
    update: `name = 'Renamed'`,
    key: 'id',
  },
  {
    table: 'bills',
    insert: (u, r) => [
      `insert into finance.bills (user_id, name, amount_cents, bill_type, schedule, paid_from_account_id)
       values ($1, 'Test rent', 90000, 'fixed', '{"repeats":"monthly","anchor":"2027-01-17"}', $2)`,
      [u, r.accountId],
    ],
    update: `name = 'Renamed'`,
    key: 'id',
  },
  {
    table: 'set_asides',
    insert: (u, r) => [
      `insert into finance.set_asides (user_id, name, amount_cents, to_account_id, from_paycheck_id)
       values ($1, 'Test groceries', 20000, $2, $3)`,
      [u, r.accountId, r.paycheckId],
    ],
    update: `name = 'Renamed'`,
    key: 'id',
  },
  {
    table: 'occurrence_records',
    insert: (u, r) => [
      `insert into finance.occurrence_records (user_id, kind, template_id, scheduled_date, status, manual)
       values ($1, 'paycheck', $2, (date '2027-01-01' + (random() * 3000)::int), 'received', true)`,
      [u, r.paycheckId],
    ],
    update: `note = 'Renamed'`,
    key: 'id',
  },
  {
    table: 'spend_logs',
    insert: (u) => [
      `insert into finance.spend_logs (user_id, logged_on, amount_cents, category) values ($1, '2027-01-16', 1250, 'food')`,
      [u],
    ],
    update: `note = 'Renamed'`,
    key: 'id',
  },
  {
    table: 'settings',
    insert: (u) => [`insert into finance.settings (user_id, data) values ($1, '{"remindersEnabled":true}')`, [u]],
    update: `data = '{"remindersEnabled":false}'`,
    key: 'user_id',
    resetOwn: `delete from finance.settings where user_id = $1`,
  },
  {
    table: 'push_subscriptions',
    insert: (u) => {
      endpointSeq += 1;
      return [
        `insert into finance.push_subscriptions (user_id, endpoint, p256dh, auth_secret)
         values ($1, $2, 'fake-p256dh', 'fake-auth')`,
        [u, `https://push.example.test/sub/${endpointSeq}`],
      ];
    },
    update: `user_agent = 'Renamed'`,
    key: 'id',
  },
];

const ALL_TABLES = [...OWNER_TABLES.map((t) => t.table), 'reminder_log', 'testers'];

async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(STUB_SQL);
  return db;
}

function as<T>(db: PGlite, role: Role, sub: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub ?? '']);
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}

async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const res = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) s`, params);
  return res.rows[0]?.n ?? -1;
}

// S select, I insert, U update, D delete, T truncate, R references, G trigger.
// TRUNCATE bypasses RLS, so clients must never hold it.
const TABLE_PRIVILEGES: [string, string][] = [
  ['S', 'SELECT'],
  ['I', 'INSERT'],
  ['U', 'UPDATE'],
  ['D', 'DELETE'],
  ['T', 'TRUNCATE'],
  ['R', 'REFERENCES'],
  ['G', 'TRIGGER'],
];

function documentedPrivileges(role: string, table: string): string {
  if (role === 'service_role') return 'SIUDTRG';
  if (role === 'anon' || table === 'reminder_log') return '';
  if (table === 'testers') return 'S';
  return 'SIUD';
}

async function expectDocumentedPrivileges(db: PGlite): Promise<void> {
  const columns = TABLE_PRIVILEGES.map(
    ([code, priv]) => `case when has_table_privilege(r.role, c.oid, '${priv}') then '${code}' end`,
  ).join(', ');
  const res = await db.query<{ role: string; tbl: string; privs: string }>(
    `select r.role, c.relname as tbl, concat(${columns}) as privs
       from pg_class c
       cross join (values ('anon'), ('authenticated'), ('service_role')) r(role)
      where c.relnamespace = 'finance'::regnamespace and c.relkind = 'r'
      order by 1, 2`,
  );
  expect(res.rows).toHaveLength(ALL_TABLES.length * 3);
  for (const row of res.rows) {
    expect(`${row.role}.${row.tbl}=${row.privs}`).toBe(`${row.role}.${row.tbl}=${documentedPrivileges(row.role, row.tbl)}`);
  }
  const publicGrants = await db.query<{ what: string }>(
    `select c.relname || ':' || a.privilege_type as what
       from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      where c.relnamespace = 'finance'::regnamespace and a.grantee = 0`,
  );
  expect(publicGrants.rows).toEqual([]);
}

async function expectDocumentedSchemaAndFunctionPrivileges(db: PGlite): Promise<void> {
  const res = await db.query<{ role: string; usage: boolean; create: boolean; execute: boolean }>(
    `select r.role,
            has_schema_privilege(r.role, 'finance', 'USAGE') as usage,
            has_schema_privilege(r.role, 'finance', 'CREATE') as create,
            has_function_privilege(r.role, 'finance.touch_updated_at()', 'EXECUTE') as execute
       from (values ('anon'), ('authenticated'), ('service_role')) r(role) order by 1`,
  );
  expect(res.rows).toEqual([
    { role: 'anon', usage: false, create: false, execute: false },
    { role: 'authenticated', usage: true, create: false, execute: false },
    { role: 'service_role', usage: true, create: false, execute: false },
  ]);
}

// Everything outside schema finance that the migration could plausibly touch:
// namespaces and their ACLs, relations, columns, constraints, functions, types,
// triggers, policies, roles, default ACLs, extensions and the database ACL.
// Excluded on purpose: the finance schema itself, pg_toast (storage of finance
// tables) and the internal RI triggers that a foreign key from a finance table
// to auth.users installs on auth.users (owned by, and dropped with, the finance
// constraint).
const OUTSIDE_FINANCE_FINGERPRINT = `
  with fin as (select oid from pg_namespace where nspname = 'finance')
  select 'nsp ' || nspname || ' ' || coalesce(nspacl::text, '-') as item
    from pg_namespace where nspname not in ('finance', 'pg_toast') and nspname not like 'pg_temp%' and nspname not like 'pg_toast_temp%'
  union all
  select 'rel ' || c.relnamespace::regnamespace || '.' || c.relname || ' ' || c.relkind::text || ' ' || coalesce(c.relacl::text, '-')
         || ' rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity
    from pg_class c
   where c.relnamespace not in (select oid from fin) and c.relnamespace <> 'pg_toast'::regnamespace
     and c.relnamespace::regnamespace::text not like 'pg_temp%'
  union all
  select 'col ' || a.attrelid::regclass || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || ' nn=' || a.attnotnull || ' ' || coalesce(a.attacl::text, '-')
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace::regnamespace::text in ('auth', 'other', 'public') and a.attnum > 0
  union all
  select 'con ' || k.conrelid::regclass || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid)
    from pg_constraint k where k.connamespace not in (select oid from fin)
  union all
  select 'fn ' || p.oid::regprocedure || ' ' || coalesce(p.proacl::text, '-') || ' definer=' || p.prosecdef
         || ' ' || coalesce(p.proconfig::text, '-')
    from pg_proc p where p.pronamespace not in (select oid from fin)
  union all
  select 'typ ' || t.typnamespace::regnamespace || '.' || t.typname
    from pg_type t where t.typnamespace not in (select oid from fin) and t.typnamespace <> 'pg_toast'::regnamespace
  union all
  select 'trg ' || g.tgrelid::regclass || ' ' || g.tgname || ' internal=' || g.tgisinternal
    from pg_trigger g join pg_class c on c.oid = g.tgrelid
   where c.relnamespace not in (select oid from fin)
     and not (g.tgisinternal and g.tgconstraint in (
       select k.oid from pg_constraint k where k.connamespace in (select oid from fin)))
  union all
  select 'pol ' || p.polrelid::regclass || ' ' || p.polname
    from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace not in (select oid from fin)
  union all
  select 'role ' || rolname || ' super=' || rolsuper || ' bypass=' || rolbypassrls || ' inherit=' || rolinherit
         || ' login=' || rolcanlogin || ' ' || coalesce(rolconfig::text, '-')
    from pg_roles
  union all
  select 'member ' || m.roleid::regrole || '>' || m.member::regrole from pg_auth_members m
  union all
  select 'defacl ' || d.defaclrole::regrole || ' ' || d.defaclnamespace::text || ' ' || d.defaclobjtype::text || ' ' || d.defaclacl::text
    from pg_default_acl d
  union all
  select 'ext ' || extname || ' ' || extversion from pg_extension
  union all
  select 'db ' || datname || ' ' || coalesce(datacl::text, '-') from pg_database where datname = current_database()
  order by 1`;

async function outsideFinance(db: PGlite): Promise<string[]> {
  const res = await db.query<{ item: string }>(OUTSIDE_FINANCE_FINGERPRINT);
  return res.rows.map((r) => r.item);
}

async function insertOwn(db: PGlite | Transaction, t: OwnerTable, userId: string, refs: Refs): Promise<void> {
  const [sql, params] = t.insert(userId, refs);
  await db.query(sql, params);
}

async function seedUser(db: PGlite, userId: string): Promise<Refs> {
  const account = await db.query<{ id: string }>(
    `insert into finance.accounts (user_id, nickname, type) values ($1, 'Seed checking', 'checking') returning id`,
    [userId],
  );
  const accountId = account.rows[0]?.id ?? '';
  const paycheck = await db.query<{ id: string }>(
    `insert into finance.paychecks (user_id, name, amount_cents, schedule, deposit_account_id)
     values ($1, 'Seed pay', 100000, '{"repeats":"weekly","anchor":"2027-01-01"}', $2) returning id`,
    [userId, accountId],
  );
  const refs = { accountId, paycheckId: paycheck.rows[0]?.id ?? '' };
  for (const t of OWNER_TABLES) await insertOwn(db, t, userId, refs);
  await db.query(`insert into finance.testers (user_id, note) values ($1, 'seed')`, [userId]);
  await db.query(`insert into finance.reminder_log (user_id, dedupe_key) values ($1, 'bill:x:2027-01-17:2')`, [userId]);
  return refs;
}

function statements(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('--'))
    .join(' ')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

describe('finance lock timeout', () => {
  it.each([
    ['migration', MIGRATION],
    ['rollback', ROLLBACK],
  ])('%s sets a transaction-local lock_timeout as its first statement after begin', (_name, sql) => {
    const [first, second] = statements(sql);
    expect(first).toBe('begin');
    expect(second).toBe("set local lock_timeout = '3s'");
  });
});

describe('finance migration apply', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await freshDb();
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  it('applies once on a database without schema finance', async () => {
    await db.exec(MIGRATION);
    expect(await count(db, `select 1 from pg_namespace where nspname = 'finance'`)).toBe(1);
    expect(
      await count(db, `select 1 from pg_class where relnamespace = 'finance'::regnamespace and relkind = 'r'`),
    ).toBe(ALL_TABLES.length);
  });

  it('alters nothing outside schema finance', async () => {
    const other = await freshDb();
    try {
      const before = await outsideFinance(other);
      expect(before.some((item) => item.startsWith('rel auth.users '))).toBe(true);
      await other.exec(MIGRATION);
      expect(await outsideFinance(other)).toEqual(before);
    } finally {
      await other.close();
    }
  }, 60_000);

  it('refuses a second run and leaves the existing schema intact', async () => {
    await db.query(`insert into finance.accounts (user_id, nickname, type) values ($1, 'Keep me', 'cash')`, [USER_A]);
    await expect(db.exec(MIGRATION)).rejects.toThrow(/FINANCE_SCHEMA_EXISTS/);
    await db.exec('rollback');
    const rows = await db.query<{ nickname: string }>(`select nickname from finance.accounts`);
    expect(rows.rows.map((r) => r.nickname)).toEqual(['Keep me']);
  });
});

describe('finance schema access', () => {
  let db: PGlite;
  let refsA: Refs;
  let refsB: Refs;

  beforeAll(async () => {
    db = await freshDb();
    await db.exec(MIGRATION);
    refsA = await seedUser(db, USER_A);
    refsB = await seedUser(db, USER_B);
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  describe.each(OWNER_TABLES)('owner table $table', (t) => {
    const fq = `finance.${t.table}`;

    it('user A sees only own rows', async () => {
      const rows = await as(db, 'authenticated', USER_A, (tx) =>
        tx.query<{ user_id: string }>(`select user_id from ${fq}`),
      );
      expect(rows.rows.length).toBeGreaterThan(0);
      expect(new Set(rows.rows.map((r) => r.user_id))).toEqual(new Set([USER_A]));
    });

    it('user A cannot insert a row owned by user B', async () => {
      await expect(as(db, 'authenticated', USER_A, (tx) => insertOwn(tx, t, USER_B, refsB))).rejects.toThrow(
        /row-level security/,
      );
    });

    it('user A can insert, update and delete own rows', async () => {
      const result = await as(db, 'authenticated', USER_A, async (tx) => {
        if (t.resetOwn) await tx.query(t.resetOwn, [USER_A]);
        const [sql, params] = t.insert(USER_A, refsA);
        const inserted = await tx.query<{ key: string; user_id: string }>(
          `${sql} returning ${t.key} as key, user_id`,
          params,
        );
        const key = inserted.rows[0]?.key;
        const updated = await tx.query(`update ${fq} set ${t.update} where ${t.key} = $1 returning 1`, [key]);
        const deleted = await tx.query(`delete from ${fq} where ${t.key} = $1 returning 1`, [key]);
        await tx.rollback();
        return { owner: inserted.rows[0]?.user_id, updated: updated.rows.length, deleted: deleted.rows.length };
      });
      expect(result).toEqual({ owner: USER_A, updated: 1, deleted: 1 });
    });

    it('user A cannot update user B rows', async () => {
      const before = await count(db, `select 1 from ${fq} where user_id = $1`, [USER_B]);
      const updated = await as(db, 'authenticated', USER_A, (tx) =>
        tx.query(`update ${fq} set ${t.update} where user_id = $1 returning 1`, [USER_B]),
      );
      expect(updated.rows).toHaveLength(0);
      expect(await count(db, `select 1 from ${fq} where user_id = $1 and (${t.update.replace(' = ', ' is distinct from ')})`, [USER_B])).toBe(before);
    });

    it('user A cannot move own rows to user B', async () => {
      await expect(
        as(db, 'authenticated', USER_A, (tx) => tx.query(`update ${fq} set user_id = $1`, [USER_B])),
      ).rejects.toThrow(/row-level security/);
    });

    it('user A cannot delete user B rows', async () => {
      const before = await count(db, `select 1 from ${fq} where user_id = $1`, [USER_B]);
      const deleted = await as(db, 'authenticated', USER_A, (tx) =>
        tx.query(`delete from ${fq} where user_id = $1 returning 1`, [USER_B]),
      );
      expect(deleted.rows).toHaveLength(0);
      expect(await count(db, `select 1 from ${fq} where user_id = $1`, [USER_B])).toBe(before);
    });
  });

  it('defaults user_id to auth.uid() on insert', async () => {
    const row = await as(db, 'authenticated', USER_A, (tx) =>
      tx.query<{ user_id: string; sort_order: number }>(
        `insert into finance.accounts (nickname, type) values ('Default owner', 'savings') returning user_id, sort_order`,
      ),
    );
    expect(row.rows[0]).toEqual({ user_id: USER_A, sort_order: 0 });
  });

  it.each([
    ['bills.paid_from_account_id', `insert into finance.bills (name, amount_cents, bill_type, schedule, paid_from_account_id) values ('X', 1, 'fixed', '{}', $1)`, 'account'],
    ['bills.pays_account_id', `insert into finance.bills (name, amount_cents, bill_type, schedule, pays_account_id) values ('X', 1, 'payoff', '{}', $1)`, 'account'],
    ['paychecks.deposit_account_id', `insert into finance.paychecks (name, amount_cents, schedule, deposit_account_id) values ('X', 1, '{}', $1)`, 'account'],
    ['set_asides.to_account_id', `insert into finance.set_asides (name, amount_cents, to_account_id) values ('X', 1, $1)`, 'account'],
    ['set_asides.from_paycheck_id', `insert into finance.set_asides (name, amount_cents, to_account_id, from_paycheck_id) values ('X', 1, $2, $1)`, 'paycheck'],
  ] as const)('rejects a cross-user reference in %s', async (_label, sql, kind) => {
    const target = kind === 'account' ? refsB.accountId : refsB.paycheckId;
    const params = sql.includes('$2') ? [target, refsA.accountId] : [target];
    await expect(as(db, 'authenticated', USER_A, (tx) => tx.query(sql, params))).rejects.toThrow(
      /violates foreign key constraint/,
    );
  });

  it('rejects repointing an own bill at another user account', async () => {
    await expect(
      as(db, 'authenticated', USER_A, (tx) =>
        tx.query(`update finance.bills set pays_account_id = $1`, [refsB.accountId]),
      ),
    ).rejects.toThrow(/violates foreign key constraint/);
  });

  it('nulls only the optional reference when its account is deleted', async () => {
    const result = await as(db, 'service_role', null, async (tx) => {
      const acct = await tx.query<{ id: string }>(
        `insert into finance.accounts (user_id, nickname, type) values ($1, 'Doomed', 'credit_card') returning id`,
        [USER_A],
      );
      const id = acct.rows[0]?.id;
      const bill = await tx.query<{ id: string }>(
        `insert into finance.bills (user_id, name, amount_cents, bill_type, schedule, pays_account_id)
         values ($1, 'Card payment', 5000, 'payoff', '{}', $2) returning id`,
        [USER_A, id],
      );
      await tx.query(`delete from finance.accounts where id = $1`, [id]);
      return tx.query<{ pays_account_id: string | null; user_id: string; name: string }>(
        `select pays_account_id, user_id, name from finance.bills where id = $1`,
        [bill.rows[0]?.id],
      );
    });
    expect(result.rows).toEqual([{ pays_account_id: null, user_id: USER_A, name: 'Card payment' }]);
  });

  it('refuses to delete an account a set-aside still pays into', async () => {
    await expect(
      as(db, 'authenticated', USER_A, (tx) => tx.query(`delete from finance.accounts where id = $1`, [refsA.accountId])),
    ).rejects.toThrow(/violates foreign key constraint/);
  });

  it.each(ALL_TABLES)('anon has no access to finance.%s', async (table) => {
    await expect(as(db, 'anon', null, (tx) => tx.query(`select 1 from finance.${table}`))).rejects.toThrow(
      /permission denied for schema finance/,
    );
  });

  it('testers: user A reads only own row', async () => {
    const rows = await as(db, 'authenticated', USER_A, (tx) =>
      tx.query<{ user_id: string; note: string }>(`select user_id, note from finance.testers`),
    );
    expect(rows.rows).toEqual([{ user_id: USER_A, note: 'seed' }]);
  });

  it.each([
    ['testers insert', `insert into finance.testers (user_id) values ('${USER_A}')`],
    ['testers update', `update finance.testers set note = 'self-promoted'`],
    ['testers delete', `delete from finance.testers`],
    ['reminder_log select', `select 1 from finance.reminder_log`],
    ['reminder_log insert', `insert into finance.reminder_log (user_id, dedupe_key) values ('${USER_A}', 'k')`],
    ['reminder_log delete', `delete from finance.reminder_log`],
  ])('authenticated is denied %s', async (_label, sql) => {
    await expect(as(db, 'authenticated', USER_A, (tx) => tx.query(sql))).rejects.toThrow(/permission denied for table/);
  });

  it('service_role reads every user and writes testers and reminder_log', async () => {
    const result = await as(db, 'service_role', null, async (tx) => {
      await tx.query(`insert into finance.reminder_log (user_id, dedupe_key) values ($1, 'svc')`, [USER_B]);
      await tx.query(`update finance.testers set note = 'svc' where user_id = $1`, [USER_B]);
      const users = await tx.query<{ user_id: string }>(`select distinct user_id from finance.bills order by 1`);
      const tester = await tx.query<{ note: string }>(`select note from finance.testers where user_id = $1`, [USER_B]);
      return { users: users.rows.map((r) => r.user_id), note: tester.rows[0]?.note };
    });
    expect(result).toEqual({ users: [USER_A, USER_B], note: 'svc' });
  });

  it.each([
    ['12345', false],
    ['12a4', false],
    ['', false],
    ['1234', true],
    ['7', true],
  ])('last4 %j accepted = %s', async (last4, ok) => {
    const run = as(db, 'authenticated', USER_A, (tx) =>
      tx.query<{ last4: string }>(
        `insert into finance.accounts (nickname, type, last4) values ('L4', 'checking', $1) returning last4`,
        [last4],
      ),
    );
    if (ok) await expect(run).resolves.toMatchObject({ rows: [{ last4 }] });
    else await expect(run).rejects.toThrow(/accounts_last4_check/);
  });

  it('touch_updated_at refreshes updated_at on update', async () => {
    await db.query(`update finance.spend_logs set updated_at = '2000-01-01T00:00:00Z' where user_id = $1`, [USER_A]);
    await as(db, 'authenticated', USER_A, (tx) => tx.query(`update finance.spend_logs set note = 'touched'`));
    const rows = await db.query<{ stale: boolean; note: string }>(
      `select updated_at < '2001-01-01' as stale, note from finance.spend_logs where user_id = $1`,
      [USER_A],
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    expect(rows.rows.every((r) => !r.stale && r.note === 'touched')).toBe(true);
  });

  it('grants exactly the documented privilege matrix, including no TRUNCATE for clients', async () => {
    await expectDocumentedPrivileges(db);
  });

  it('schema usage goes to authenticated and service_role only, CREATE to none', async () => {
    await expectDocumentedSchemaAndFunctionPrivileges(db);
  });

  it('owner policies are permissive and key on exactly (select auth.uid()) = user_id', async () => {
    const res = await db.query<{ policy: string; cmd: string; permissive: boolean; qual: string | null; checks: string | null }>(
      `select p.polname as policy, p.polcmd::text as cmd, p.polpermissive as permissive,
              pg_get_expr(p.polqual, p.polrelid) as qual,
              pg_get_expr(p.polwithcheck, p.polrelid) as checks
         from pg_policy p join pg_class c on c.oid = p.polrelid
        where c.relnamespace = 'finance'::regnamespace
        order by 1`,
    );
    const own = '(( SELECT auth.uid() AS uid) = user_id)';
    expect(res.rows).toHaveLength(OWNER_TABLES.length * 4 + 1);
    for (const row of res.rows) {
      expect(row, row.policy).toEqual({
        policy: row.policy,
        cmd: row.cmd,
        permissive: true,
        qual: row.cmd === 'a' ? null : own,
        checks: row.cmd === 'a' || row.cmd === 'w' ? own : null,
      });
    }
    expect(res.rows.filter((r) => r.cmd === '*')).toEqual([]);
  });

  it('push endpoints are unique across users and must be https', async () => {
    const ownedByA = await db.query<{ endpoint: string }>(
      `select endpoint from finance.push_subscriptions where user_id = $1 limit 1`,
      [USER_A],
    );
    const endpoint = ownedByA.rows[0]?.endpoint ?? '';
    expect(endpoint).toMatch(/^https:\/\/push\.example\.test\//);
    await expect(
      as(db, 'authenticated', USER_B, (tx) =>
        tx.query(`insert into finance.push_subscriptions (endpoint, p256dh, auth_secret) values ($1, 'k', 'a')`, [endpoint]),
      ),
    ).rejects.toThrow(/push_subscriptions_endpoint_key/);
    await expect(
      as(db, 'authenticated', USER_B, (tx) =>
        tx.query(
          `insert into finance.push_subscriptions (endpoint, p256dh, auth_secret) values ('http://push.example.test/plain', 'k', 'a')`,
        ),
      ),
    ).rejects.toThrow(/push_subscriptions_endpoint_check/);
    const owner = await db.query<{ user_id: string }>(`select user_id from finance.push_subscriptions where endpoint = $1`, [
      endpoint,
    ]);
    expect(owner.rows).toEqual([{ user_id: USER_A }]);
  });

  it('grants nothing to PUBLIC on the schema, tables or functions', async () => {
    const n = await count(
      db,
      `select 1 from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
        where n.nspname = 'finance' and a.grantee = 0
       union all
       select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        where c.relnamespace = 'finance'::regnamespace and a.grantee = 0
       union all
       select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.pronamespace = 'finance'::regnamespace and a.grantee = 0`,
    );
    expect(n).toBe(0);
  });

  it('has RLS on every table and policies only for authenticated', async () => {
    expect(
      await count(
        db,
        `select 1 from pg_class where relnamespace = 'finance'::regnamespace and relkind = 'r' and not relrowsecurity`,
      ),
    ).toBe(0);
    const policies = await db.query<{ tbl: string; n: number }>(
      `select c.relname as tbl, count(p.oid)::int as n
         from pg_class c left join pg_policy p on p.polrelid = c.oid
        where c.relnamespace = 'finance'::regnamespace and c.relkind = 'r'
        group by 1 order by 1`,
    );
    const byTable = Object.fromEntries(policies.rows.map((r) => [r.tbl, r.n]));
    expect(byTable).toEqual({
      ...Object.fromEntries(OWNER_TABLES.map((t) => [t.table, 4])),
      reminder_log: 0,
      testers: 1,
    });
    expect(
      await count(
        db,
        `select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
          where c.relnamespace = 'finance'::regnamespace
            and p.polroles <> array['authenticated'::regrole::oid]`,
      ),
    ).toBe(0);
  });

  it('has no SECURITY DEFINER function and pins search_path on every function', async () => {
    const res = await db.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
      `select proname, prosecdef, proconfig from pg_proc where pronamespace = 'finance'::regnamespace`,
    );
    expect(res.rows).toEqual([{ proname: 'touch_updated_at', prosecdef: false, proconfig: ['search_path=""'] }]);
  });

  it('indexes every foreign key by its leading columns', async () => {
    const res = await db.query<{ con: string }>(
      `select k.conname as con
         from pg_constraint k
        where k.contype = 'f' and k.connamespace = 'finance'::regnamespace
          and not exists (
            select 1 from pg_index i
             where i.indrelid = k.conrelid
               and (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(k.conkey, 1)] @> k.conkey
               and (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(k.conkey, 1)] <@ k.conkey)`,
    );
    expect(res.rows).toEqual([]);
  });
});

describe('finance rollback', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await freshDb();
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  it('refuses when schema finance does not exist', async () => {
    await expect(db.exec(ROLLBACK)).rejects.toThrow(/FINANCE_SCHEMA_MISSING/);
    await db.exec('rollback');
  });

  it('applies the migration for the rollback cases', async () => {
    await db.exec(MIGRATION);
    await seedUser(db, USER_A);
    expect(await count(db, `select 1 from finance.accounts`)).toBeGreaterThan(0);
  });

  it.each([
    ['a view', `create view other.peek as select id from finance.accounts`, `select 1 from pg_views where schemaname = 'other' and viewname = 'peek'`, `drop view other.peek`],
    [
      'a foreign key',
      `create table other.link (account_id uuid, user_id uuid, foreign key (account_id, user_id) references finance.accounts (id, user_id))`,
      `select 1 from pg_constraint where conrelid = 'other.link'::regclass and contype = 'f'`,
      `drop table other.link`,
    ],
    [
      'a trigger',
      `create trigger keep_touch before update on other.keep for each row execute function finance.touch_updated_at()`,
      `select 1 from pg_trigger where tgname = 'keep_touch'`,
      `drop trigger keep_touch on other.keep`,
    ],
  ])('refuses while %s outside finance depends on it', async (_label, create, probe, cleanup) => {
    await db.exec(create);
    await expect(db.exec(ROLLBACK)).rejects.toThrow(/FINANCE_ROLLBACK_OUTSIDE_DEPENDENTS/);
    await db.exec('rollback');
    expect(await count(db, probe)).toBe(1);
    expect(await count(db, `select 1 from pg_namespace where nspname = 'finance'`)).toBe(1);
    await db.exec(cleanup);
  });

  it('drops only schema finance and leaves auth and other schemas untouched', async () => {
    await db.exec(ROLLBACK);
    expect(await count(db, `select 1 from pg_namespace where nspname = 'finance'`)).toBe(0);
    const users = await db.query<{ id: string }>(`select id from auth.users order by id`);
    expect(users.rows.map((r) => r.id)).toEqual([USER_A, USER_B]);
    const keep = await db.query<{ id: number; label: string }>(`select id, label from other.keep`);
    expect(keep.rows).toEqual([{ id: 1, label: 'untouched' }]);
    expect(await count(db, `select 1 from pg_proc where oid = 'auth.uid()'::regprocedure`)).toBe(1);
    for (const role of ['anon', 'authenticated', 'service_role']) {
      expect(await count(db, `select 1 from pg_roles where rolname = $1`, [role])).toBe(1);
    }
  });

  it('allows the migration to apply again after rollback', async () => {
    await db.exec(MIGRATION);
    expect(await count(db, `select 1 from finance.accounts`)).toBe(0);
  });
});

describe('finance migration under broad provider default privileges', () => {
  it('still grants exactly the documented matrix', async () => {
    const db = await freshDb();
    try {
      await db.exec(`
        alter default privileges grant all on schemas to public, anon, authenticated, service_role;
        alter default privileges grant all on tables to public, anon, authenticated, service_role;
        alter default privileges grant all on functions to public, anon, authenticated, service_role;
      `);
      await db.exec(MIGRATION);
      await expectDocumentedPrivileges(db);
      await expectDocumentedSchemaAndFunctionPrivileges(db);
    } finally {
      await db.close();
    }
  }, 60_000);
});

describe('finance cascade on user delete', () => {
  it('removes every finance row of the deleted user and keeps the other user', async () => {
    const db = await freshDb();
    try {
      await db.exec(MIGRATION);
      await seedUser(db, USER_A);
      await seedUser(db, USER_B);
      await db.query(`delete from auth.users where id = $1`, [USER_A]);
      for (const table of ALL_TABLES) {
        expect(await count(db, `select 1 from finance.${table} where user_id = $1`, [USER_A]), table).toBe(0);
        expect(await count(db, `select 1 from finance.${table} where user_id = $1`, [USER_B]), table).toBeGreaterThan(0);
      }
    } finally {
      await db.close();
    }
  }, 60_000);
});
