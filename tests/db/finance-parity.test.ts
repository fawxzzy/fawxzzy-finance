// @vitest-environment node
// Live-vs-migrations parity (scripts/db-parity.mjs). The catalog the migrations build in pglite, read with the SAME
// read-only probes as live (supabase/probes/*.sql), is pinned to the committed sanitized live snapshot
// (tests/db/fixtures/finance-live-catalog.json): a migration edited without a snapshot update fails here. Then every
// dimension of the comparison is shown to fail on a deliberately broken input. No database is touched.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROBES, buildSnapshot, condense, diffCatalogs, exposedFrom, main, normalise, parseConfigOutput, parseProbeOutput, readProbeSql, type Snapshot } from '../../scripts/db-parity.mjs';
import { copyOf, liveSnapshot, migratedSnapshot, migratedVersion } from './helpers/catalogs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'finance-parity-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let migrated: Snapshot;
beforeAll(async () => {
  migrated = await migratedSnapshot();
}, 60_000);

describe('migrations vs the committed live snapshot', () => {
  it('has zero differences (the one named normalisation: PG18 not-null constraint rows)', () => {
    expect(diffCatalogs(migrated, liveSnapshot())).toEqual([]);
  });

  it('builds the catalog on the pinned pglite (PostgreSQL 18), live is 17.6', async () => {
    expect(await migratedVersion()).toMatch(/^18\./);
  });

  it('matches the expected live totals: 10 tables, 97 columns, 71 constraints, 27 indexes, 33 policies, 7 triggers, 1 function', () => {
    for (const catalog of [migrated, liveSnapshot()]) {
      const normal = normalise(catalog);
      const kinds = normal.constraints.reduce<Record<string, number>>((n, k) => ({ ...n, [k.contype]: (n[k.contype] ?? 0) + 1 }), {});
      expect({
        tables: new Set(catalog.columns.map((c) => c.tbl)).size,
        columns: catalog.columns.length,
        constraints: kinds,
        indexes: catalog.indexes.length,
        rls: catalog.rls.filter((r) => r.rls_on && !r.rls_forced).length,
        policies: catalog.policies.length,
        triggers: catalog.triggers.length,
        functions: catalog.functions.map((f) => [f.proname, f.secdef]),
        schemaAcl: catalog.schemaAcl.map((s) => s.acl),
      }).toEqual({
        tables: 10,
        columns: 97,
        constraints: { c: 41, f: 16, p: 10, u: 4 },
        indexes: 27,
        rls: 10,
        policies: 33,
        triggers: 7,
        functions: [['touch_updated_at', false]],
        schemaAcl: ['{postgres=UC/postgres,authenticated=U/postgres,service_role=U/postgres}'],
      });
    }
  });

  it('privileges per grantee: authenticated 8x4 + 1, service_role everything, owner postgres, anon nothing', () => {
    const live = liveSnapshot();
    const grants = (grantee: string): number => live.tablePrivileges.filter((p) => p.grantee === grantee).length;
    expect(grants('authenticated')).toBe(33);
    expect(grants('anon')).toBe(0);
    expect(grants('PUBLIC')).toBe(0);
    expect(grants('service_role')).toBe(80);
    expect(grants('postgres')).toBe(80);
  });

  it('normalises only the PG18 not-null rows: they equal the NOT NULL columns, live has none, nothing else is dropped', () => {
    const nulls = migrated.constraints.filter((k) => k.contype === 'n');
    expect(nulls).toHaveLength(migrated.columns.filter((c) => c.notnull).length);
    expect(liveSnapshot().constraints.filter((k) => k.contype === 'n')).toEqual([]);
    expect(normalise(migrated).constraints).toHaveLength(migrated.constraints.length - nulls.length);
    expect(normalise(migrated).columns).toEqual(migrated.columns);
    expect(normalise(migrated).policies).toEqual(migrated.policies);
  });

  it('db-parity compare exits 0 on the repo state', async () => {
    const out: string[] = [];
    const err: string[] = [];
    expect(await main(['compare'], { out: (t) => out.push(t), err: (t) => err.push(t) })).toBe(0);
    expect(out.join('\n')).toMatch(/0 differences/);
    expect(err).toEqual([]);
  }, 60_000);
});

