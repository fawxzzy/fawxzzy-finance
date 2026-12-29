# Database (Supabase schema `finance`)

Source of truth: `supabase/migrations/*_finance_schema.sql`. Rollback: `supabase/rollback/*_finance_schema.rollback.sql`. Proof: `tests/db/finance-schema.test.ts` (runs both files verbatim in an in-memory pglite Postgres; part of `npm test`). File stamps are not written out in file text: `privacy:check` reads a Luhn-valid 14-digit run as a card number.

## Scope rule
- The migration is additive. It creates schema `finance` and objects inside it only. Nothing outside `finance` is altered, dropped or granted. `auth.users` is only referenced by foreign keys; `auth.uid()` is only called.
- It runs as one transaction and refuses to run if schema `finance` already exists (`FINANCE_SCHEMA_EXISTS`). It also checks that `auth.users`, `auth.uid()` and the `anon`, `authenticated` and `service_role` roles exist before it changes anything.

## Tables
Every owner row has `user_id uuid not null default auth.uid()` referencing `auth.users(id) on delete cascade`. Deleting a user removes all of their finance rows. Money is `bigint` cents (amounts 0 to 100000000000; balances may be negative within the same bound). Dates are `date`; event times are `timestamptz`.

| Table | Purpose | Notes |
| --- | --- | --- |
| `accounts` | Nickname, type, optional last digits, balance snapshot | `type` in checking, savings, credit_card, loan, cash. `last4` must match `^[0-9]{1,4}$` (never a full number). Parent: unique `(id, user_id)`. |
| `paychecks` | Pay templates | `schedule` jsonb object, `holiday_rule` before/after (default before), optional `split` jsonb. Parent: unique `(id, user_id)`. App fields `icon` and `color` map to the columns of the same name (a palette id and a palette name or `#hex`; the app writes only values from its sets, the columns allow 64 and 32 characters). |
| `bills` | Bill templates | `bill_type` in fixed, fixed_term, variable, payoff, one_time. `schedule` jsonb object. `apr_bps` is APR in basis points. App fields `icon`, `color`, `notes` map to the columns of the same name (a palette id, a palette name or `#hex`, and free text; the app keeps notes to 500 characters, the column allows 2000). |
| `set_asides` | Fixed transfers from a paycheck into an account | `to_account_id` required; `from_paycheck_id` optional (primary paycheck when null). App fields `icon` and `color` map to the columns of the same name, as on `paychecks` (64 and 32 characters). |
| `occurrence_records` | Stored overrides of generated occurrences | `kind` in bill, paycheck, setaside; `status` in paid, skipped, received or null. Identity unique `(user_id, kind, template_id, scheduled_date)`. `template_id` has no foreign key (it points at a different table per kind). |
| `spend_logs` | Quick-log everyday spending | `logged_on` date. App `SpendLog.date` maps to `logged_on`, `amountCents` to `amount_cents`, `category` to `category`, `note` to `note`. |
| `settings` | One jsonb settings object per user | Primary key `user_id`. |
| `push_subscriptions` | Web Push endpoints | `endpoint` unique and `https://`. |
| `reminder_log` | Reminder dedupe, written by the server job | Primary key `(user_id, dedupe_key)`. service_role only. |
| `testers` | Test-mode gate | Primary key `user_id`. A user can read only their own row; only service_role writes. |

`created_at` / `updated_at` default to `now()`; a `finance.touch_updated_at()` BEFORE UPDATE trigger keeps `updated_at` current (accounts, paychecks, bills, set_asides, occurrence_records, spend_logs, settings). Text columns carry length checks; jsonb columns must be objects (split: object or array) and are size-capped.

## Same-user references
Parents (`accounts`, `paychecks`) carry unique `(id, user_id)`. Children reference `(x_id, user_id)`, so a row can only point at a row of the same user; a cross-user id fails the foreign key whether or not that row exists, so it is not an existence oracle.

| Reference | On parent delete |
| --- | --- |
| `bills.paid_from_account_id`, `bills.pays_account_id`, `paychecks.deposit_account_id` | `set null (x_id)`: only the reference column is cleared |
| `set_asides.from_paycheck_id` | `set null (from_paycheck_id)` |
| `set_asides.to_account_id` (required) | default NO ACTION: an account a set-aside pays into cannot be deleted (archive it with `archived_at`). A user delete still cascades. |

## Access matrix
Row level security is enabled on every table (not forced). service_role passes RLS by its BYPASSRLS role attribute (Supabase default); no policy names it.

| Role | Schema usage | Owner tables (8) | `testers` | `reminder_log` |
| --- | --- | --- | --- | --- |
| `anon` | no | none | none | none |
| `authenticated` | yes | select, insert, update, delete; RLS `(select auth.uid()) = user_id` on each | select own row | none |
| `service_role` | yes | all | all | all |
| `PUBLIC` | no | none | none | none |

