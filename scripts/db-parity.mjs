// Live-vs-migrations parity for schema `finance` (docs/DATABASE.md, "Re-checking live parity").
//
//   node scripts/db-parity.mjs compare [--snapshot <file>]   migrations (in pglite) vs the committed live snapshot
//   node scripts/db-parity.mjs condense <dir> [--out <file>] [--captured-at <iso>] [--source <text>]
//                                                             raw probe outputs -> sanitized snapshot
//   node scripts/db-parity.mjs migrated [--out <file>]       the catalog the migrations build, as a snapshot
//
// This script never touches a live database: it applies supabase/migrations/*.sql to an in-memory pglite and
// runs the SAME read-only probes (supabase/probes/NN-*.sql) that the home session runs live, so both sides come
// from one set of queries. `compare` exits 1 on any difference that is not one of the named normalisations below.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const SNAPSHOT_PATH = join(ROOT, 'tests', 'db', 'fixtures', 'finance-live-catalog.json');
export const PROBE_DIR = join(ROOT, 'supabase', 'probes');

/** Probe number -> snapshot key. 11 only feeds `schemaCounts`; 12 (row counts) is read but never stored. */
export const PROBES = [
  ['01', 'columns'],
  ['02', 'constraints'],
  ['03', 'indexes'],
  ['04', 'rls'],
  ['05', 'policies'],
  ['06', 'tablePrivileges'],
  ['07', 'triggers'],
  ['08', 'functions'],
  ['09', 'schemaAcl'],
  ['10', 'fkIntoAuthUsers'],
  ['11', 'appSchemas'],
  ['12', 'rowCounts'],
];
/** The probes pglite can answer. 12 reads pg_stat_user_tables (live statistics, not structure). */
const MIGRATED_PROBES = PROBES.filter(([n]) => n !== '12');

export const EXPOSED_FILE = 'postgrest-config.json';

// ---------------------------------------------------------------------------
// Reading probe files
// ---------------------------------------------------------------------------

function fileFor(dir, number, suffix) {
  const found = readdirSync(dir).filter((name) => name.startsWith(`${number}-`) && name.endsWith(suffix));
  if (found.length !== 1) throw new Error(`expected exactly one ${dir}/${number}-*${suffix}, found ${found.length}`);
  return join(dir, found[0]);
}

/** Parse a probe output: a UTF-8 BOM is stripped; either a bare array or `{ rows: [...] }` is accepted. */
export function parseProbeOutput(text, label = 'probe output') {
  const json = JSON.parse(text.replace(/^﻿/, ''));
  const rows = Array.isArray(json) ? json : json?.rows;
  if (!Array.isArray(rows)) throw new Error(`${label}: no rows array`);
  return rows;
}

export function readProbeSql(number, dir = PROBE_DIR) {
  return readFileSync(fileFor(dir, number, '.sql'), 'utf8');
}

// ---------------------------------------------------------------------------
// Snapshot: sanitized, finance only
// ---------------------------------------------------------------------------

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}
const canonicalRows = (rows) => [...rows].sort((a, b) => (stable(a) < stable(b) ? -1 : stable(a) > stable(b) ? 1 : 0));
function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]));
  return value;
}

/**
 * Raw probe rows (by snapshot key) -> the committed snapshot. Schema `finance` objects only, plus per-schema COUNTS
 * of foreign keys into auth.users. Row counts and every other schema's table names are dropped here.
 */
export function buildSnapshot(raw, meta) {
  for (const [, key] of PROBES) if (key !== 'rowCounts' && !Array.isArray(raw[key])) throw new Error(`missing probe rows: ${key}`);
  const bySchema = {};
  for (const row of raw.fkIntoAuthUsers) bySchema[row.schema_name] = (bySchema[row.schema_name] ?? 0) + 1;
  const financeCounts = raw.appSchemas.find((row) => row.schema_name === 'finance');
  const snapshot = {
    schema: 'finance',
    capturedAt: meta.capturedAt,
    source: meta.source,
    financeExposed: meta.financeExposed,
    schemaCounts: financeCounts ? { tables: Number(financeCounts.tables), rlsTables: Number(financeCounts.rls_tables) } : null,
    columns: raw.columns,
    constraints: raw.constraints,
    indexes: raw.indexes,
    rls: raw.rls,
    policies: raw.policies,
    tablePrivileges: raw.tablePrivileges,
    triggers: raw.triggers,
    functions: raw.functions,
    schemaAcl: raw.schemaAcl.filter((row) => row.nspname === 'finance'),
    fkIntoAuthUsers: raw.fkIntoAuthUsers.filter((row) => row.schema_name === 'finance'),
    fkIntoAuthUsersBySchema: bySchema,
  };
  for (const key of Object.keys(snapshot)) if (Array.isArray(snapshot[key])) snapshot[key] = canonicalRows(snapshot[key]);
  return sortKeys(snapshot);
}

