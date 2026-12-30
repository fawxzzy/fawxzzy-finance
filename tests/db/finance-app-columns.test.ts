// @vitest-environment node
// Every table and column the app uses exists in the database, and every column the database requires is supplied.
// "Uses" is derived by running the app's own code (tests/db/helpers/app-access.ts): the real repository against the
// recording fake PostgREST, and the real row mappers behind recording proxies. The catalogs judged are the one the
// migrations build in pglite AND the committed live snapshot, so a column the app needs but live lacks fails here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeSampleData } from '../../src/domain';
import { itemToRow } from '../../src/data/supabase-rows';
import { COLLECTION_NAMES, type CollectionItem } from '../../src/data/mutations';
import { TABLES, tableOf } from '../../src/data/supabase-rows';
import type { Snapshot } from '../../scripts/db-parity.mjs';
import { appTables, checkAppAgainstCatalog, deriveAppAccess, requiredColumns, type AppAccess } from './helpers/app-access';
import { ALL_TABLES } from './helpers/catalog-checks';
import { copyOf, liveSnapshot, migratedSnapshot } from './helpers/catalogs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Columns the app does not need to send because the database sets them. Each is verified against the catalog below.
const SERVER_MANAGED: Record<string, { tables: string[]; why: string; check: (c: Snapshot, table: string) => boolean }> = {
  id: {
    tables: ['occurrence_records'],
    why: 'default gen_random_uuid(); records are keyed by (user_id, kind, template_id, scheduled_date), not by id',
    check: (c, t) => c.columns.some((x) => x.tbl === t && x.col === 'id' && x.dflt === 'gen_random_uuid()'),
  },
  created_at: {
    tables: ['accounts', 'bills', 'occurrence_records', 'paychecks', 'set_asides', 'spend_logs'],
    why: 'default now(); the repository also sends it on bulk writes to keep the device order, and orders loads by it',
    check: (c, t) => c.columns.some((x) => x.tbl === t && x.col === 'created_at' && x.dflt === 'now()' && x.notnull),
  },
  updated_at: {
    tables: ['accounts', 'bills', 'occurrence_records', 'paychecks', 'set_asides', 'settings', 'spend_logs'],
    why: 'default now() and kept current by the finance.touch_updated_at() BEFORE UPDATE trigger; the app never reads or writes it',
    check: (c, t) =>
      c.columns.some((x) => x.tbl === t && x.col === 'updated_at' && x.dflt === 'now()') &&
      c.triggers.some((x) => x.tbl === t && x.def.includes('BEFORE UPDATE') && x.def.includes('finance.touch_updated_at()')),
  },
  user_id: {
    tables: ['accounts', 'bills', 'occurrence_records', 'paychecks', 'set_asides', 'settings', 'spend_logs'],
    why: 'default auth.uid(); the app sends it anyway so the row-level-security check sees the same id',
    check: (c, t) => c.columns.some((x) => x.tbl === t && x.col === 'user_id' && x.dflt === 'auth.uid()' && x.notnull),
  },
};

// Nullable columns that exist in the schema and the app does not use today (listed so a new column cannot slip in
// unreviewed, and so the table/column list is closed in both directions).
const UNUSED_NULLABLE: Record<string, string[]> = {
  accounts: ['archived_at'],
  bills: ['balance_as_of', 'balance_cents'],
};

// Tables with no app code at all today (search result below proves it); they must still exist.
const SERVER_ONLY_OR_FUTURE = ['push_subscriptions', 'reminder_log', 'testers'];

let access: AppAccess;

/** Columns of the app's tables that are neither touched by the app, server-managed, nor listed as unused. */
function unaccountedColumns(c: Snapshot): string[] {
  const out: string[] = [];
  for (const table of appTables()) {
    const accounted = new Set([
      ...(access.written.get(table) ?? []),
      ...(access.read.get(table) ?? []),
      ...(access.referenced.get(table) ?? []),
      ...Object.entries(SERVER_MANAGED).filter(([, m]) => m.tables.includes(table)).map(([column]) => column),
      ...(UNUSED_NULLABLE[table] ?? []),
    ]);
    for (const col of c.columns) if (col.tbl === table && !accounted.has(col.col)) out.push(`${table}.${col.col}`);
  }
  return out;
}
beforeAll(async () => {
  access = await deriveAppAccess();
}, 60_000);

