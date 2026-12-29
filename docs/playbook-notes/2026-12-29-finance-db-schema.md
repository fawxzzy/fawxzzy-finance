# 2026-12-29 Finance database schema

- WHAT: Additive Supabase migration `supabase/migrations/*_finance_schema.sql` creating schema `finance` (accounts, paychecks, bills, set_asides, occurrence_records, spend_logs, settings, push_subscriptions, reminder_log, testers) with RLS, explicit grants and same-user composite foreign keys; guarded rollback in `supabase/rollback/`; pglite proof in `tests/db/finance-schema.test.ts` (`@electric-sql/pglite` 0.5.13, exact pin, devDependency); contract in `docs/DATABASE.md`. Vitest and `tsc` now include `tests/`.
- WHY: The app stores data per account, never per device (spec). The schema has to exist, owner-only, before any sync code is written.
- Rule: migrations own reachability. Revoke everything inside the new schema from PUBLIC and the API roles, then grant the exact matrix; a test asserts the matrix with `has_table_privilege`, so a provider default can never widen access unnoticed.
- Rule: a `drop schema ... cascade` rollback must first refuse if anything outside the schema depends on it; cascade otherwise drops outside objects silently.
- Failure Mode: a pg_depend walk that does not skip internal dependencies (deptype `i`) flags every table's toast table (schema `pg_toast`) as an outside dependent.
- Failure Mode: a 14-digit migration stamp can be Luhn-valid, so `privacy:check` flags it as a card number wherever the stamp is written in file text. Refer to migration files by glob; the test finds them by suffix.
- Rule: a privilege test checks all seven table privileges, not only select/insert/update/delete. TRUNCATE bypasses RLS, so a matrix that only checks CRUD would miss the most dangerous grant. The matrix is also re-checked under broad provider default privileges, and a catalog fingerprint proves nothing outside `finance` changed.
- Pattern: each new guard test was mutation-checked (extra TRUNCATE grant, missing table or function revoke, bare `auth.uid()` policy, outside grant, non-unique endpoint); every mutation turned the suite red.
- Status: source only. Not applied to any live database; the home session applies it after review.
