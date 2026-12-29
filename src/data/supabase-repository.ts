// Supabase repository: the same FinanceRepository door, backed by schema `finance` through PostgREST
// (@supabase/postgrest-js with `schema: 'finance'`, which sends the Accept-Profile / Content-Profile
// headers). Row level security makes every read and write the signed-in account's own; the explicit
// `user_id` filters are a second fence, not the only one. Field maps live in supabase-rows.ts.
import type { PostgrestClient } from '@supabase/postgrest-js';
import type { FinanceData, Settings } from '../domain';
import { parseOccurrenceId } from './records';
import type { FinanceRepository } from './repository';
import {
  TABLES,
  UnstorableItemError,
  dataFromRows,
  idMapFor,
  type IdOf,
  idsIn,
  isUuid,
  itemToRow,
  settingsToRow,
  tableOf,
  type LoadedRows,
  unstorableCountsOf,
} from './supabase-rows';
import { COLLECTION_NAMES, type CollectionItem, type CollectionName } from './mutations';

/** Supabase caps a response at 1000 rows by default, so reads ask for pages of this size and go on until a page adds no new row. */
export const PAGE_SIZE = 1000;
/** A read gives up after this many pages (1,000 rows each by default), so a misbehaving server cannot loop it forever. */
export const MAX_PAGES = 1000;
/** Bulk writes go in chunks so one request stays small. */
export const WRITE_CHUNK = 200;

const RECORD_IDENTITY = 'user_id,kind,template_id,scheduled_date';

// The client is untyped (no generated Database type); rows are typed by supabase-rows.ts.
export type FinanceDb = PostgrestClient<any, any, any>;

export interface ImportResult {
  /** Rows written (inserted or updated). */
  written: number;
  /** Items the database cannot hold (a set-aside without a target account); they stay on the device. */
  skipped: number;
}

/** Per collection, how many items the database cannot hold. */
export type UnstorableCounts = Partial<Record<CollectionName, number>>;

const COLLECTION_LABEL: Record<CollectionName, string> = {
  accounts: 'account',
  paychecks: 'paycheck',
  bills: 'bill',
  setAsides: 'set-aside',
  records: 'payment record',
  spendLog: 'spending entry',
};

/**
 * A replace was refused because part of the data cannot be stored (a set-aside with no account to move
 * money into). Thrown BEFORE any request is made (no read of the account's rows, no write, no delete), so
 * the stored data is unchanged.
 */
export class UnstorableDataError extends Error {
  readonly counts: UnstorableCounts;
  constructor(counts: UnstorableCounts) {
    const parts = COLLECTION_NAMES.filter((name) => (counts[name] ?? 0) > 0).map((name) => {
      const count = counts[name] ?? 0;
      return `${count} ${COLLECTION_LABEL[name]}${count === 1 ? '' : 's'}`;
    });
    super(`Cannot store ${parts.join(' and ')} (a set-aside needs an account to move money into). Nothing was changed.`);
    this.name = 'UnstorableDataError';
    this.counts = counts;
  }
}

export interface SupabaseRepository extends FinanceRepository {
  /** Upserts everything in `data` without deleting anything; settings only when `settings` is true. */
  importData(data: FinanceData, options: { settings: boolean }): Promise<ImportResult>;
  /** True when the account has a stored settings row (the account was used before). */
  hasSettings(): Promise<boolean>;
}

export interface SupabaseRepositoryOptions {
  db: FinanceDb;
  userId: string;
  /** The clock; defaults to the device clock. */
  now?: () => Date;
}

function check(result: { error: { message: string } | null }, what: string): void {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let at = 0; at < list.length; at += size) out.push(list.slice(at, at + size));
  return out;
}

/** Identity of a row for paging: its id, else its user_id (settings), else its whole content. */
function rowKey(row: unknown): string {
  const record = (row ?? {}) as { id?: unknown; user_id?: unknown };
  if (typeof record.id === 'string') return `id:${record.id}`;
  if (typeof record.user_id === 'string') return `user:${record.user_id}`;
  return `json:${JSON.stringify(row)}`;
}

interface PreparedRows {
  byTable: Map<string, object[]>;
  skipped: UnstorableCounts;
}

