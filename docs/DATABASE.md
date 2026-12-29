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

## Applying (home session only)
Workers never connect to the live database. The home session applies this after review:
1. Approve the exact migration file by sha256 and take a read-only preimage (`finance` must not exist). Preflight: `select current_setting('server_version_num')::int >= 150000` must return true (`on delete set null (column)` needs Postgres 15 or later).
2. Apply the file as written, with the Supabase SQL editor, psql, or the Management API query endpoint. Do NOT use `supabase db push` or MCP `apply_migration`: Mazer and Fitness share this Supabase project and their migration folders do not contain this version, so a push would see a history mismatch. These paths write no `supabase_migrations.schema_migrations` row; that is deliberate, and the file's sha256 plus the read-back below are the record. The file contains its own `begin; ... commit;`; if a runner wraps each file in a transaction, use a path that does not, so the explicit block is the only one. It sets `lock_timeout = '3s'` (transaction-local): the foreign keys to `auth.users` take SHARE ROW EXCLUSIVE, and it fails fast instead of blocking sign-ins for the other apps. If it fails on the lock, retry later.
3. Add `finance` to the Data API exposed schemas (project API settings). That is a project setting, not part of the migration. Until then PostgREST cannot see the schema.
4. Read back: the server version preflight above, the privilege matrix and policy counts above (the queries in `tests/db/finance-schema.test.ts` work as-is).

## Rollback
`supabase/rollback/*_finance_schema.rollback.sql` drops schema `finance` with everything in it. It destroys all finance data: export first. It refuses and changes nothing when `finance` does not exist (`FINANCE_SCHEMA_MISSING`) or when any object outside `finance` (view, foreign key, trigger, policy, column default) depends on something inside it (`FINANCE_ROLLBACK_OUTSIDE_DEPENDENTS`, with the list), so `drop ... cascade` can never reach outside the schema. It also sets a transaction-local `lock_timeout = '3s'`.

Runbook, in order:
1. Remove `finance` from the Data API exposed schemas (project API settings) first, so PostgREST stops serving the schema before it is dropped.
2. Run the rollback SQL (SQL editor, psql or Management API query endpoint; same rule as applying).
3. Verify the other apps' APIs (Mazer, Fitness, portal sign-in and a read) still work.

## Scratch test stand-ins
The pglite test stubs what Supabase provides: roles `anon`, `authenticated`, `service_role` (BYPASSRLS), schema `auth` with `auth.users (id)` and `auth.uid()` reading `request.jwt.claim.sub`. Real Supabase `auth.uid()` also reads `request.jwt.claims`; the policies only depend on it returning the caller's id.
