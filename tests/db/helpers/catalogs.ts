// The two catalogs every gate judges: what the migrations build (pglite, same read-only probes as live) and the
// committed sanitized live snapshot. Each test file loads its own copy (about a second).
import { loadSnapshot, migratedCatalog, type Snapshot } from '../../../scripts/db-parity.mjs';

let migrated: Promise<{ version: string; snapshot: Snapshot }> | undefined;

export const migratedSnapshot = async (): Promise<Snapshot> => {
  migrated ??= migratedCatalog();
  return (await migrated).snapshot;
};
export const migratedVersion = async (): Promise<string> => {
  migrated ??= migratedCatalog();
  return (await migrated).version;
};
export const liveSnapshot = (): Snapshot => loadSnapshot();
/** A deep copy a mutation test can break without touching the shared one. */
export const copyOf = (snapshot: Snapshot): Snapshot => structuredClone(snapshot);