// Each entry breaks the LIVE side one way; the unmutated migrated side must then report it.
const MUTATIONS: [string, (c: Snapshot) => void, RegExp][] = [
  ['a column missing in live', (c) => void (c.columns = c.columns.filter((x) => !(x.tbl === 'bills' && x.col === 'icon'))), /column: bills\.icon: in migrations, not in live/],
  ['an extra column in live', (c) => void c.columns.push({ tbl: 'bills', ord: 40, col: 'extra', typ: 'text', notnull: false, dflt: null, ident: '', gen: '' }), /column: bills\.extra: in live, not in migrations/],
  ['a column type changed', (c) => void (c.columns.find((x) => x.tbl === 'accounts' && x.col === 'balance_cents')!.typ = 'integer'), /column: accounts\.balance_cents: typ: live="integer" migrations="bigint"/],
  ['a column made nullable', (c) => void (c.columns.find((x) => x.tbl === 'bills' && x.col === 'name')!.notnull = false), /column: bills\.name: notnull: live=false migrations=true/],
  ['a column default changed', (c) => void (c.columns.find((x) => x.tbl === 'accounts' && x.col === 'user_id')!.dflt = null), /column: accounts\.user_id: dflt: live=null migrations="auth\.uid\(\)"/],
  ['a column turned into an identity', (c) => void (c.columns.find((x) => x.tbl === 'bills' && x.col === 'id')!.ident = 'a'), /column: bills\.id: ident:/],
  ['a column turned into a generated one', (c) => void (c.columns.find((x) => x.tbl === 'bills' && x.col === 'name')!.gen = 's'), /column: bills\.name: gen:/],
  ['a check constraint loosened', (c) => void (c.constraints.find((x) => x.conname === 'accounts_last4_check')!.def = 'CHECK ((last4 ~ \'^[0-9]+$\'::text))'), /constraint: accounts\.accounts_last4_check: def:/],
  ['a constraint missing in live', (c) => void (c.constraints = c.constraints.filter((x) => x.conname !== 'bills_user_id_fkey')), /constraint: bills\.bills_user_id_fkey: in migrations, not in live/],
  ['an index missing in live', (c) => void (c.indexes = c.indexes.filter((x) => x.indexname !== 'set_asides_from_account_idx')), /index: set_asides\.set_asides_from_account_idx: in migrations, not in live/],
  ['an index definition changed', (c) => void (c.indexes.find((x) => x.indexname === 'occurrence_records_identity_key')!.indexdef = 'CREATE INDEX occurrence_records_identity_key ON finance.occurrence_records USING btree (user_id)'), /index: occurrence_records\.occurrence_records_identity_key: indexdef:/],
  ['RLS off on a table', (c) => void (c.rls.find((x) => x.tbl === 'spend_logs')!.rls_on = false), /rls: spend_logs: rls_on: live=false migrations=true/],
  ['RLS forced on a table', (c) => void (c.rls.find((x) => x.tbl === 'spend_logs')!.rls_forced = true), /rls: spend_logs: rls_forced: live=true migrations=false/],
  ['a table owned by another role', (c) => void (c.rls.find((x) => x.tbl === 'spend_logs')!.owner = 'supabase_admin'), /rls: spend_logs: owner:/],
  ['a policy changed to true', (c) => void (c.policies.find((x) => x.policyname === 'bills_select_own')!.qual = 'true'), /policy: bills\.bills_select_own: qual: live="true"/],
  ['a policy check removed', (c) => void (c.policies.find((x) => x.policyname === 'bills_insert_own')!.with_check = null), /policy: bills\.bills_insert_own: with_check:/],
  ['a policy opened to anon', (c) => void (c.policies.find((x) => x.policyname === 'bills_select_own')!.roles = '{anon,authenticated}'), /policy: bills\.bills_select_own: roles:/],
  ['a policy missing in live', (c) => void (c.policies = c.policies.filter((x) => x.policyname !== 'testers_select_own')), /policy: testers\.testers_select_own: in migrations, not in live/],
  ['an extra policy in live', (c) => void c.policies.push({ tbl: 'reminder_log', policyname: 'reminder_log_all', permissive: 'PERMISSIVE', roles: '{authenticated}', cmd: 'ALL', qual: 'true', with_check: 'true' }), /policy: reminder_log\.reminder_log_all: in live, not in migrations/],
  ['an extra grant to anon', (c) => void c.tablePrivileges.push({ tbl: 'accounts', grantee: 'anon', priv: 'SELECT' }), /privilege: accounts:anon:SELECT: in live, not in migrations/],
  ['a privilege missing in live', (c) => void (c.tablePrivileges = c.tablePrivileges.filter((x) => !(x.tbl === 'accounts' && x.grantee === 'authenticated' && x.priv === 'DELETE'))), /privilege: accounts:authenticated:DELETE: in migrations, not in live/],
  ['a trigger missing in live', (c) => void (c.triggers = c.triggers.filter((x) => x.tgname !== 'bills_touch_updated_at')), /trigger: bills\.bills_touch_updated_at: in migrations, not in live/],
  ['a trigger changed', (c) => void (c.triggers.find((x) => x.tgname === 'bills_touch_updated_at')!.def = 'CREATE TRIGGER bills_touch_updated_at AFTER UPDATE ON finance.bills FOR EACH ROW EXECUTE FUNCTION finance.touch_updated_at()'), /trigger: bills\.bills_touch_updated_at: def:/],
  ['a function made SECURITY DEFINER', (c) => void (c.functions[0]!.secdef = true), /function: touch_updated_at\(\): secdef: live=true migrations=false/],
  ['a function executable by PUBLIC', (c) => void (c.functions[0]!.acl = '{=X/postgres,postgres=X/postgres}'), /function: touch_updated_at\(\): acl:/],
  ['the schema opened to anon', (c) => void (c.schemaAcl[0]!.acl = '{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,service_role=U/postgres}'), /schema-acl: finance: acl:/],
  ['a foreign key into auth.users changed', (c) => void (c.fkIntoAuthUsers.find((x) => x.tbl === 'accounts')!.def = 'FOREIGN KEY (user_id) REFERENCES auth.users(id)'), /fk-into-auth\.users: accounts\.accounts_user_id_fkey: def:/],
  ['a table count changed', (c) => void (c.schemaCounts = { tables: 11, rlsTables: 10 }), /schema-counts: live=/],
  ['finance not exposed to the Data API', (c) => void (c.financeExposed = false), /exposed-schema: finance is not in the Data API db_schema list/],
  ['the exposed-schema fact missing', (c) => void (c.financeExposed = null), /exposed-schema:/],
];