/** A provider config read: the JSON object, ignoring a BOM and any status line the read wrapper appends after it. */
export function parseConfigOutput(text) {
  const body = text.replace(/^﻿/, '');
  return JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
}

/** `finance` appears in the project's PostgREST db_schema list (the Data API exposed schemas). */
export function exposedFrom(config) {
  const list = String(config?.db_schema ?? '')
    .split(',')
    .map((s) => s.trim());
  return list.includes('finance');
}

/** Raw probe outputs in `dir` (01..12 `.json` and postgrest-config.json) -> sanitized snapshot. */
export function condense(dir, meta = {}) {
  const raw = {};
  for (const [number, key] of PROBES) raw[key] = parseProbeOutput(readFileSync(fileFor(dir, number, '.json'), 'utf8'), `${number} output`);
  const config = parseConfigOutput(readFileSync(join(dir, EXPOSED_FILE), 'utf8'));
  const first = fileFor(dir, '01', '.json');
  return buildSnapshot(raw, {
    capturedAt: meta.capturedAt ?? statSync(first).mtime.toISOString(),
    source: meta.source ?? 'read-only catalog probes supabase/probes/01..12 (home session)',
    financeExposed: exposedFrom(config),
  });
}

// ---------------------------------------------------------------------------
// The catalog the migrations build (pglite)
// ---------------------------------------------------------------------------

