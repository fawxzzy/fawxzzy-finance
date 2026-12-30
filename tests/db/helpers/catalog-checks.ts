// Catalog-walking checks for schema `finance`: they read a snapshot (the shape scripts/db-parity.mjs builds from the
// read-only probes, either from the migrations in pglite or from the live database) and return the problems found.
// Pure and deterministic, so the same functions judge the migrated catalog, the committed live snapshot and the
// deliberately broken copies the mutation tests feed in (an empty result means the catalog passes).
import type { Snapshot } from '../../../scripts/db-parity.mjs';

/** The exact policy expression Postgres stores for `(select auth.uid()) = user_id`. */
export const OWN_ROW = '(( SELECT auth.uid() AS uid) = user_id)';
export const OWN_FK = 'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE';

/** Tables a signed-in user owns rows in: all four commands, RLS on `user_id`, `user_id` defaults to auth.uid(). */
export const OWNER_TABLES = [
  'accounts',
  'bills',
  'occurrence_records',
  'paychecks',
  'push_subscriptions',
  'set_asides',
  'settings',
  'spend_logs',
] as const;
/** Server-only table: no client access at all (service_role writes it). */
export const SERVER_ONLY_TABLE = 'reminder_log';
/** Read-only for the signed-in user, and only their own row. */
export const READ_OWN_TABLE = 'testers';
/** Every table of schema finance, written out so a new table forces a review of these checks. */
export const ALL_TABLES = [...OWNER_TABLES, SERVER_ONLY_TABLE, READ_OWN_TABLE].sort();

const OWNER = 'postgres';
const COMMANDS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;
type Command = (typeof COMMANDS)[number];

export function tablesOf(c: Snapshot): string[] {
  const names = new Set<string>();
  for (const row of c.columns) names.add(row.tbl);
  for (const row of c.rls) names.add(row.tbl);
  for (const row of c.policies) names.add(row.tbl);
  for (const row of c.tablePrivileges) names.add(row.tbl);
  for (const row of c.constraints) names.add(row.tbl);
  return [...names].sort();
}

/** The commands a table must grant authenticated, and so must have a policy for. */
function grantedTo(c: Snapshot, table: string, grantee: string): string[] {
  return c.tablePrivileges.filter((p) => p.tbl === table && p.grantee === grantee).map((p) => p.priv);
}

/** ACL text `{a=UC/x,b=U/x}` -> grantees (an empty grantee is PUBLIC). */
function aclGrantees(acl: string | null): string[] {
  if (acl === null) return [];
  return acl
    .slice(1, -1)
    .split(',')
    .filter(Boolean)
    .map((item) => item.split('=')[0] ?? '');
}

