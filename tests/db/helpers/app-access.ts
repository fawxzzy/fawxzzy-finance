// What the app itself reads and writes in schema `finance`, derived by RUNNING the app's own code, never from a list
// kept next to the tests: the real repository (src/data/supabase-repository.ts) against the recording fake PostgREST
// (src/data/fake-postgrest.ts) captures every request, and the row mappers (src/data/supabase-rows.ts) are fed
// recording proxies to see which columns they read. Synthetic data only.
import { makeSampleData, SAMPLE_PRESETS, type FinanceData } from '../../../src/domain';
import { COLLECTION_NAMES, emptyFinanceData, type CollectionItem, type CollectionName } from '../../../src/data/mutations';
import { fakePostgrest, type Call, type Row } from '../../../src/data/fake-postgrest';
import { createSupabaseRepository } from '../../../src/data/supabase-repository';
import { dataFromRows, tableOf, type LoadedRows } from '../../../src/data/supabase-rows';
import type { Snapshot } from '../../../scripts/db-parity.mjs';

export const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** table -> columns, by how the app touches them. */
export interface AppAccess {
  /** Columns a write (upsert body) carries. */
  written: Map<string, Set<string>>;
  /** Columns the row mappers read from a loaded row (the load asks for `select=*`). */
  read: Map<string, Set<string>>;
  /** Columns used as order, filter (eq / in), select list or on_conflict target. */
  referenced: Map<string, Set<string>>;
  /** on_conflict targets of each upsert, per table. */
  conflictTargets: Map<string, Set<string>>;
  /** Tables named in any request. */
  tables: Set<string>;
}

const add = (map: Map<string, Set<string>>, table: string, column: string): void => {
  const set = map.get(table) ?? new Set<string>();
  set.add(column);
  map.set(table, set);
};

// `columns` is how postgrest-js lists the keys of a bulk upsert body (quoted, comma separated); it is a write, not a filter.
const RESERVED_PARAMS = new Set(['select', 'order', 'offset', 'limit', 'on_conflict', 'columns']);

function recordCall(call: Call, access: AppAccess): void {
  access.tables.add(call.table);
  if (call.method === 'POST') {
    for (const row of (Array.isArray(call.body) ? call.body : [call.body]) as Row[]) for (const column of Object.keys(row)) add(access.written, call.table, column);
    for (const quoted of (call.params.get('columns') ?? '').split(',')) if (quoted) add(access.written, call.table, quoted.replace(/^"|"$/g, ''));
    const conflict = call.params.get('on_conflict');
    if (conflict) {
      add(access.conflictTargets, call.table, conflict);
      for (const column of conflict.split(',')) add(access.referenced, call.table, column);
    }
  }
  for (const [key, value] of call.params) {
    if (key === 'order') for (const part of value.split(',')) add(access.referenced, call.table, part.split('.')[0] ?? part);
    else if (key === 'select') {
      if (value !== '*') for (const column of value.split(',')) add(access.referenced, call.table, column);
    } else if (!RESERVED_PARAMS.has(key)) add(access.referenced, call.table, key);
  }
}

/** Wraps a row so every property the mapper reads is recorded. */
function recording(row: Row, table: string, access: AppAccess): Row {
  return new Proxy(row, {
    get(target, key, receiver) {
      if (typeof key === 'string' && key !== 'then' && key !== 'toJSON') add(access.read, table, key);
      return Reflect.get(target, key, receiver);
    },
  });
}

/** A preset the database can hold in full (a set-aside without a target account is not storable). */
const storable = (preset: (typeof SAMPLE_PRESETS)[number]): FinanceData => {
  const data = makeSampleData('2027-01-18', preset);
  return { ...data, setAsides: data.setAsides.filter((s) => s.toAccountId) };
};