Owner tables: accounts, paychecks, bills, set_asides, occurrence_records, spend_logs, settings, push_subscriptions. The migration first revokes everything inside `finance` from PUBLIC and the three API roles (neutralising any provider default privileges), then grants exactly this matrix. Clients never hold TRUNCATE (it bypasses RLS), REFERENCES or TRIGGER; the test checks all seven table privileges, also on a database whose default privileges grant everything to PUBLIC and the API roles. `touch_updated_at()` is security invoker with `search_path = ''` and no EXECUTE grant (triggers do not need one). There is no SECURITY DEFINER function.

Every policy is permissive and uses exactly `(select auth.uid()) = user_id` (evaluated once per statement, not per row); the test reads the stored expressions back.

`push_subscriptions.endpoint` is unique across all users: one browser endpoint belongs to one account. Consequence for sync code: on a shared device, signing out must delete that device's row, or the next account cannot register the endpoint and the previous account's reminders keep reaching the device.

## Outside `finance`
The migration changes nothing outside the schema; a test compares a catalog fingerprint (namespaces and ACLs, relations, columns, constraints, functions, types, triggers, policies, roles, default ACLs, extensions, database ACL) before and after. The only expected side effect is Postgres-internal: each foreign key to `auth.users` installs internal referential-integrity triggers on `auth.users`, owned by and dropped with the finance constraint. `on delete set null (column)` needs Postgres 15 or later.

## Indexes
Every foreign key is indexed by its leading columns (the test checks this), plus `(user_id, scheduled_date)` on occurrence_records, `(user_id, logged_on)` on spend_logs and `(user_id, sort_order)` on accounts.

## Live state (base schema: done)
The base migration `supabase/migrations/*_finance_schema.sql` (sha256 `fd2ff7edc05a3f8c46ee1c6819b1e81ed0787d80be6ed9c4bedde7788ff23269`) was applied live on 2026-12-29, and `finance` is already in the Data API exposed schemas; the home session verified both (applied file hash equals the merged file). It is NOT a pending step: never replay it (it refuses anyway when `finance` exists). Before the next apply the home session re-checks this with a read-only preflight: the 10 tables exist, RLS is on for each, and the privilege matrix and policy counts above hold (the queries in `tests/db/finance-schema.test.ts` work as-is).

How a file is applied (rule for every finance migration): with the Supabase SQL editor, psql, or the Management API query endpoint. Do NOT use `supabase db push` or MCP `apply_migration`: Mazer and Fitness share this Supabase project and their migration folders do not contain these versions, so a push would see a history mismatch. These paths write no `supabase_migrations.schema_migrations` row; that is deliberate, and the file's sha256 plus the read-back are the record. Each file contains its own `begin; ... commit;`; if a runner wraps each file in a transaction, use a path that does not. Each sets a transaction-local `lock_timeout = '3s'` and fails fast instead of queueing; if it fails on the lock, retry later.

## Pending apply: `set_asides.from_account_id` (the ONE new step)
`supabase/migrations/*_finance_set_aside_from_account.sql`, sha256 `a2f03ded8b091b276ac271f31bfef70e5414071a9c3814ace061685933025508`. Additive, inside `finance` only: one nullable column `finance.set_asides.from_account_id uuid` (the app's `SetAside.fromAccountId`), the same-user foreign key `(from_account_id, user_id) -> finance.accounts (id, user_id) on delete set null (from_account_id)`, and index `set_asides_from_account_idx`. Existing rows keep null. Table grants and RLS policies of `set_asides` already cover the column; nothing outside `finance` changes and no existing column, constraint, policy or grant changes. It refuses (changes nothing) when `finance` or its tables are missing (`FINANCE_SCHEMA_MISSING`, `FINANCE_TABLES_MISSING`) or when the column already exists (`FINANCE_FROM_ACCOUNT_EXISTS`), so it can never run twice.

Home session, in order:
1. Approve the file by the sha256 above; read-only preflight: `finance.set_asides` exists and has no `from_account_id` column (`select count(*) from information_schema.columns where table_schema = 'finance' and table_name = 'set_asides' and column_name = 'from_account_id'` returns 0).
2. Apply it as written (rule above). It locks only `finance.set_asides` and `finance.accounts`.
3. Read back: the column query above returns 1; `select conname from pg_constraint where conname = 'set_asides_from_account_fkey'` returns one row; `select indexname from pg_indexes where schemaname = 'finance' and indexname = 'set_asides_from_account_idx'` returns one row. PostgREST picks up the column through Supabase's schema-change reload; if a read still says the column is unknown, run `notify pgrst, 'reload schema';`.

Rollback: `supabase/rollback/*_finance_set_aside_from_account.rollback.sql`, sha256 `d6926cb338ca875cd4501ff4b581cf1eb18eda1232f942c4c0e0949081c84030`. Drops the index, the foreign key and the column, keeps every row (only the "move from" choice is lost), and refuses when the column is missing or anything depends on it (for example a view). Apply it the same way. Proof for both files: `tests/db/finance-account.test.ts` (pglite).

## App fields to columns (`src/data/supabase-rows.ts`)
Every row carries `user_id` (the signed-in account); RLS limits every read and write to `auth.uid()`. Row ids are per-account uuids: `remoteId(userId, appId)` = SHA-256 of `finance:<userId>:<appId>` shaped as a uuid, so the same device id in two accounts never collides and a reload keeps the same id. A uuid already in the data stays only when it is one of the account's own row ids (what its load returned); a uuid that is not (another account's row id carried on the same device) is hashed per account too, so importing one device's data into two accounts in turn never reuses a primary key. References (`accountId`, `toAccountId`, ...) map through the same function.

