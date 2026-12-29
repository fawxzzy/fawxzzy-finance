// A small in-memory stand-in for PostgREST (fake fetch) that the real @supabase/postgrest-js client talks to.
// Used by tests only (never imported by app code): the Supabase repository tests and the sign-in tests share it.
import { PostgrestClient } from '@supabase/postgrest-js';
import type { FinanceDb } from './supabase-repository';

export const FAKE_REST_BASE = 'https://fake-project.example.test/rest/v1';
const BASE = FAKE_REST_BASE;

export interface Call {
  method: string;
  table: string;
  params: URLSearchParams;
  headers: Headers;
  body: unknown;
}

export type Row = Record<string, unknown>;

/** Enough of PostgREST for this adapter: eq/in filters, order is ignored (insertion order), offset/limit, upsert. */
export function fakePostgrest(options: { failOn?: (call: Call) => boolean; maxRows?: number } = {}) {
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