export function createSupabaseRepository(options: SupabaseRepositoryOptions): SupabaseRepository {
  const { db, userId } = options;
  const clock = options.now ?? (() => new Date());
  const now = (): string => clock().toISOString();

  async function readAll<T>(table: string, order: string[]): Promise<T[]> {
    const rows: T[] = [];
    const seen = new Set<string>();
    // Page until a page adds nothing new, advancing by the rows actually returned: a server that caps a
    // response below PAGE_SIZE (a lower max-rows setting) would otherwise end the read early and lose rows.
    // A page with no new row id also ends the read (a server that ignores Range repeats its first page
    // forever), and MAX_PAGES bounds a server that keeps inventing rows.
    for (let from = 0, pages = 0; ; pages += 1) {
      if (pages >= MAX_PAGES) throw new Error(`read ${table}: more than ${MAX_PAGES} pages; stopped (the server may be ignoring the row range)`);
      let query = db.from(table).select('*').eq('user_id', userId);
      for (const column of order) query = query.order(column, { ascending: true });
      const result = await query.range(from, from + PAGE_SIZE - 1);
      check(result, `read ${table}`);
      const page = (result.data ?? []) as T[];
      let added = 0;
      for (const row of page) {
        const key = rowKey(row);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
        added += 1;
      }
      if (added === 0) return rows;
      from += page.length;
    }
  }

  // Row ids this account owns (what a load returned or this repository wrote). A uuid in device data that is
  // not in this set belongs to another account (or is stale) and is remapped, never reused.
  const own = new Set<string>();
  let ownLoaded = false;

  async function idMap(ids: readonly string[]): Promise<IdOf> {
    if (!ownLoaded && ids.some(isUuid)) await loadRows();
    return idMapFor(userId, ids, (rowId) => own.has(rowId));
  }

  async function loadRows(): Promise<LoadedRows> {
    const [accounts, paychecks, bills, set_asides, occurrence_records, spend_logs, settings] = await Promise.all([
      readAll<LoadedRows['accounts'][number]>('accounts', ['sort_order', 'created_at', 'id']),
      readAll<LoadedRows['paychecks'][number]>('paychecks', ['created_at', 'id']),
      readAll<LoadedRows['bills'][number]>('bills', ['created_at', 'id']),
      readAll<LoadedRows['set_asides'][number]>('set_asides', ['created_at', 'id']),
      readAll<LoadedRows['occurrence_records'][number]>('occurrence_records', ['scheduled_date', 'id']),
      readAll<LoadedRows['spend_logs'][number]>('spend_logs', ['logged_on', 'created_at', 'id']),
      readAll<LoadedRows['settings'][number]>('settings', ['user_id']),
    ]);
    for (const rows of [accounts, paychecks, bills, set_asides, spend_logs]) for (const row of rows as { id: string }[]) own.add(row.id.toLowerCase());
    ownLoaded = true;
    return { accounts, paychecks, bills, set_asides, occurrence_records, spend_logs, settings };
  }

  async function writeRows(table: string, rows: object[]): Promise<void> {
    const onConflict = table === 'occurrence_records' ? RECORD_IDENTITY : 'id';
    for (const part of chunks(rows, WRITE_CHUNK)) {
      check(await db.from(table).upsert(part, { onConflict }), `write ${table}`);
      if (table !== 'occurrence_records') for (const row of part as { id: string }[]) own.add(row.id.toLowerCase());
    }
  }

  /**
   * Rows for every item, parents first; set-asides the database cannot hold are counted, not written.
   * Bulk rows carry `created_at` one millisecond apart so a later load returns them in the order the
   * device kept them (a single upsert leaves `created_at` to the database, which puts new rows last).
   */
  async function rowsFor(data: FinanceData): Promise<PreparedRows> {
    const idOf = await idMap(COLLECTION_NAMES.flatMap((name) => (data[name] as readonly CollectionItem<typeof name>[]).flatMap((item) => idsIn(name, item))));
    const byTable = new Map<string, object[]>();
    const skipped: UnstorableCounts = {};
    let stamp = clock().getTime();
    for (const { collection, table } of TABLES) {
      const rows: object[] = [];
      (data[collection] as readonly CollectionItem<typeof collection>[]).forEach((item) => {
        try {
          const row = itemToRow(collection, item, userId, idOf, now());
          rows.push({ ...row, created_at: new Date(stamp++).toISOString() });
        } catch (error) {
          if (!(error instanceof UnstorableItemError)) throw error;
          skipped[collection] = (skipped[collection] ?? 0) + 1;
        }
      });
      byTable.set(table, rows);
    }
    return { byTable, skipped };
  }

  const skippedTotal = (counts: UnstorableCounts): number => Object.values(counts).reduce((sum, value) => sum + (value ?? 0), 0);

  async function saveSettings(settings: Settings): Promise<void> {
    check(await db.from('settings').upsert(settingsToRow(settings, userId), { onConflict: 'user_id' }), 'write settings');
  }

  async function writeAll(prepared: PreparedRows, settings: Settings | null): Promise<number> {
    const { byTable } = prepared;
    let written = 0;
    for (const { table } of TABLES) {
      const rows = byTable.get(table) ?? [];
      await writeRows(table, rows);
      written += rows.length;
    }
    if (settings !== null) {
      await saveSettings(settings);
      written += 1;
    }
    return written;
  }

  return {
    async load() {
      return dataFromRows(await loadRows());
    },

    async upsert<K extends CollectionName>(collection: K, item: CollectionItem<K>) {
      const idOf = await idMap(idsIn(collection, item));
      await writeRows(tableOf(collection), [itemToRow(collection, item, userId, idOf, now())]);
    },

    async remove(collection: CollectionName, id: string) {
      if (collection === 'records') {
        const ref = parseOccurrenceId(id);
        if (!ref) throw new Error('not an occurrence id');
        const idOf = await idMap([ref.templateId]);
        const result = await db
          .from('occurrence_records')
          .delete()
          .eq('user_id', userId)
          .eq('kind', ref.kind)
          .eq('template_id', idOf(ref.templateId))
          .eq('scheduled_date', ref.scheduledDate);
        check(result, 'remove occurrence_records');
        return;
      }
      const idOf = await idMap([id]);
      const table = tableOf(collection);
      check(await db.from(table).delete().eq('user_id', userId).eq('id', idOf(id)), `remove ${table}`);
    },

    saveSettings,

    // Writes the new data first and only then deletes what is no longer in it (children before parents),
    // so a failure part way leaves every row that should survive in place.
    async replaceAll(data: FinanceData) {
      // Refuse first, before any request at all (no read of the account's own rows, no write, no delete):
      // the storability check needs no ids, so it runs ahead of idMap/loadRows.
      const unstorable = unstorableCountsOf(data);
      if (skippedTotal(unstorable) > 0) throw new UnstorableDataError(unstorable);
      const prepared = await rowsFor(data);
      if (skippedTotal(prepared.skipped) > 0) throw new UnstorableDataError(prepared.skipped);
      const before = await loadRows();
      const { byTable } = prepared;
      await writeAll(prepared, data.settings);
      for (const { table } of [...TABLES].reverse()) {
        const keep = new Set(
          table === 'occurrence_records'
            ? (byTable.get(table) as { kind: string; template_id: string; scheduled_date: string }[]).map((row) => `${row.kind}:${row.template_id}:${row.scheduled_date}`)
            : (byTable.get(table) as { id: string }[]).map((row) => row.id),
        );
        const existing = before[table as keyof Omit<LoadedRows, 'settings'>] as { id?: string; kind?: string; template_id?: string; scheduled_date?: string }[];
        const stale = existing
          .filter((row) => !keep.has(table === 'occurrence_records' ? `${row.kind}:${row.template_id}:${row.scheduled_date}` : (row.id ?? '')))
          .map((row) => row.id)
          .filter((value): value is string => typeof value === 'string');
        for (const part of chunks(stale, WRITE_CHUNK)) {
          check(await db.from(table).delete().eq('user_id', userId).in('id', part), `clear ${table}`);
        }
      }
    },

    async importData(data, { settings }) {
      const prepared = await rowsFor(data);
      const written = await writeAll(prepared, settings ? data.settings : null);
      return { written, skipped: skippedTotal(prepared.skipped) };
    },

    async hasSettings() {
      const result = await db.from('settings').select('user_id').eq('user_id', userId).limit(1);
      check(result, 'read settings');
      return (result.data ?? []).length > 0;
    },
  };
}
