// @vitest-environment node
// The Supabase repository against the real @supabase/postgrest-js client and a small in-memory stand-in
// for PostgREST (fake fetch): request shape (schema headers, filters, on_conflict, paging), round trips
// and the write-before-delete order of replaceAll. No network; all values are fake.
import { PostgrestClient } from '@supabase/postgrest-js';
import { describe, expect, it } from 'vitest';
import { makeSampleData, type FinanceData } from '../domain';
import { SIGNED_OUT_MESSAGE, createFinanceDb } from '../account/remote';
import { emptyFinanceData } from './mutations';
import { remoteId } from './supabase-rows';
import { MAX_PAGES, PAGE_SIZE, UnstorableDataError, createSupabaseRepository, type FinanceDb } from './supabase-repository';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BASE = 'https://fake-project.example.test/rest/v1';

interface Call {
  method: string;
  table: string;
  params: URLSearchParams;
  headers: Headers;
  body: unknown;
}

type Row = Record<string, unknown>;

/** Enough of PostgREST for this adapter: eq/in filters, order is ignored (insertion order), offset/limit, upsert. */
function fakePostgrest(options: { failOn?: (call: Call) => boolean; maxRows?: number } = {}) {
  const tables = new Map<string, Row[]>();
  const calls: Call[] = [];
  const rowsOf = (table: string): Row[] => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table) as Row[];
  };
  const matches = (row: Row, params: URLSearchParams): boolean => {
    for (const [key, value] of params) {
      if (['select', 'order', 'offset', 'limit', 'on_conflict'].includes(key)) continue;
      if (value.startsWith('eq.') && String(row[key]) !== value.slice(3)) return false;
      if (value.startsWith('in.')) {
        const list = value.slice(4, -1).split(',').map((v) => v.replace(/^"|"$/g, ''));
        if (!list.includes(String(row[key]))) return false;
      }
    }
    return true;
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init?.method ?? 'GET',
      table: url.pathname.split('/').pop() ?? '',
      params: url.searchParams,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    if (options.failOn?.(call)) return new Response(JSON.stringify({ message: 'fake failure' }), { status: 500 });
    const rows = rowsOf(call.table);
    if (call.method === 'GET') {
      const found = rows.filter((row) => matches(row, call.params));
      const offset = Number(call.params.get('offset') ?? 0);
      const limit = Math.min(Number(call.params.get('limit') ?? found.length), options.maxRows ?? Infinity);
      return new Response(JSON.stringify(found.slice(offset, offset + limit)), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (call.method === 'POST') {
      const keys = (call.params.get('on_conflict') ?? 'id').split(',');
      for (const incoming of (Array.isArray(call.body) ? call.body : [call.body]) as Row[]) {
        const at = rows.findIndex((row) => keys.every((key) => row[key] === incoming[key]));
        // Row level security: a row another account owns cannot be touched (a primary-key collision fails).
        if (at >= 0 && rows[at]?.user_id !== incoming.user_id) {
          return new Response(JSON.stringify({ message: 'new row violates row-level security policy' }), { status: 403 });
        }
        if (at >= 0) rows[at] = { ...rows[at], ...incoming };
        else rows.push({ id: incoming.id ?? globalThis.crypto.randomUUID(), ...incoming });
      }
      return new Response(null, { status: 201 });
    }
    if (call.method === 'DELETE') {
      tables.set(call.table, rows.filter((row) => !matches(row, call.params)));
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 405 });
  };
  const db: FinanceDb = new PostgrestClient(BASE, { schema: 'finance', fetch: fetchImpl });
  return { db, calls, tables, fetchImpl };
}

const TABLE_NAMES = ['accounts', 'paychecks', 'bills', 'set_asides', 'occurrence_records', 'spend_logs'];

const sample = (): FinanceData => {
  const data = makeSampleData('2027-01-18', 'busy');
  return { ...data, setAsides: data.setAsides.filter((s) => s.toAccountId) };
};

const counts = (data: FinanceData) => ({
  accounts: data.accounts.length,
  paychecks: data.paychecks.length,
  bills: data.bills.length,
  setAsides: data.setAsides.length,
  records: data.records.length,
  spendLog: data.spendLog.length,
});