| App field | Column |
|---|---|
| any `*Cents` (for example `amountCents`, `balanceCents`, `actualAmountCents`, `overrideAmountCents`) | `*_cents` (`amount_cents`, `balance_cents`, ...) |
| `SpendLog.date` | `spend_logs.logged_on` |
| `Bill.billType` | `bills.bill_type` |
| `Bill.apr` (percent, at most 2 decimals) | `bills.apr_bps` (basis points, `round(apr * 100)`; the form refuses a 3rd decimal so the value reads back as typed) |
| `Bill.apr` (percent) | `bills.apr_bps` (basis points, `round(apr * 100)`) |
| `Bill.paused` (yes/no) | `bills.paused_at` (timestamp when paused, else null) |
| `Bill.accountId` | `bills.paid_from_account_id` |
| `Bill.icon`, `Bill.color`, `Paycheck.icon`, `Paycheck.color`, `SetAside.icon`, `SetAside.color` | `icon`, `color` on `bills`, `paychecks`, `set_asides` (null when not set; no migration, the columns are in the base schema) |
| `Paycheck.contractInterval` | inside `paychecks.schedule` (jsonb; no column) |
| `Paycheck.coverBills`, `Paycheck.remainderAccountId` | inside `paychecks.split` (jsonb; null when neither is set) |
| `SetAside.fromAccountId` | `set_asides.from_account_id` (needs the pending migration above) |
| `OccurrenceRecord.scheduledDate` | `occurrence_records.scheduled_date`; records are keyed by `(user_id, kind, template_id, scheduled_date)` |

A set-aside with no account to move money into cannot be stored (`to_account_id` is required); an import counts it as skipped instead of failing.

## Testers (`finance.testers`)
A row in `finance.testers` has no production effect: test mode is excluded from production bundles (`scripts/test-mode-bundle.test.ts`) and the app does not read the table (the `testerOk` input of `src/testmode/gate.ts` is deliberately not wired). A tester uses a build with `VITE_TEST_MODE=1` or the dev server with `?test=1`.

## Rollback
`supabase/rollback/*_finance_schema.rollback.sql` drops schema `finance` with everything in it. It destroys all finance data: export first. It refuses and changes nothing when `finance` does not exist (`FINANCE_SCHEMA_MISSING`) or when any object outside `finance` (view, foreign key, trigger, policy, column default) depends on something inside it (`FINANCE_ROLLBACK_OUTSIDE_DEPENDENTS`, with the list), so `drop ... cascade` can never reach outside the schema. It also sets a transaction-local `lock_timeout = '3s'`.

Runbook, in order:
1. Remove `finance` from the Data API exposed schemas (project API settings) first, so PostgREST stops serving the schema before it is dropped.
2. Run the rollback SQL (SQL editor, psql or Management API query endpoint; same rule as applying).
3. Verify the other apps' APIs (Mazer, Fitness, portal sign-in and a read) still work.

## Scratch test stand-ins
The pglite test stubs what Supabase provides: roles `anon`, `authenticated`, `service_role` (BYPASSRLS), schema `auth` with `auth.users (id)` and `auth.uid()` reading `request.jwt.claim.sub`. Real Supabase `auth.uid()` also reads `request.jwt.claims`; the policies only depend on it returning the caller's id.

## Account sync notes (PR B)
- `color` is trimmed on save (blank becomes null).
- `settings` jsonb is refused above 12000 bytes (`SettingsTooBigError`, shown as a failed save) and categories are capped at 60.
- APR: the app types at most 2 decimals. An older or imported value with a 3rd decimal (24.999) rounds to the nearest basis point (2500) and reads back as 25.
