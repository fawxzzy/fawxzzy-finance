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
  idsIn,
  itemToRow,
  settingsToRow,
  tableOf,
  type LoadedRows,
} from './supabase-rows';
import { COLLECTION_NAMES, type CollectionItem, type CollectionName } from './mutations';

/** Supabase caps a response at 1000 rows by default, so reads page in steps of this size. */
export const PAGE_SIZE = 1000;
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

export function createSupabaseRepository(options: SupabaseRepositoryOptions): SupabaseRepository {
  const { db, userId } = options;
  const clock = options.now ?? (() => new Date());
  const now = (): string => clock().toISOString();

  async function readAll<T>(table: string, order: string[]): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = db.from(table).select('*').eq('user_id', userId);
      for (const column of order) query = query.order(column, { ascending: true });
      const result = await query.range(from, from + PAGE_SIZE - 1);
      check(result, `read ${table}`);
      const page = (result.data ?? []) as T[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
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
    return { accounts, paychecks, bills, set_asides, occurrence_records, spend_logs, settings };
  }

  async function writeRows(table: string, rows: object[]): Promise<void> {
    const onConflict = table === 'occurrence_records' ? RECORD_IDENTITY : 'id';
    for (const part of chunks(rows, WRITE_CHUNK)) {
      check(await db.from(table).upsert(part, { onConflict }), `write ${table}`);
    }
  }

  /**
   * Rows for every item, parents first; set-asides the database cannot hold are counted, not written.
   * Bulk rows carry `created_at` one millisecond apart so a later load returns them in the order the
   * device kept them (a single upsert leaves `created_at` to the database, which puts new rows last).
   */
  async function rowsFor(data: FinanceData): Promise<{ byTable: Map<string, object[]>; skipped: number }> {
    const idOf = await idMapFor(
      userId,
      COLLECTION_NAMES.flatMap((name) => (data[name] as readonly CollectionItem<typeof name>[]).flatMap((item) => idsIn(name, item))),
    );
    const byTable = new Map<string, object[]>();
    let skipped = 0;
    let stamp = clock().getTime();
    for (const { collection, table } of TABLES) {
      const rows: object[] = [];
      (data[collection] as readonly CollectionItem<typeof collection>[]).forEach((item) => {
        try {
          const row = itemToRow(collection, item, userId, idOf, now());
          rows.push({ ...row, created_at: new Date(stamp++).toISOString() });
        } catch (error) {
          if (!(error instanceof UnstorableItemError)) throw error;
          skipped += 1;
        }
      });
      byTable.set(table, rows);
    }
    return { byTable, skipped };
  }

  async function saveSettings(settings: Settings): Promise<void> {
    check(await db.from('settings').upsert(settingsToRow(settings, userId), { onConflict: 'user_id' }), 'write settings');
  }

  async function writeAll(data: FinanceData, withSettings: boolean): Promise<ImportResult & { byTable: Map<string, object[]> }> {
    const { byTable, skipped } = await rowsFor(data);
    let written = 0;
    for (const { table } of TABLES) {
      const rows = byTable.get(table) ?? [];
      await writeRows(table, rows);
      written += rows.length;
    }
    if (withSettings) {
      await saveSettings(data.settings);
      written += 1;
    }
    return { written, skipped, byTable };
  }

  return {
    async load() {
      return dataFromRows(await loadRows());
    },

    async upsert<K extends CollectionName>(collection: K, item: CollectionItem<K>) {
      const idOf = await idMapFor(userId, idsIn(collection, item));
      await writeRows(tableOf(collection), [itemToRow(collection, item, userId, idOf, now())]);
    },

    async remove(collection: CollectionName, id: string) {
      if (collection === 'records') {
        const ref = parseOccurrenceId(id);
        if (!ref) throw new Error('not an occurrence id');
        const idOf = await idMapFor(userId, [ref.templateId]);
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
      const idOf = await idMapFor(userId, [id]);
      const table = tableOf(collection);
      check(await db.from(table).delete().eq('user_id', userId).eq('id', idOf(id)), `remove ${table}`);
    },

    saveSettings,

    // Writes the new data first and only then deletes what is no longer in it (children before parents),
    // so a failure part way leaves every row that should survive in place.
    async replaceAll(data: FinanceData) {
      const before = await loadRows();
      const { byTable } = await writeAll(data, true);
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
      const { written, skipped } = await writeAll(data, settings);
      return { written, skipped };
    },

    async hasSettings() {
      const result = await db.from('settings').select('user_id').eq('user_id', userId).limit(1);
      check(result, 'read settings');
      return (result.data ?? []).length > 0;
    },
  };
}