export function checkRls(c: Snapshot): string[] {
  const problems: string[] = [];
  const tables = tablesOf(c);
  if (JSON.stringify(tables) !== JSON.stringify(ALL_TABLES)) {
    problems.push(`tables: expected ${ALL_TABLES.join(',')} but the catalog has ${tables.join(',')}`);
  }

  for (const table of tables) {
    const rls = c.rls.find((r) => r.tbl === table);
    if (!rls) problems.push(`${table}: no relation row`);
    else if (rls.relkind !== 'r' || !rls.rls_on) problems.push(`${table}: row level security is not on`);

    const user = c.columns.find((col) => col.tbl === table && col.col === 'user_id');
    if (!user) problems.push(`${table}: no user_id column to key the policy on`);
    else if (user.typ !== 'uuid' || !user.notnull) problems.push(`${table}: user_id must be uuid not null (is ${user.typ}${user.notnull ? '' : ' nullable'})`);

    // Grants: anon, PUBLIC and any role nobody planned get nothing; authenticated only gets the four commands.
    for (const grant of c.tablePrivileges.filter((p) => p.tbl === table)) {
      if (grant.grantee === OWNER || grant.grantee === 'service_role') continue;
      if (grant.grantee !== 'authenticated') problems.push(`${table}: ${grant.grantee} holds ${grant.priv}`);
      else if (!(COMMANDS as readonly string[]).includes(grant.priv)) problems.push(`${table}: authenticated holds ${grant.priv} (bypasses or sidesteps RLS)`);
    }

    // Every policy: permissive, authenticated only, one command, exactly the own-row expression.
    for (const policy of c.policies.filter((p) => p.tbl === table)) {
      const label = `${table}.${policy.policyname}`;
      if (policy.permissive !== 'PERMISSIVE') problems.push(`${label}: not permissive (${policy.permissive})`);
      if (policy.roles !== '{authenticated}') problems.push(`${label}: roles ${policy.roles}, expected {authenticated}`);
      if (!(COMMANDS as readonly string[]).includes(policy.cmd)) {
        problems.push(`${label}: command ${policy.cmd} is not one of ${COMMANDS.join('/')}`);
        continue;
      }
      const wantsUsing = policy.cmd !== 'INSERT';
      const wantsCheck = policy.cmd === 'INSERT' || policy.cmd === 'UPDATE';
      if (policy.qual !== (wantsUsing ? OWN_ROW : null)) problems.push(`${label}: USING is ${JSON.stringify(policy.qual)}, expected ${wantsUsing ? OWN_ROW : 'none'}`);
      if (policy.with_check !== (wantsCheck ? OWN_ROW : null)) problems.push(`${label}: WITH CHECK is ${JSON.stringify(policy.with_check)}, expected ${wantsCheck ? OWN_ROW : 'none'}`);
    }

    // Every command authenticated may run has a policy for it, and per table kind exactly the planned commands.
    const granted = grantedTo(c, table, 'authenticated');
    const policyCommands = c.policies.filter((p) => p.tbl === table).map((p) => p.cmd);
    for (const priv of granted) {
      if ((COMMANDS as readonly string[]).includes(priv) && !policyCommands.includes(priv as Command)) problems.push(`${table}: ${priv} is granted but has no policy`);
    }
    const planned: readonly string[] = (OWNER_TABLES as readonly string[]).includes(table) ? COMMANDS : table === READ_OWN_TABLE ? ['SELECT'] : [];
    if ([...granted].sort().join() !== [...planned].sort().join()) problems.push(`${table}: authenticated grants [${[...granted].sort()}], expected [${[...planned].sort()}]`);
    if ([...policyCommands].sort().join() !== [...planned].sort().join()) problems.push(`${table}: policies for [${[...policyCommands].sort()}], expected [${[...planned].sort()}]`);
  }

  // Schema door: anon and PUBLIC never get USAGE; authenticated gets USAGE only.
  for (const acl of c.schemaAcl) {
    for (const grantee of aclGrantees(acl.acl)) {
      if (grantee === '' || grantee === 'anon') problems.push(`schema ${acl.nspname}: ${grantee === '' ? 'PUBLIC' : 'anon'} holds a schema privilege`);
    }
    const auth = (acl.acl ?? '').match(/authenticated=([A-Za-z]*)\//)?.[1];
    if (auth !== 'U') problems.push(`schema ${acl.nspname}: authenticated holds [${auth ?? 'nothing'}], expected U`);
  }
  if (c.schemaAcl.length !== 1) problems.push(`schema ACL rows: ${c.schemaAcl.length}, expected 1`);

  for (const fn of c.functions) {
    if (fn.secdef) problems.push(`function ${fn.proname}: SECURITY DEFINER`);
    for (const grantee of aclGrantees(fn.acl)) if (grantee === '' || grantee === 'anon' || grantee === 'authenticated') problems.push(`function ${fn.proname}: EXECUTE held by ${grantee || 'PUBLIC'}`);
  }
  return problems;
}

/** One Fawxzzy account: every finance row hangs off the shared auth.users table and goes with the account. */
export function checkSharedAccounts(c: Snapshot): string[] {
  const problems: string[] = [];
  const tables = tablesOf(c);
  for (const table of tables) {
    const fks = c.fkIntoAuthUsers.filter((f) => f.tbl === table);
    if (fks.length !== 1) problems.push(`${table}: ${fks.length} foreign keys into auth.users, expected 1`);
    for (const fk of fks) if (fk.def !== OWN_FK) problems.push(`${table}.${fk.conname}: ${fk.def}`);
    // The constraint list must agree with the probe that walks pg_constraint from the auth.users side.
    const inTable = c.constraints.filter((k) => k.tbl === table && k.contype === 'f' && k.def === OWN_FK);
    if (inTable.length !== 1) problems.push(`${table}: constraint list holds ${inTable.length} foreign keys to auth.users(id), expected 1`);

    const user = c.columns.find((col) => col.tbl === table && col.col === 'user_id');
    const wantsDefault = (OWNER_TABLES as readonly string[]).includes(table);
    if (wantsDefault && user?.dflt !== 'auth.uid()') problems.push(`${table}: user_id default is ${JSON.stringify(user?.dflt)}, expected auth.uid()`);
    if (!wantsDefault && user?.dflt !== null) problems.push(`${table}: user_id default is ${JSON.stringify(user?.dflt)}, expected none (written by the server)`);
  }
  for (const fk of c.fkIntoAuthUsers) if (!tables.includes(fk.tbl)) problems.push(`${fk.tbl}: foreign key into auth.users from an unknown table`);
  const counted = c.fkIntoAuthUsersBySchema.finance;
  if (counted !== undefined && counted !== tables.length) problems.push(`schema count: ${counted} foreign keys into auth.users, ${tables.length} tables`);
  return problems;
}