describe('the parity gate can fail (mutations)', () => {
  it('passes unmutated', () => expect(diffCatalogs(migrated, liveSnapshot())).toEqual([]));

  it.each(MUTATIONS)('reports %s', (_name, mutate, expected) => {
    const live = copyOf(liveSnapshot());
    mutate(live);
    const differences = diffCatalogs(migrated, live);
    expect(differences.length).toBeGreaterThan(0);
    expect(differences.join('\n')).toMatch(expected);
  });

  it('reports a whole extra table in live, and a table the migrations have that live lacks', () => {
    const live = copyOf(liveSnapshot());
    live.columns.push({ tbl: 'ghost', ord: 1, col: 'id', typ: 'uuid', notnull: true, dflt: null, ident: '', gen: '' });
    live.rls.push({ tbl: 'ghost', relkind: 'r', rls_on: true, rls_forced: false, owner: 'postgres' });
    expect(diffCatalogs(migrated, live)).toEqual(['column: ghost.id: in live, not in migrations', 'rls: ghost: in live, not in migrations']);
    const behind = copyOf(liveSnapshot());
    behind.columns = behind.columns.filter((c) => c.tbl !== 'testers');
    behind.rls = behind.rls.filter((r) => r.tbl !== 'testers');
    expect(diffCatalogs(migrated, behind).every((d) => d.includes('testers'))).toBe(true);
  });

  it('does not hide a changed check constraint behind the not-null normalisation', () => {
    const live = copyOf(liveSnapshot());
    live.constraints.push({ tbl: 'bills', conname: 'bills_x_check', contype: 'c', def: 'CHECK ((amount_cents > 0))' });
    expect(diffCatalogs(migrated, live)).toEqual(['constraint: bills.bills_x_check: in live, not in migrations']);
  });

  it('db-parity compare exits 1 and lists the difference when the snapshot is wrong', async () => {
    const live = copyOf(liveSnapshot());
    live.policies.find((p) => p.policyname === 'bills_select_own')!.qual = 'true';
    const file = join(tmp, 'broken.json');
    writeFileSync(file, JSON.stringify(live));
    const out: string[] = [];
    const err: string[] = [];
    expect(await main(['compare', '--snapshot', file], { out: (t) => out.push(t), err: (t) => err.push(t) })).toBe(1);
    expect(err.join('\n')).toMatch(/1 difference\(s\)[\s\S]*policy: bills\.bills_select_own: qual:/);
  }, 60_000);

  it('db-parity exits 2 on an unknown command or a missing directory', async () => {
    const io = { out: () => undefined, err: () => undefined };
    expect(await main(['nope'], io)).toBe(2);
    expect(await main(['condense'], io)).toBe(2);
  });
});