describe('createSupabaseRepository', () => {
  it('sends schema finance and a user_id filter on every request', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    await repo.replaceAll(sample());
    await repo.load();
    expect(server.calls.length).toBeGreaterThan(0);
    for (const call of server.calls) {
      const profile = call.method === 'GET' ? call.headers.get('Accept-Profile') : call.headers.get('Content-Profile');
      expect(profile).toBe('finance');
      if (call.method === 'GET' || call.method === 'DELETE') expect(call.params.get('user_id')).toBe(`eq.${USER}`);
      if (call.method === 'POST') {
        // A bulk upsert sends an array; the settings upsert sends one object.
        const rows = (Array.isArray(call.body) ? call.body : [call.body]) as Row[];
        for (const row of rows) expect(row.user_id).toBe(USER);
      }
    }
  });

  it('round-trips a data set: what replaceAll stored, load returns', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const data = sample();
    await repo.replaceAll(data);
    const back = await repo.load();
    expect(counts(back)).toEqual(counts(data));
    expect(back.settings).toEqual(data.settings);
    expect(back.accounts.map((a) => a.nickname)).toEqual(data.accounts.map((a) => a.nickname));
    // A second replaceAll of the loaded data changes nothing (ids are already row ids).
    await repo.replaceAll(back);
    expect(await repo.load()).toEqual(back);
  });

  it('upserts records by their identity and settings by user_id', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const data = sample();
    await repo.replaceAll(data);
    const posts = server.calls.filter((c) => c.method === 'POST');
    expect(posts.find((c) => c.table === 'occurrence_records')?.params.get('on_conflict')).toBe('user_id,kind,template_id,scheduled_date');
    expect(posts.find((c) => c.table === 'settings')?.params.get('on_conflict')).toBe('user_id');
    expect(posts.find((c) => c.table === 'bills')?.params.get('on_conflict')).toBe('id');
    expect(posts.find((c) => c.table === 'bills')?.headers.get('Prefer')).toMatch(/resolution=merge-duplicates/);
  });

  it('removes one item by its row id and a record by its identity', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const data = sample();
    await repo.replaceAll(data);
    const bill = data.bills[0]!;
    await repo.remove('bills', bill.id);
    const del = server.calls.filter((c) => c.method === 'DELETE').pop()!;
    expect(del.table).toBe('bills');
    expect(del.params.get('id')).toBe(`eq.${await remoteId(USER, bill.id)}`);
    const record = (await repo.load()).records[0]!;
    await repo.remove('records', record.id);
    const recordDel = server.calls.filter((c) => c.method === 'DELETE').pop()!;
    expect(recordDel.params.get('kind')).toBe(`eq.${record.kind}`);
    expect(recordDel.params.get('template_id')).toBe(`eq.${record.templateId}`);
    expect(recordDel.params.get('scheduled_date')).toBe(`eq.${record.scheduledDate}`);
    expect((await repo.load()).records.length).toBe(data.records.length - 1);
    await expect(repo.remove('records', 'not-an-occurrence')).rejects.toThrow(/occurrence/);
  });

  // About 0.3 s alone, but it hashes 1,000+ ids and the full suite runs files in parallel: 5 s was too tight.
  it('pages reads past the row cap', { timeout: 30_000 }, async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const many = Array.from({ length: PAGE_SIZE + 5 }, (_, i) => ({ id: `spend-${i}`, date: '2027-01-16', amountCents: i }));
    await repo.replaceAll({ ...emptyFinanceData(), spendLog: many });
    const start = server.calls.length; // replaceAll reads what is there first; count only load's reads
    const back = await repo.load();
    expect(back.spendLog.length).toBe(PAGE_SIZE + 5);
    const reads = server.calls.slice(start).filter((c) => c.method === 'GET' && c.table === 'spend_logs');
    // Pages go on until an empty page, advancing by the rows returned.
    expect(reads.map((c) => c.params.get('offset'))).toEqual(['0', String(PAGE_SIZE), String(PAGE_SIZE + 5)]);
  });

  it('loses nothing when the server caps a response below the page size', async () => {
    const server = fakePostgrest({ maxRows: 3 });
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const data = sample();
    await repo.replaceAll(data);
    expect(Math.max(...Object.values(counts(data)))).toBeGreaterThan(3); // the cap really bites
    expect(counts(await repo.load())).toEqual(counts(data));
    const reads = server.calls.filter((c) => c.method === 'GET' && c.table === 'accounts').map((c) => Number(c.params.get('offset')));
    expect(reads.some((offset) => offset > 0 && offset % 3 === 0)).toBe(true);
  });

  it('writes everything before it deletes, and deletes children before parents', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    await repo.replaceAll(sample());
    const start = server.calls.length;
    await repo.replaceAll(emptyFinanceData());
    const after = server.calls.slice(start).filter((c) => c.method !== 'GET');
    const firstDelete = after.findIndex((c) => c.method === 'DELETE');
    expect(after.slice(firstDelete).every((c) => c.method === 'DELETE')).toBe(true);
    const order = after.filter((c) => c.method === 'DELETE').map((c) => c.table);
    expect(order.indexOf('occurrence_records')).toBeLessThan(order.indexOf('bills'));
    expect(order.indexOf('bills')).toBeLessThan(order.indexOf('accounts'));
    expect(counts(await repo.load())).toEqual(counts(emptyFinanceData()));
  });

  it('keeps every old row when a write fails part way', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const data = sample();
    await repo.replaceAll(data);
    const failing = fakePostgrest({ failOn: (call) => call.method === 'POST' && call.table === 'bills' });
    failing.tables.clear();
    for (const [table, rows] of server.tables) failing.tables.set(table, [...rows]);
    const repo2 = createSupabaseRepository({ db: failing.db, userId: USER });
    // The new data still has bills (so the bills write runs and fails) and drops every record and
    // spend entry (so deletes are due once the writes finish): none of them may run.
    const next = { ...data, records: [], spendLog: [] };
    await expect(repo2.replaceAll(next)).rejects.toThrow(/write bills: fake failure/);
    expect(failing.calls.some((c) => c.method === 'POST' && c.table === 'bills')).toBe(true); // the failing write really ran
    expect(failing.calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(counts(await createSupabaseRepository({ db: failing.db, userId: USER }).load())).toEqual(counts(data));
  });

  it('refuses a replace that cannot store everything before it reads, writes or deletes anything', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    const data = sample();
    await repo.replaceAll(data);
    const snapshot = JSON.stringify([...server.tables].sort(([a], [b]) => a.localeCompare(b)));
    const start = server.calls.length;
    const loose = { id: 'sa-loose', name: 'Loose', amountCents: 1, enabled: true };
    const error = await repo.replaceAll({ ...emptyFinanceData(), setAsides: [loose] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnstorableDataError);
    expect((error as UnstorableDataError).counts).toEqual({ setAsides: 1 });
    expect((error as Error).message).toMatch(/Cannot store 1 set-aside .*Nothing was changed/);
    expect(server.calls.length).toBe(start); // no read-for-delete, write or delete
    expect(JSON.stringify([...server.tables].sort(([a], [b]) => a.localeCompare(b)))).toBe(snapshot);
    expect(counts(await repo.load())).toEqual(counts(data));
  });

  it('refuses before any request even when ids are uuids this repository has not loaded as its own', async () => {
    // uuid ids make idMap read the account's own rows first; the refusal must come before that read.
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER }); // fresh: own ids not loaded
    const loose = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Loose', amountCents: 1, enabled: true, fromAccountId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' };
    const error = await repo.replaceAll({ ...emptyFinanceData(), setAsides: [loose] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnstorableDataError);
    expect(server.calls).toEqual([]); // no GET, POST or DELETE of any kind
  });

  it('stops reading when the server ignores the row range, with no duplicate rows', async () => {
    // Every spend_logs page is the same two rows whatever offset is asked for; the old loop never ended.
    const same = ['aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb', 'aaaaaaaa-2222-4222-8222-bbbbbbbbbbbb'].map((id, i) => ({
      id,
      user_id: USER,
      logged_on: '2027-01-16',
      amount_cents: i + 1,
      category: null,
      note: null,
    }));
    let spendRequests = 0;
    const ignoring: typeof fetch = async (input) => {
      const table = new URL(String(input)).pathname.split('/').pop();
      if (table === 'spend_logs') spendRequests += 1;
      return new Response(JSON.stringify(table === 'spend_logs' ? same : []), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const db: FinanceDb = new PostgrestClient(BASE, { schema: 'finance', fetch: ignoring });
    const back = await createSupabaseRepository({ db, userId: USER }).load();
    expect(back.spendLog.map((s) => s.amountCents)).toEqual([1, 2]);
    expect(spendRequests).toBe(2); // the first page, then one page that adds nothing
  });

  it('throws a clear error instead of paging forever when a server keeps returning new rows', { timeout: 30_000 }, async () => {
    let page = 0;
    const endless: typeof fetch = async (input) => {
      const table = new URL(String(input)).pathname.split('/').pop();
      const rows = table === 'spend_logs' ? [{ id: `spend-${page++}`, user_id: USER, logged_on: '2027-01-16', amount_cents: 1, category: null, note: null }] : [];
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const db: FinanceDb = new PostgrestClient(BASE, { schema: 'finance', fetch: endless });
    await expect(createSupabaseRepository({ db, userId: USER }).load()).rejects.toThrow(new RegExp(`read spend_logs: more than ${MAX_PAGES} pages`));
    expect(page).toBe(MAX_PAGES);
  });

  it('importing one device data into two accounts in turn never reuses the other account ids', async () => {
    const server = fakePostgrest();
    const fixed = () => new Date('2027-01-18T12:00:00.000Z');
    const repoA = createSupabaseRepository({ db: server.db, userId: USER, now: fixed });
    const repoB = () => createSupabaseRepository({ db: server.db, userId: USER_B, now: fixed });
    await repoA.replaceAll(sample());
    const fromA = await repoA.load(); // ids are now row uuids of account A
    const rowsOf = (user: string, table: string) => (server.tables.get(table) ?? []).filter((row) => row.user_id === user);
    const snapshot = (user: string) => JSON.stringify(TABLE_NAMES.map((table) => rowsOf(user, table)));
    const aBefore = snapshot(USER);

    // The same data (carrying A's uuids) imported into B: no collision, own ids, references stay consistent.
    const first = await repoB().importData(fromA, { settings: true });
    expect(first.skipped).toBe(0);
    const idsOf = (user: string) => TABLE_NAMES.flatMap((table) => rowsOf(user, table).map((row) => String(row.id)));
    const aIds = new Set(idsOf(USER));
    expect(idsOf(USER_B).length).toBeGreaterThan(0);
    expect(idsOf(USER_B).filter((id) => aIds.has(id))).toEqual([]);
    expect(snapshot(USER)).toBe(aBefore); // account A untouched
    const fromB = await repoB().load();
    expect(counts(fromB)).toEqual(counts(fromA));
    const bAccounts = new Set(fromB.accounts.map((a) => a.id));
    for (const bill of fromB.bills) for (const ref of [bill.accountId, bill.paysAccountId]) if (ref !== undefined) expect(bAccounts.has(ref), `bill ref ${ref}`).toBe(true);
    for (const p of fromB.paychecks) for (const ref of [p.depositAccountId, p.remainderAccountId]) if (ref !== undefined) expect(bAccounts.has(ref), `paycheck ref ${ref}`).toBe(true);
    for (const sa of fromB.setAsides) for (const ref of [sa.fromAccountId, sa.toAccountId]) if (ref !== undefined) expect(bAccounts.has(ref), `set-aside ref ${ref}`).toBe(true);
    const bTemplates = new Set([...fromB.bills, ...fromB.paychecks].map((t) => t.id));
    for (const record of fromB.records) expect(bTemplates.has(record.templateId), `record template ${record.templateId}`).toBe(true);
    for (const sa of fromB.setAsides) if (sa.fromPaycheckId !== undefined) expect(fromB.paychecks.some((p) => p.id === sa.fromPaycheckId)).toBe(true);

    // Re-import into B (a fresh repository, so nothing is remembered): the same rows, nothing new.
    const bAfterFirst = snapshot(USER_B);
    await repoB().importData(fromA, { settings: true });
    expect(snapshot(USER_B)).toBe(bAfterFirst);
    // B's own loaded data stays B's (its ids are kept), and A's round trip keeps A's ids.
    await repoB().replaceAll(fromB);
    expect(snapshot(USER_B)).toBe(bAfterFirst);
    await repoA.replaceAll(fromA);
    expect(snapshot(USER)).toBe(aBefore);
    // The other direction: B's loaded data imported into A hashes B's uuids too.
    await createSupabaseRepository({ db: server.db, userId: USER, now: fixed }).importData(fromB, { settings: false });
    expect(snapshot(USER_B)).toBe(bAfterFirst);
  });

  it('imports without deleting, skips a set-aside it cannot hold, and reports whether settings exist', async () => {
    const server = fakePostgrest();
    const repo = createSupabaseRepository({ db: server.db, userId: USER });
    expect(await repo.hasSettings()).toBe(false);
    const data = sample();
    const loose = { id: 'sa-loose', name: 'Loose', amountCents: 1, enabled: true };
    const result = await repo.importData({ ...data, setAsides: [...data.setAsides, loose] }, { settings: false });
    expect(result.skipped).toBe(1);
    expect(await repo.hasSettings()).toBe(false);
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false);
    const again = await repo.importData(data, { settings: true });
    expect(again.skipped).toBe(0);
    expect(await repo.hasSettings()).toBe(true);
    expect(counts(await repo.load())).toEqual(counts(data));
  });
});

describe('createFinanceDb', () => {
  it('sends the public key as apikey and the signed-in token as Bearer, and stops when signed out', async () => {
    const server = fakePostgrest();
    let token: string | null = 'fake-access-token';
    const db = createFinanceDb({ supabaseUrl: 'https://fake-project.example.test', anonKey: 'fake-anon-key' }, async () => token, server.fetchImpl);
    const repo = createSupabaseRepository({ db, userId: USER });
    await repo.hasSettings();
    const call = server.calls[0]!;
    expect(call.headers.get('apikey')).toBe('fake-anon-key');
    expect(call.headers.get('Authorization')).toBe('Bearer fake-access-token');
    expect(call.headers.get('Accept-Profile')).toBe('finance');
    token = null;
    // Signed out answers at once (no retry with backoff) and nothing reaches the network.
    const started = Date.now();
    await expect(repo.hasSettings()).rejects.toThrow(new RegExp(SIGNED_OUT_MESSAGE));
    await expect(repo.replaceAll(emptyFinanceData())).rejects.toThrow(new RegExp(SIGNED_OUT_MESSAGE));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(server.calls.length).toBe(1);
  });
});
