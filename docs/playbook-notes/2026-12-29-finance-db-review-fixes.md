# 2026-12-29 Finance DB review fixes

- WHAT: Independent review P2-1..P2-3 and P3-5 applied before first apply. Migration and rollback set `set local lock_timeout = '3s'` right after `begin;`; `docs/DATABASE.md` states the apply path (SQL editor / psql / Management API, not `supabase db push` or MCP `apply_migration`; no `schema_migrations` row), the rollback order (unexpose `finance` from the Data API, then rollback SQL, then verify other apps) and the `server_version_num >= 150000` preflight.
- WHY: The project is shared with Mazer and Fitness. FKs to `auth.users` take SHARE ROW EXCLUSIVE, so a waiting DDL statement could queue behind a long transaction and block every sign-in.
- Rule: DDL that touches a shared table (here `auth.users`) sets a transaction-local `lock_timeout` first so it fails fast instead of queueing.
- Pattern: `tests/db/finance-schema.test.ts` asserts the first two statements of both files; mutation-checked (removing the line turns the suite red).
- Status: source only. Not applied to any database. The migration sha256 changed; re-approve it.