const WRITES = /\b(insert\s+into|update\s+\w|delete\s+from|drop\s|alter\s|create\s|truncate\s|grant\s|revoke\s|call\s|copy\s|vacuum|notify\s|lock\s+table|set\s+(local|role|session))/i;

describe('probes (supabase/probes)', () => {
  const dir = join(ROOT, 'supabase', 'probes');

  it('are the twelve numbered files, each ONE read-only select (no write, no DDL, no call)', () => {
    expect(readdirSync(dir).sort()).toEqual(
      ['01-columns', '02-constraints', '03-indexes', '04-rls-owner', '05-policies', '06-table-privs', '07-triggers', '08-functions', '09-schema-acl', '10-fk-into-auth-users', '11-app-schemas', '12-row-counts'].map((n) => `${n}.sql`),
    );
    expect(PROBES.map(([n]) => n)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']);
    for (const [number] of PROBES) {
      const sql = readProbeSql(number);
      expect(sql.trim().toLowerCase().startsWith('select'), number).toBe(true);
      expect(sql.replace(/;\s*$/, ''), `${number}: one statement`).not.toContain(';');
      expect(sql, number).not.toMatch(WRITES);
    }
  });

  it('only name schema finance (plus auth.users and the schema list probes), never a secret or a user row', () => {
    for (const [number] of PROBES) {
      const sql = readProbeSql(number);
      expect(sql, number).not.toMatch(/from\s+auth\.(users|identities|sessions)/i);
      expect(sql, number).not.toMatch(/email|password|token|secret|jwt/i);
    }
  });
});

// Raw outputs as the home session's read-only wrapper writes them: UTF-8 BOM, a { boundary, rows, warning } wrapper
// on some, a bare array on others, the PostgREST config with a status line after the JSON. Other schemas' rows
// are added so the condenser has something to drop.
function writeRaw(dir: string, live: Snapshot): void {
  mkdirSync(dir, { recursive: true });
  const names: Record<string, string> = {
    '01': '01-columns', '02': '02-constraints', '03': '03-indexes', '04': '04-rls-owner', '05': '05-policies', '06': '06-table-privs',
    '07': '07-triggers', '08': '08-functions', '09': '09-schema-acl', '10': '10-fk-into-auth-users', '11': '11-app-schemas', '12': '12-row-counts',
  };
  const other = (schema: string, n: number) => Array.from({ length: n }, (_, i) => ({ schema_name: schema, tbl: `other_app_table_${i}`, conname: `other_${schema}_${i}_fkey`, def: 'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE' }));
  const fk = [...live.fkIntoAuthUsers, ...Object.entries(live.fkIntoAuthUsersBySchema).filter(([s]) => s !== 'finance').flatMap(([s, n]) => other(s, n))];
  const rowsFor: Record<string, unknown[]> = {
    '01': live.columns, '02': live.constraints, '03': live.indexes, '04': live.rls, '05': live.policies, '06': live.tablePrivileges,
    '07': live.triggers, '08': live.functions,
    '09': [...live.schemaAcl, { nspname: 'fitness', owner: 'postgres', acl: '{postgres=UC/postgres,anon=U/postgres}' }, { nspname: 'public', owner: 'pg_database_owner', acl: null }],
    '10': fk,
    '11': [{ schema_name: 'finance', tables: 10, rls_tables: 10 }, { schema_name: 'mazer', tables: 20, rls_tables: 20 }, { schema_name: 'public', tables: 0, rls_tables: 0 }],
    '12': [{ schema_name: 'finance', tbl: 'accounts', approx_rows: 7 }],
  };
  for (const [number, name] of Object.entries(names)) {
    const rows = rowsFor[number];
    const body = Number(number) % 2 === 0 ? { boundary: 'b', rows, warning: 'untrusted' } : rows;
    writeFileSync(join(dir, `${name}.json`), `﻿${JSON.stringify(body, null, 2)}`);
    writeFileSync(join(dir, `${name}.sql`), 'select 1');
  }
  writeFileSync(join(dir, 'postgrest-config.json'), `{\n "db_schema": "mazer,fitness,account_api,finance",\n "jwt_secret": "[redacted]"\n}\nstatus=200 method=GET path=/v1/projects/example/postgrest\n`);
  writeFileSync(join(dir, '13-auth-shape.json'), '[{"users":1}]');
}

describe('condense (raw probe outputs in, sanitized snapshot out)', () => {
  it('rebuilds the committed snapshot from raw outputs and drops other schemas, row counts and auth facts', () => {
    const live = liveSnapshot();
    const dir = join(tmp, 'raw');
    writeRaw(dir, live);
    const snapshot = condense(dir, { capturedAt: live.capturedAt, source: live.source });
    expect(snapshot).toEqual(live);
    const text = JSON.stringify(snapshot);
    for (const forbidden of ['other_app_table', 'other_mazer', 'approx_rows', 'pg_database_owner', 'jwt_secret', 'users":1']) expect(text.includes(forbidden), forbidden).toBe(false);
  });

  it('is deterministic: the same raw outputs give byte-identical JSON, whatever order the rows come in', () => {
    const live = liveSnapshot();
    const a = join(tmp, 'raw-a');
    const b = join(tmp, 'raw-b');
    writeRaw(a, live);
    writeRaw(b, { ...live, columns: [...live.columns].reverse(), policies: [...live.policies].reverse() });
    expect(JSON.stringify(condense(b, { capturedAt: 'x', source: 'y' }))).toBe(JSON.stringify(condense(a, { capturedAt: 'x', source: 'y' })));
  });

  it('refuses when a probe output or the exposed-schema read is missing', () => {
    const live = liveSnapshot();
    const dir = join(tmp, 'raw-missing');
    writeRaw(dir, live);
    rmSync(join(dir, '05-policies.json'));
    expect(() => condense(dir)).toThrow(/05-\*\.json/);
    const dir2 = join(tmp, 'raw-noconfig');
    writeRaw(dir2, live);
    rmSync(join(dir2, 'postgrest-config.json'));
    expect(() => condense(dir2)).toThrow(/postgrest-config/);
  });

  it('reads the exposed-schema fact from db_schema, false when finance is absent', () => {
    expect(exposedFrom({ db_schema: 'mazer,fitness,finance' })).toBe(true);
    expect(exposedFrom({ db_schema: 'mazer, fitness' })).toBe(false);
    expect(exposedFrom({ db_schema: 'financeish' })).toBe(false);
    expect(exposedFrom(undefined)).toBe(false);
    expect(parseConfigOutput('﻿{"db_schema":"finance"}\nstatus=200\n')).toEqual({ db_schema: 'finance' });
  });

  it('parses a probe output with a BOM, as a bare array or wrapped, and refuses anything else', () => {
    expect(parseProbeOutput('﻿[{"a":1}]')).toEqual([{ a: 1 }]);
    expect(parseProbeOutput('{"boundary":"b","rows":[{"a":1}]}')).toEqual([{ a: 1 }]);
    expect(() => parseProbeOutput('{"nope":1}')).toThrow(/no rows array/);
  });

  it('condense on the CLI writes the snapshot file', async () => {
    const dir = join(tmp, 'raw-cli');
    writeRaw(dir, liveSnapshot());
    const out = join(tmp, 'cli-out.json');
    expect(await main(['condense', dir, '--out', out, '--captured-at', 'T', '--source', 'S'], { out: () => undefined, err: () => undefined })).toBe(0);
    const written = JSON.parse(readFileSync(out, 'utf8')) as Snapshot;
    expect(written.capturedAt).toBe('T');
    expect(written.source).toBe('S');
    expect(written.columns).toHaveLength(97);
  });

  it('buildSnapshot refuses a probe that is missing', () => {
    expect(() => buildSnapshot({}, { capturedAt: 'x', source: 'y', financeExposed: true })).toThrow(/missing probe rows: columns/);
  });
});

describe('documentation', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'DATABASE.md'), 'utf8');
  it('has the Shared accounts and Re-checking live parity sections', () => {
    expect(doc).toMatch(/^## Shared accounts$/m);
    expect(doc).toMatch(/^## Re-checking live parity$/m);
    expect(doc).toContain('db-parity.mjs condense');
    expect(doc).toContain('supabase/probes/');
  });
});