describe('what the app touches (derived by running its code)', () => {
  it('writes every table of its collections plus settings, and no other table', () => {
    expect([...access.tables].sort()).toEqual(appTables());
    expect(appTables()).toEqual(['accounts', 'bills', 'occurrence_records', 'paychecks', 'set_asides', 'settings', 'spend_logs']);
  });

  it('agrees with the row mappers: written columns are exactly the mapper keys plus created_at', () => {
    const data = makeSampleData('2027-01-18', 'busy');
    for (const { collection, table } of TABLES) {
      const item = (data[collection] as CollectionItem<typeof collection>[]).find((x) => collection !== 'setAsides' || (x as { toAccountId?: string }).toAccountId);
      expect(item, collection).toBeDefined();
      const keys = Object.keys(itemToRow(collection, item as never, 'u', (id) => id, '2027-01-18T00:00:00.000Z'));
      expect([...(access.written.get(table) ?? [])].sort()).toEqual([...keys, 'created_at'].sort());
    }
    expect([...(access.written.get('settings') ?? [])].sort()).toEqual(['data', 'user_id']);
  });

  it('reads through select=* and orders and filters only by columns it names', () => {
    const referenced = Object.fromEntries([...access.referenced].map(([t, s]) => [t, [...s].sort()]));
    expect(referenced).toEqual({
      accounts: ['created_at', 'id', 'sort_order', 'user_id'],
      bills: ['created_at', 'id', 'user_id'],
      occurrence_records: ['id', 'kind', 'scheduled_date', 'template_id', 'user_id'],
      paychecks: ['created_at', 'id', 'user_id'],
      set_asides: ['created_at', 'id', 'user_id'],
      settings: ['user_id'],
      spend_logs: ['created_at', 'id', 'logged_on', 'user_id'],
    });
    expect(Object.fromEntries([...access.conflictTargets].map(([t, s]) => [t, [...s]]))).toEqual({
      accounts: ['id'],
      bills: ['id'],
      occurrence_records: ['user_id,kind,template_id,scheduled_date'],
      paychecks: ['id'],
      set_asides: ['id'],
      settings: ['user_id'],
      spend_logs: ['id'],
    });
  });
});

describe.each([
  ['migrations (pglite)', migratedSnapshot],
  ['live snapshot', async () => liveSnapshot()],
] as const)('app against the %s catalog', (_label, load) => {
  let catalog: Snapshot;
  beforeAll(async () => {
    catalog = await load();
  }, 60_000);

  it('finds every table and column the app writes, reads, orders or filters by, and every required column supplied', () => {
    expect(checkAppAgainstCatalog(access, catalog)).toEqual([]);
  });

  it('leaves no column unaccounted for: touched, server-managed (verified) or listed as unused', () => {
    expect(unaccountedColumns(catalog)).toEqual([]);
    for (const table of appTables()) {
      const managed = Object.entries(SERVER_MANAGED).filter(([, m]) => m.tables.includes(table));
      for (const [column, m] of managed) expect(m.check(catalog, table), `${table}.${column}: ${m.why}`).toBe(true);
      for (const column of UNUSED_NULLABLE[table] ?? []) {
        expect(catalog.columns.find((c) => c.tbl === table && c.col === column)?.notnull, `${table}.${column} must be nullable`).toBe(false);
      }
      // What the app never sends must not be required.
      const sent = access.written.get(table) ?? new Set<string>();
      expect(requiredColumns(catalog, table).filter((c) => !sent.has(c))).toEqual([]);
    }
  });

  it('has the tables the app does not use yet', () => {
    const tables = new Set(catalog.columns.map((c) => c.tbl));
    for (const table of SERVER_ONLY_OR_FUTURE) expect(tables.has(table), table).toBe(true);
    expect([...tables].sort()).toEqual(ALL_TABLES);
  });
});

function sourceFiles(dir: string, skip: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (skip(path)) continue;
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path, skip));
    else if (/\.(ts|tsx|mjs|js|html|json|webmanifest)$/.test(name)) out.push(path);
  }
  return out;
}

