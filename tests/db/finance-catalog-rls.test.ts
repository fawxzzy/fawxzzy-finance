// @vitest-environment node
// Row-level security per user and one shared account, proven by WALKING THE CATALOG, not from a hand-written list
// of policies: every table of schema finance is found from pg_catalog (via the read-only probes), and the checks in
// helpers/catalog-checks.ts judge the catalog the migrations build in pglite AND the committed live snapshot.
// Then every check is shown to fail on a deliberately broken copy (mutations). The behavioural side (what a user
// can and cannot do through those policies) lives in finance-schema.test.ts and finance-account.test.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Snapshot } from '../../scripts/db-parity.mjs';
import { ALL_TABLES, OWNER_TABLES, OWN_FK, OWN_ROW, checkRls, checkSharedAccounts } from './helpers/catalog-checks';
import { copyOf, liveSnapshot, migratedSnapshot } from './helpers/catalogs';

describe.each([
  ['migrations (pglite)', migratedSnapshot],
  ['live snapshot', async () => liveSnapshot()],
] as const)('catalog of the %s', (_label, load) => {
  let catalog: Snapshot;
  beforeAll(async () => {
    catalog = await load();
  }, 60_000);

  it('has the ten tables and RLS on every one, not forced, owned by postgres', () => {
    expect([...new Set(catalog.columns.map((c) => c.tbl))].sort()).toEqual(ALL_TABLES);
    expect(catalog.rls).toHaveLength(10);
    for (const row of catalog.rls) expect(row, row.tbl).toMatchObject({ relkind: 'r', rls_on: true, rls_forced: false, owner: 'postgres' });
    expect(catalog.schemaCounts).toEqual({ tables: 10, rlsTables: 10 });
  });

  it('passes the RLS walk: every granted command has a policy, every policy is exactly the own-row rule for authenticated', () => {
    expect(checkRls(catalog)).toEqual([]);
  });

  it('has 33 policies: 8 owner tables x 4 commands, testers select only, reminder_log none', () => {
    expect(catalog.policies).toHaveLength(33);
    const byTable = new Map<string, string[]>();
    for (const p of catalog.policies) byTable.set(p.tbl, [...(byTable.get(p.tbl) ?? []), p.cmd]);
    for (const table of OWNER_TABLES) expect(byTable.get(table)?.sort(), table).toEqual(['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
    expect(byTable.get('testers')).toEqual(['SELECT']);
    expect(byTable.has('reminder_log')).toBe(false);
    for (const p of catalog.policies) for (const expr of [p.qual, p.with_check]) if (expr !== null) expect(expr).toBe(OWN_ROW);
  });

  it('gives anon nothing: no table privilege, no schema usage, no function execute', () => {
    expect(catalog.tablePrivileges.filter((p) => p.grantee === 'anon' || p.grantee === 'PUBLIC')).toEqual([]);
    expect(catalog.schemaAcl[0]?.acl).not.toMatch(/anon=/);
    expect(catalog.schemaAcl[0]?.acl).not.toMatch(/[{,]=/);
  });

  it('denies authenticated every command on reminder_log and limits testers to select', () => {
    const grants = (table: string): string[] => catalog.tablePrivileges.filter((p) => p.tbl === table && p.grantee === 'authenticated').map((p) => p.priv);
    expect(grants('reminder_log')).toEqual([]);
    expect(grants('testers')).toEqual(['SELECT']);
    expect(catalog.policies.filter((p) => p.tbl === 'testers').map((p) => [p.cmd, p.qual])).toEqual([['SELECT', OWN_ROW]]);
  });

  it('passes the shared-account walk: one foreign key per table into auth.users(id) on delete cascade, user_id default auth.uid()', () => {
    expect(checkSharedAccounts(catalog)).toEqual([]);
    expect(catalog.fkIntoAuthUsers).toHaveLength(10);
    for (const fk of catalog.fkIntoAuthUsers) expect(fk.def, fk.tbl).toBe(OWN_FK);
  });
});

describe('the live snapshot shows the one shared account table', () => {
  const live = liveSnapshot();
  it('counts foreign keys into auth.users per schema: finance, and the other apps use the same table', () => {
    expect(live.fkIntoAuthUsersBySchema.finance).toBe(10);
    expect(live.fkIntoAuthUsersBySchema.mazer).toBeGreaterThan(0);
    expect(live.fkIntoAuthUsersBySchema.fitness).toBeGreaterThan(0);
    expect(live.fkIntoAuthUsersBySchema.account_private).toBeGreaterThan(0);
  });
  it('is sanitized: schema finance only, no row counts, no auth user-base facts', () => {
    expect(Object.keys(live).sort()).toEqual(
      ['capturedAt', 'columns', 'constraints', 'financeExposed', 'fkIntoAuthUsers', 'fkIntoAuthUsersBySchema', 'functions', 'indexes', 'policies', 'rls', 'schema', 'schemaAcl', 'schemaCounts', 'source', 'tablePrivileges', 'triggers'].sort(),
    );
    expect(live.financeExposed).toBe(true);
    expect(live.fkIntoAuthUsers.every((fk) => fk.schema_name === 'finance')).toBe(true);
    expect(live.schemaAcl.map((s) => s.nspname)).toEqual(['finance']);
  });
});

describe('the gates can fail (mutations)', () => {
  let good: Snapshot;
  beforeAll(async () => {
    good = await migratedSnapshot();
  }, 60_000);

  it('pass unmutated', () => {
    expect(checkRls(good)).toEqual([]);
    expect(checkSharedAccounts(good)).toEqual([]);
  });

  it('flag a table without RLS', () => {
    const c = copyOf(good);
    for (const r of c.rls) if (r.tbl === 'bills') r.rls_on = false;
    expect(checkRls(c)).toEqual(['bills: row level security is not on']);
  });

  it('flag a policy changed to true (USING and WITH CHECK)', () => {
    const c = copyOf(good);
    for (const p of c.policies) if (p.policyname === 'accounts_update_own') (p.qual = 'true'), (p.with_check = 'true');
    expect(checkRls(c)).toEqual([
      'accounts.accounts_update_own: USING is "true", expected (( SELECT auth.uid() AS uid) = user_id)',
      'accounts.accounts_update_own: WITH CHECK is "true", expected (( SELECT auth.uid() AS uid) = user_id)',
    ]);
  });

  it('flag a policy on someone else’s user id column or a bare auth.uid() (per-row call) expression', () => {
    const c = copyOf(good);
    for (const p of c.policies) if (p.policyname === 'spend_logs_select_own') p.qual = '(auth.uid() = user_id)';
    expect(checkRls(c)).toEqual(['spend_logs.spend_logs_select_own: USING is "(auth.uid() = user_id)", expected (( SELECT auth.uid() AS uid) = user_id)']);
  });

  it('flag a policy for the wrong role, or a restrictive one', () => {
    const c = copyOf(good);
    for (const p of c.policies) if (p.policyname === 'bills_select_own') p.roles = '{public}';
    for (const p of c.policies) if (p.policyname === 'bills_delete_own') p.permissive = 'RESTRICTIVE';
    expect(checkRls(c)).toEqual([
      'bills.bills_delete_own: not permissive (RESTRICTIVE)',
      'bills.bills_select_own: roles {public}, expected {authenticated}',
    ]);
  });

  it('flag a granted command with no policy', () => {
    const c = copyOf(good);
    c.policies = c.policies.filter((p) => p.policyname !== 'set_asides_delete_own');
    expect(checkRls(c)).toEqual([
      'set_asides: DELETE is granted but has no policy',
      'set_asides: policies for [INSERT,SELECT,UPDATE], expected [DELETE,INSERT,SELECT,UPDATE]',
    ]);
  });

  it('flag an extra grant to anon, to PUBLIC, and TRUNCATE to authenticated', () => {
    const c = copyOf(good);
    c.tablePrivileges.push({ tbl: 'spend_logs', grantee: 'anon', priv: 'SELECT' });
    c.tablePrivileges.push({ tbl: 'testers', grantee: 'PUBLIC', priv: 'SELECT' });
    c.tablePrivileges.push({ tbl: 'accounts', grantee: 'authenticated', priv: 'TRUNCATE' });
    expect(checkRls(c)).toEqual([
      'accounts: authenticated holds TRUNCATE (bypasses or sidesteps RLS)',
      'accounts: authenticated grants [DELETE,INSERT,SELECT,TRUNCATE,UPDATE], expected [DELETE,INSERT,SELECT,UPDATE]',
      'spend_logs: anon holds SELECT',
      'testers: PUBLIC holds SELECT',
    ]);
  });

  it('flag reminder_log opened to authenticated, and testers allowed to write', () => {
    const c = copyOf(good);
    c.tablePrivileges.push({ tbl: 'reminder_log', grantee: 'authenticated', priv: 'SELECT' });
    c.tablePrivileges.push({ tbl: 'testers', grantee: 'authenticated', priv: 'INSERT' });
    const problems = checkRls(c);
    expect(problems).toContain('reminder_log: SELECT is granted but has no policy');
    expect(problems).toContain('reminder_log: authenticated grants [SELECT], expected []');
    expect(problems).toContain('testers: INSERT is granted but has no policy');
    expect(problems).toContain('testers: authenticated grants [INSERT,SELECT], expected [SELECT]');
  });

  it('flag anon or PUBLIC on the schema, and a SECURITY DEFINER function', () => {
    const c = copyOf(good);
    c.schemaAcl = [{ nspname: 'finance', owner: 'postgres', acl: '{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,=U/postgres}' }];
    c.functions = c.functions.map((f) => ({ ...f, secdef: true, acl: '{postgres=X/postgres,=X/postgres}' }));
    expect(checkRls(c)).toEqual([
      'schema finance: anon holds a schema privilege',
      'schema finance: PUBLIC holds a schema privilege',
      'function touch_updated_at: SECURITY DEFINER',
      'function touch_updated_at: EXECUTE held by PUBLIC',
    ]);
  });

  it('flag a table nobody planned, and a nullable user_id', () => {
    const c = copyOf(good);
    c.columns.push({ tbl: 'extra', ord: 1, col: 'id', typ: 'uuid', notnull: true, dflt: null, ident: '', gen: '' });
    for (const col of c.columns) if (col.tbl === 'accounts' && col.col === 'user_id') col.notnull = false;
    const problems = checkRls(c);
    expect(problems).toContain(`tables: expected ${ALL_TABLES.join(',')} but the catalog has ${[...ALL_TABLES, 'extra'].sort().join(',')}`);
    expect(problems).toContain('extra: no relation row');
    expect(problems).toContain('accounts: user_id must be uuid not null (is uuid nullable)');
  });

  it('flag a missing or changed foreign key into auth.users', () => {
    const c = copyOf(good);
    c.fkIntoAuthUsers = c.fkIntoAuthUsers.filter((f) => f.tbl !== 'bills');
    c.constraints = c.constraints.filter((k) => k.conname !== 'bills_user_id_fkey');
    for (const f of c.fkIntoAuthUsers) if (f.tbl === 'paychecks') f.def = 'FOREIGN KEY (user_id) REFERENCES auth.users(id)';
    expect(checkSharedAccounts(c)).toEqual([
      'bills: 0 foreign keys into auth.users, expected 1',
      'bills: constraint list holds 0 foreign keys to auth.users(id), expected 1',
      'paychecks.paychecks_user_id_fkey: FOREIGN KEY (user_id) REFERENCES auth.users(id)',
    ]);
  });

  it('flag a foreign-key count that disagrees with the table count', () => {
    const c = copyOf(good);
    c.fkIntoAuthUsersBySchema.finance = 9;
    expect(checkSharedAccounts(c)).toEqual(['schema count: 9 foreign keys into auth.users, 10 tables']);
  });

  it('flag an owner table whose user_id does not default to auth.uid()', () => {
    const c = copyOf(good);
    for (const col of c.columns) if (col.tbl === 'settings' && col.col === 'user_id') col.dflt = null;
    for (const col of c.columns) if (col.tbl === 'testers' && col.col === 'user_id') col.dflt = 'auth.uid()';
    expect(checkSharedAccounts(c)).toEqual([
      'settings: user_id default is null, expected auth.uid()',
      'testers: user_id default is "auth.uid()", expected none (written by the server)',
    ]);
  });

  it('flag a foreign key that points at another table than auth.users', () => {
    const c = copyOf(good);
    for (const k of c.constraints) if (k.conname === 'accounts_user_id_fkey') k.def = 'FOREIGN KEY (user_id) REFERENCES finance.settings(user_id) ON DELETE CASCADE';
    for (const f of c.fkIntoAuthUsers) if (f.tbl === 'accounts') f.def = 'FOREIGN KEY (user_id) REFERENCES finance.settings(user_id) ON DELETE CASCADE';
    expect(checkSharedAccounts(c).filter((p) => p.startsWith('accounts'))).toEqual([
      'accounts.accounts_user_id_fkey: FOREIGN KEY (user_id) REFERENCES finance.settings(user_id) ON DELETE CASCADE',
      'accounts: constraint list holds 0 foreign keys to auth.users(id), expected 1',
    ]);
  });
});