export async function deriveAppAccess(): Promise<AppAccess> {
  const access: AppAccess = { written: new Map(), read: new Map(), referenced: new Map(), conflictTargets: new Map(), tables: new Set() };
  const data = storable('busy');
  const server = fakePostgrest();
  const repo = createSupabaseRepository({ db: server.db, userId: USER, now: () => new Date('2027-01-18T12:00:00.000Z') });

  for (const preset of SAMPLE_PRESETS) await repo.replaceAll(storable(preset));
  await repo.replaceAll(data);
  await repo.load();
  await repo.hasSettings();
  await repo.saveSettings(data.settings);
  await repo.importData(data, { settings: true });
  for (const name of COLLECTION_NAMES) {
    const item = (data[name] as CollectionItem<typeof name>[])[0];
    if (item) {
      await repo.upsert(name, item);
      await repo.remove(name as CollectionName, item.id);
    }
  }
  // Shrink to empty so the stale-row delete paths run for every table.
  await repo.replaceAll(emptyFinanceData());

  for (const call of server.calls) recordCall(call, access);

  // Reads: write a full set again, then feed the stored rows through the mappers behind recording proxies.
  const second = fakePostgrest();
  const repo2 = createSupabaseRepository({ db: second.db, userId: USER, now: () => new Date('2027-01-18T12:00:00.000Z') });
  await repo2.replaceAll(data);
  const rowsOf = (table: string): Row[] => (second.tables.get(table) ?? []).map((row) => recording(row, table, access));
  const loaded = {
    accounts: rowsOf('accounts'),
    paychecks: rowsOf('paychecks'),
    bills: rowsOf('bills'),
    set_asides: rowsOf('set_asides'),
    occurrence_records: rowsOf('occurrence_records'),
    spend_logs: rowsOf('spend_logs'),
    settings: rowsOf('settings'),
  } as unknown as LoadedRows;
  dataFromRows(loaded);
  return access;
}

/** Tables the collections map to (from the app's TABLES, via tableOf), plus settings. */
export const appTables = (): string[] => [...COLLECTION_NAMES.map((name) => tableOf(name)), 'settings'].sort();

/** Columns an insert must supply: not null, no default, not identity or generated. */
export function requiredColumns(c: Snapshot, table: string): string[] {
  return c.columns.filter((col) => col.tbl === table && col.notnull && col.dflt === null && col.ident === '' && col.gen === '').map((col) => col.col);
}

/**
 * Both directions between what the app touches and what the catalog holds:
 *  - every (table, column) the app writes, reads, orders or filters by exists;
 *  - every required column of a table the app writes is supplied by its writes;
 *  - every on_conflict target is backed by a primary key or unique index of exactly those columns.
 */
export function checkAppAgainstCatalog(access: AppAccess, c: Snapshot): string[] {
  const problems: string[] = [];
  const columnsOf = (table: string): Set<string> => new Set(c.columns.filter((col) => col.tbl === table).map((col) => col.col));

  for (const table of access.tables) if (columnsOf(table).size === 0) problems.push(`table ${table}: the app uses it but the catalog has no such table`);

  for (const [kind, map] of [
    ['writes', access.written],
    ['reads', access.read],
    ['orders/filters/targets', access.referenced],
  ] as const) {
    for (const [table, columns] of map) {
      const have = columnsOf(table);
      for (const column of columns) if (!have.has(column)) problems.push(`${table}.${column}: the app ${kind} it but the table has no such column`);
    }
  }

  for (const [table] of access.written) {
    const sent = access.written.get(table) ?? new Set<string>();
    for (const column of requiredColumns(c, table)) if (!sent.has(column)) problems.push(`${table}.${column}: required (not null, no default) but the app never supplies it`);
  }

  for (const [table, targets] of access.conflictTargets) {
    for (const target of targets) {
      const wanted = target.split(',').join(', ');
      const backed =
        c.constraints.some((k) => k.tbl === table && (k.contype === 'p' || k.contype === 'u') && k.def.endsWith(`(${wanted})`)) ||
        c.indexes.some((i) => i.tbl === table && i.indexdef.includes('CREATE UNIQUE INDEX') && !i.indexdef.includes(' WHERE ') && i.indexdef.endsWith(`(${wanted})`));
      if (!backed) problems.push(`${table}: on_conflict=${target} has no primary key or unique index on exactly those columns`);
    }
  }
  return problems;
}