describe('code that names a database object (same-class sweep)', () => {
  const skip = (path: string): boolean => /node_modules|\.test\.|[\\/]icons[\\/]|db-parity|package-lock/.test(path);
  const files = [
    ...sourceFiles(join(ROOT, 'src'), skip),
    ...sourceFiles(join(ROOT, 'public'), skip),
    ...sourceFiles(join(ROOT, 'scripts'), skip),
    join(ROOT, 'index.html'),
    join(ROOT, 'vite.config.ts'),
  ];
  const text = (file: string): string => readFileSync(file, 'utf8');

  it('scans a real set of files, including the service worker', () => {
    const names = files.map((f) => relative(ROOT, f).replace(/\\/g, '/'));
    expect(names).toContain('src/sw.ts');
    expect(names).toContain('src/account/remote.ts');
    expect(names).toContain('src/data/supabase-repository.ts');
    expect(files.length).toBeGreaterThan(50);
  });

  it('no code names push_subscriptions, reminder_log or testers as a table (they are server-side or future)', () => {
    const hits = files.flatMap((f) => (/['"`](push_subscriptions|reminder_log|testers)['"`]|\bfinance\.(push_subscriptions|reminder_log|testers)\b/.test(text(f)) ? [relative(ROOT, f)] : []));
    expect(hits).toEqual([]);
  });

  it('every .from(<table>) literal is one of the app tables, and every client targets schema finance', () => {
    const literals = new Set<string>();
    const schemas = new Set<string>();
    for (const f of files) {
      for (const m of text(f).matchAll(/\.from\(\s*['"`]([a-z_]+)['"`]\s*\)/g)) literals.add(m[1] ?? '');
      for (const m of text(f).matchAll(/\bschema:\s*['"`]([a-z_]+)['"`]/g)) schemas.add(m[1] ?? '');
    }
    for (const table of literals) expect(appTables(), table).toContain(table);
    expect([...schemas]).toEqual(['finance']);
    expect(TABLES.map((t) => t.table).sort()).toEqual(appTables().filter((t) => t !== 'settings'));
    expect(COLLECTION_NAMES.map((n) => tableOf(n)).sort()).toEqual(TABLES.map((t) => t.table).sort());
  });
});

describe('the gate can fail (mutations)', () => {
  let good: Snapshot;
  beforeAll(async () => {
    good = await migratedSnapshot();
  }, 60_000);

  it('passes unmutated', () => expect(checkAppAgainstCatalog(access, good)).toEqual([]));

  it('reports a column the app sends that the table lacks (catalog column removed)', () => {
    const c = copyOf(good);
    c.columns = c.columns.filter((x) => !(x.tbl === 'bills' && x.col === 'apr_bps'));
    const problems = checkAppAgainstCatalog(access, c);
    expect(problems).toContain('bills.apr_bps: the app writes it but the table has no such column');
    expect(problems).toContain('bills.apr_bps: the app reads it but the table has no such column');
  });

  it('reports an app mapper column the table lacks (a new key in the app writes)', () => {
    const a: AppAccess = { ...access, written: new Map([...access.written].map(([t, s]) => [t, new Set(s)])) };
    a.written.get('set_asides')?.add('from_goal_id');
    expect(checkAppAgainstCatalog(a, good)).toEqual(['set_asides.from_goal_id: the app writes it but the table has no such column']);
  });

  it('reports a column the app reads, orders or filters by that the table lacks', () => {
    const a: AppAccess = { ...access, read: new Map(access.read), referenced: new Map(access.referenced) };
    a.read.set('spend_logs', new Set([...(access.read.get('spend_logs') ?? []), 'tag']));
    a.referenced.set('accounts', new Set([...(access.referenced.get('accounts') ?? []), 'position']));
    expect(checkAppAgainstCatalog(a, good)).toEqual([
      'spend_logs.tag: the app reads it but the table has no such column',
      'accounts.position: the app orders/filters/targets it but the table has no such column',
    ]);
  });

  it('reports a required column the app never supplies', () => {
    const c = copyOf(good);
    c.columns.push({ tbl: 'set_asides', ord: 99, col: 'goal', typ: 'text', notnull: true, dflt: null, ident: '', gen: '' });
    expect(checkAppAgainstCatalog(access, c)).toEqual(['set_asides.goal: required (not null, no default) but the app never supplies it']);
  });

  it('reports a table the app uses that the catalog lacks', () => {
    const c = copyOf(good);
    c.columns = c.columns.filter((x) => x.tbl !== 'spend_logs');
    expect(checkAppAgainstCatalog(access, c).filter((p) => p.startsWith('table spend_logs'))).toEqual(['table spend_logs: the app uses it but the catalog has no such table']);
  });

  it('reports an on_conflict target no unique index backs', () => {
    const c = copyOf(good);
    c.indexes = c.indexes.filter((x) => x.indexname !== 'occurrence_records_identity_key');
    c.constraints = c.constraints.filter((x) => x.conname !== 'occurrence_records_identity_key');
    expect(checkAppAgainstCatalog(access, c)).toEqual([
      'occurrence_records: on_conflict=user_id,kind,template_id,scheduled_date has no primary key or unique index on exactly those columns',
    ]);
  });

  it('reports a column nobody accounts for (a new column in a used table)', () => {
    const c = copyOf(good);
    c.columns.push({ tbl: 'bills', ord: 50, col: 'tag', typ: 'text', notnull: false, dflt: null, ident: '', gen: '' });
    expect(unaccountedColumns(c)).toEqual(['bills.tag']);
  });
});
