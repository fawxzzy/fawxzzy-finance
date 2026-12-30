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

## Applied live: `set_asides.from_account_id` (2026-12-29)
Applied live on 2026-12-29 by the home session (preimage and read-back saved there). Proof in this repo: the committed live snapshot `tests/db/fixtures/finance-live-catalog.json` holds the column, the foreign key `set_asides_from_account_fkey` and the index `set_asides_from_account_idx`, and `tests/db/finance-parity.test.ts` pins the catalog the two migrations build to that snapshot (0 differences). Never replay it (it refuses anyway when the column exists). The text below is kept as the record of what it does.

`supabase/migrations/*_finance_set_aside_from_account.sql`, sha256 `a2f03ded8b091b276ac271f31bfef70e5414071a9c3814ace061685933025508`. Additive, inside `finance` only: one nullable column `finance.set_asides.from_account_id uuid` (the app's `SetAside.fromAccountId`), the same-user foreign key `(from_account_id, user_id) -> finance.accounts (id, user_id) on delete set null (from_account_id)`, and index `set_asides_from_account_idx`. Existing rows keep null. Table grants and RLS policies of `set_asides` already cover the column; nothing outside `finance` changes and no existing column, constraint, policy or grant changes. It refuses (changes nothing) when `finance` or its tables are missing (`FINANCE_SCHEMA_MISSING`, `FINANCE_TABLES_MISSING`) or when the column already exists (`FINANCE_FROM_ACCOUNT_EXISTS`), so it can never run twice.

How it was applied, in order (historical):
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
| `SetAside.fromAccountId` | `set_asides.from_account_id` (migration applied live 2026-12-29) |
| `OccurrenceRecord.scheduledDate` | `occurrence_records.scheduled_date`; records are keyed by `(user_id, kind, template_id, scheduled_date)` |

A set-aside with no account to move money into cannot be stored (`to_account_id` is required); an import counts it as skipped instead of failing.

## Shared accounts
One Fawxzzy account works in Fitness, Mazer and Finance because every app hangs its rows off the same `auth.users` table and signs in through the same Supabase Auth project. Finance adds no account system of its own. Evidence (read-only catalog probes, home session, 2026-12-30; the Finance part is pinned by tests):

| Fact | Evidence |
| --- | --- |
| Every Finance table's `user_id` references `auth.users(id) on delete cascade`, and the 8 owner tables default it to `auth.uid()` | Asserted from the catalog by `tests/db/finance-catalog-rls.test.ts` (`checkSharedAccounts`) on both the migrated catalog and the live snapshot; exactly one such foreign key per table |
| Foreign keys into `auth.users` by schema: finance 10, mazer 14, fitness 5, account_private 2, platform 1 | Probe `supabase/probes/10-fk-into-auth-users.sql`; the counts are in `fkIntoAuthUsersBySchema` of the committed snapshot (the finance count is checked against the table count; the other apps' tables are counted, not named) |
| All 138 auth users have an `email` identity (138 users, 138 identities, one provider: `email`) | Home-session read-only probe of `auth.users` / `auth.identities` counts on 2026-12-30; counts only, not committed, and not re-checked by a test (a user can sign up later) |
| The Finance OAuth client is a separate public PKCE client | Auth admin read of the OAuth clients: name "Fawxzzy Finance", client id `0b4c11cc-5445-40ec-a9ed-33d5a6c4e28e`, type `public`, token endpoint auth `none`, grants `authorization_code` and `refresh_token`, exact redirect URI `https://finance.fawxzzy.com/` (Fitness and Mazer have their own clients with their own exact redirects) |
| It does not create a second account system | A client only decides where a sign-in may return to; the user, identity and session rows are the shared `auth.*` ones, and the Finance tables above key on `auth.users(id)` |

NOT proven by a test (needs a real sign-in): that the same person signing in on each app lands on the same `auth.users` row. The catalog facts above make it structurally true; a human sign-in across apps is the phone/browser check.

## Re-checking live parity
`scripts/db-parity.mjs` (`npm run db:parity`) compares the schema the migrations build with the live schema, and `tests/db/finance-parity.test.ts` runs it inside `npm test`. It never touches a database: the migrated side is built in an in-memory pglite, the live side is the committed, sanitized snapshot `tests/db/fixtures/finance-live-catalog.json`.

What is compared (all of schema `finance`): columns (type, not null, default, identity, generated), constraints (primary, unique, check, foreign key definitions), indexes, RLS flags and table owners, policies (permissive, roles, command, USING, WITH CHECK), table privileges per grantee, triggers, functions (SECURITY DEFINER, owner, ACL), the schema ACL, the number of tables and RLS tables, the foreign keys into `auth.users`, and the fact that `finance` is in the Data API exposed schemas. Any difference is printed and the exit code is 1.

Normalised, and nothing else: the not-null constraint rows (`contype = 'n'`). pglite 0.5.13 is PostgreSQL 18.6, which stores every NOT NULL as a `pg_constraint` row; live is PostgreSQL 17.6 and has none. Not-null is still compared per column. Everything else matched without normalisation, including ACL text, owners and the PG17 `MAINTAIN` privilege letter. Result on 2026-12-30: 0 differences.

How the home session re-captures the live side (read-only; the repo never holds credentials):
1. Run each probe `supabase/probes/01-columns.sql` to `12-row-counts.sql` against the project with the read-only query wrapper and save the output as `<name>.json` in one directory (a bare JSON array or the wrapper's `{ rows: [...] }`, with or without a BOM). Also save the project's PostgREST config read as `postgrest-config.json` (its `db_schema` list says whether `finance` is exposed; a trailing status line is tolerated).
2. `node scripts/db-parity.mjs condense <dir> --out tests/db/fixtures/finance-live-catalog.json --captured-at <iso time> --source "<where it came from>"`. The condenser keeps only schema `finance`, sorts everything, and drops row counts, other schemas' tables and any auth facts, so the committed file holds no data.
3. `npm run db:parity` (or `npm test`): 0 differences, or the exact list. A difference is a finding: either a migration was not applied or live was changed by hand. This repo does not change live; the home session decides.

Probe 12 (row counts) and the auth-shape reads are capture-time context only and never enter the snapshot. `node scripts/db-parity.mjs migrated` prints the migrated catalog and `compare --snapshot <file>` judges another snapshot file.

## Proof map: which test covers which line
| Line | Test |
| --- | --- |
| Every table and column the app reads or writes exists; no required column left unsupplied; each upsert target is backed by a key | `tests/db/finance-app-columns.test.ts` (the app's own repository and row mappers run against a recording fake PostgREST; judged against the migrated and the live catalog) |
| `push_subscriptions`, `reminder_log`, `testers` have no app code (static scan of `src`, `public`, `scripts`, `index.html`, `vite.config.ts`) and exist in the catalog | `finance-app-columns.test.ts` |
| Catalog walk: RLS on every table, a policy for every granted command, every policy exactly `(select auth.uid()) = user_id` for `authenticated`, nothing for `anon` or PUBLIC, `reminder_log` closed, `testers` own row only | `tests/db/finance-catalog-rls.test.ts` |
| Cross-user select, insert, update, delete and re-pointing are refused (behaviour, as real users) | `tests/db/finance-schema.test.ts` (own rows only, cannot insert as another user, cannot update or delete another user's rows, cannot move a row, same-user references) and `tests/db/finance-account.test.ts` (accounts through the app mappers) |
| `user_id` references `auth.users(id) on delete cascade`, owner default `auth.uid()` | `finance-catalog-rls.test.ts` (catalog) and `finance-schema.test.ts` (default behaviour, cascade on user delete) |
| Migrations equal live | `tests/db/finance-parity.test.ts` |
| Each gate fails on a broken input | the mutation sections of the three new test files |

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
