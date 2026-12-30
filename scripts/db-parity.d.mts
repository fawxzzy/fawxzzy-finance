// Types for scripts/db-parity.mjs (the script itself is plain JS so `node` runs it without a build step).
export interface ColumnRow { tbl: string; ord: number; col: string; typ: string; notnull: boolean; dflt: string | null; ident: string; gen: string }
export interface ConstraintRow { tbl: string; conname: string; contype: string; def: string }
export interface IndexRow { tbl: string; indexname: string; indexdef: string }
export interface RlsRow { tbl: string; relkind: string; rls_on: boolean; rls_forced: boolean; owner: string }
export interface PolicyRow { tbl: string; policyname: string; permissive: string; roles: string; cmd: string; qual: string | null; with_check: string | null }
export interface PrivilegeRow { tbl: string; grantee: string; priv: string }
export interface TriggerRow { tbl: string; tgname: string; def: string }
export interface FunctionRow { proname: string; args: string; secdef: boolean; owner: string; acl: string | null }
export interface SchemaAclRow { nspname: string; owner: string; acl: string | null }
export interface FkRow { tbl: string; conname: string; def: string; schema_name: string }

export interface Snapshot {
  schema: 'finance';
  capturedAt: string;
  source: string;
  financeExposed: boolean | null;
  schemaCounts: { tables: number; rlsTables: number } | null;
  columns: ColumnRow[];
  constraints: ConstraintRow[];
  indexes: IndexRow[];
  rls: RlsRow[];
  policies: PolicyRow[];
  tablePrivileges: PrivilegeRow[];
  triggers: TriggerRow[];
  functions: FunctionRow[];
  schemaAcl: SchemaAclRow[];
  fkIntoAuthUsers: FkRow[];
  fkIntoAuthUsersBySchema: Record<string, number>;
}

export const SNAPSHOT_PATH: string;
export const PROBE_DIR: string;
export const PROBES: readonly (readonly [string, string])[];
export const EXPOSED_FILE: string;
export function parseProbeOutput(text: string, label?: string): Record<string, unknown>[];
export function parseConfigOutput(text: string): Record<string, unknown>;
export function readProbeSql(number: string, dir?: string): string;
export function buildSnapshot(raw: Record<string, Record<string, unknown>[]>, meta: { capturedAt: string; source: string; financeExposed: boolean | null }): Snapshot;
export function exposedFrom(config: Record<string, unknown> | undefined): boolean;
export function condense(dir: string, meta?: { capturedAt?: string; source?: string }): Snapshot;
export function migrationFiles(): { name: string; sql: string }[];
export function migratedCatalog(): Promise<{ version: string; snapshot: Snapshot }>;
export function normalise(snapshot: Snapshot): Snapshot;
export function diffCatalogs(migrated: Snapshot, live: Snapshot): string[];
export function loadSnapshot(path?: string): Snapshot;
export function main(args: string[], io?: { out: (text: string) => void; err: (text: string) => void }): Promise<number>;