// Stand-ins for what Supabase provides (same shim as tests/db/*.test.ts; one copy more is listed as a follow-up).
const STUB_SQL = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
`;

export function migrationFiles() {
  const dir = join(ROOT, 'supabase', 'migrations');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

export async function migratedCatalog() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  try {
    await db.exec(STUB_SQL);
    for (const file of migrationFiles()) await db.exec(file.sql);
    const version = (await db.query('show server_version')).rows[0]?.server_version ?? 'unknown';
    const raw = {};
    for (const [number, key] of MIGRATED_PROBES) raw[key] = (await db.query(readProbeSql(number))).rows;
    return {
      version,
      snapshot: buildSnapshot(raw, { capturedAt: 'migrations', source: 'supabase/migrations/*.sql in pglite', financeExposed: null }),
    };
  } finally {
    await db.close();
  }
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/**
 * The ONLY normalisation. Everything else must match exactly (owner role names, ACL item order, privilege letters
 * all match as they are; the compare would report them otherwise).
 *  - PG18 (pglite 0.5.13) stores every NOT NULL as a pg_constraint row (contype 'n'); live is PG17.6, which does
 *    not. Not-null itself is compared per column (notnull), so those rows are dropped from either side.
 */
export function normalise(snapshot) {
  return { ...snapshot, constraints: snapshot.constraints.filter((row) => row.contype !== 'n') };
}

function keyed(rows, keyOf, label) {
  const map = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (map.has(key)) throw new Error(`${label}: duplicate key ${key}`);
    map.set(key, row);
  }
  return map;
}

function diffKeyed(section, migrated, live, keyOf, fields, out) {
  const m = keyed(migrated, keyOf, `migrations ${section}`);
  const l = keyed(live, keyOf, `live ${section}`);
  for (const [key, row] of l) {
    const other = m.get(key);
    if (!other) {
      out.push(`${section}: ${key}: in live, not in migrations`);
      continue;
    }
    for (const field of fields) {
      if (stable(row[field]) !== stable(other[field])) {
        out.push(`${section}: ${key}: ${field}: live=${stable(row[field])} migrations=${stable(other[field])}`);
      }
    }
  }
  for (const key of m.keys()) if (!l.has(key)) out.push(`${section}: ${key}: in migrations, not in live`);
}

/**
 * Every difference between the catalog the migrations build and a live snapshot, as readable lines
 * (empty array = parity). Both inputs are snapshots from buildSnapshot; `normalise` is applied to both.
 */
export function diffCatalogs(migratedRaw, liveRaw) {
  const m = normalise(migratedRaw);
  const l = normalise(liveRaw);
  const out = [];
  diffKeyed('column', m.columns, l.columns, (r) => `${r.tbl}.${r.col}`, ['ord', 'typ', 'notnull', 'dflt', 'ident', 'gen'], out);
  diffKeyed('constraint', m.constraints, l.constraints, (r) => `${r.tbl}.${r.conname}`, ['contype', 'def'], out);
  diffKeyed('index', m.indexes, l.indexes, (r) => `${r.tbl}.${r.indexname}`, ['indexdef'], out);
  diffKeyed('rls', m.rls, l.rls, (r) => r.tbl, ['relkind', 'rls_on', 'rls_forced', 'owner'], out);
  diffKeyed('policy', m.policies, l.policies, (r) => `${r.tbl}.${r.policyname}`, ['permissive', 'roles', 'cmd', 'qual', 'with_check'], out);
  diffKeyed('privilege', m.tablePrivileges, l.tablePrivileges, (r) => `${r.tbl}:${r.grantee}:${r.priv}`, [], out);
  diffKeyed('trigger', m.triggers, l.triggers, (r) => `${r.tbl}.${r.tgname}`, ['def'], out);
  diffKeyed('function', m.functions, l.functions, (r) => `${r.proname}(${r.args})`, ['secdef', 'owner', 'acl'], out);
  diffKeyed('schema-acl', m.schemaAcl, l.schemaAcl, (r) => r.nspname, ['owner', 'acl'], out);
  diffKeyed('fk-into-auth.users', m.fkIntoAuthUsers, l.fkIntoAuthUsers, (r) => `${r.tbl}.${r.conname}`, ['def'], out);
  if (stable(m.schemaCounts) !== stable(l.schemaCounts)) {
    out.push(`schema-counts: live=${stable(l.schemaCounts)} migrations=${stable(m.schemaCounts)}`);
  }
  // The migrations cannot say whether the Data API serves the schema; the app needs it (docs/DATABASE.md).
  if (l.financeExposed !== true) out.push(`exposed-schema: finance is not in the Data API db_schema list (financeExposed=${l.financeExposed})`);
  return out;
}

export function loadSnapshot(path = SNAPSHOT_PATH) {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function flag(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

export async function main(args, io = { out: console.log, err: console.error }) {
  const [command, ...rest] = args;
  if (command === 'compare') {
    const snapshot = loadSnapshot(flag(rest, '--snapshot') ?? SNAPSHOT_PATH);
    const { version, snapshot: migrated } = await migratedCatalog();
    const differences = diffCatalogs(migrated, snapshot);
    io.out(`migrations: pglite PostgreSQL ${version}; live snapshot captured ${snapshot.capturedAt}`);
    if (differences.length === 0) {
      io.out('db-parity: 0 differences (one named normalisation: PG18 not-null constraint rows)');
      return 0;
    }
    io.err(`db-parity: ${differences.length} difference(s)`);
    for (const line of differences) io.err(`  ${line}`);
    return 1;
  }
  if (command === 'condense') {
    const dir = rest[0];
    if (!dir || dir.startsWith('--')) {
      io.err('usage: db-parity.mjs condense <dir> [--out <file>] [--captured-at <iso>] [--source <text>]');
      return 2;
    }
    const snapshot = condense(dir, { capturedAt: flag(rest, '--captured-at'), source: flag(rest, '--source') });
    const out = flag(rest, '--out');
    const text = `${JSON.stringify(snapshot, null, 2)}\n`;
    if (out) writeFileSync(out, text);
    else io.out(text);
    io.err(`condensed ${snapshot.columns.length} columns, ${snapshot.constraints.length} constraints, ${snapshot.policies.length} policies`);
    return 0;
  }
  if (command === 'migrated') {
    const { snapshot } = await migratedCatalog();
    const text = `${JSON.stringify(snapshot, null, 2)}\n`;
    const out = flag(rest, '--out');
    if (out) writeFileSync(out, text);
    else io.out(text);
    return 0;
  }
  io.err('usage: db-parity.mjs compare [--snapshot <file>] | condense <dir> [--out <file>] | migrated [--out <file>]');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
