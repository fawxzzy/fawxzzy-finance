-- Fawxzzy Finance: the `finance` schema (tables, row level security, grants).
--
-- ADDITIVE ONLY. Creates schema finance and objects inside it. Nothing outside
-- finance is altered, dropped or granted; auth.users is only referenced by
-- foreign keys and auth.uid() is only called. Runs as one transaction and
-- fails closed if schema finance already exists, so it can never run twice.
--
-- Access contract (docs/DATABASE.md is the long form):
--   anon           nothing (no schema usage, no table privileges).
--   authenticated  schema usage; select/insert/update/delete on owner tables,
--                  narrowed to its own rows by RLS policies keyed on
--                  (select auth.uid()) = user_id; select on testers (own row);
--                  nothing on reminder_log.
--   service_role   schema usage; all privileges on every table. It passes RLS
--                  by its BYPASSRLS role attribute (Supabase default); no
--                  policy names it. RLS is enabled, not forced.
--   PUBLIC         nothing.
--
-- Cross-user references are impossible by construction: parents carry
-- unique (id, user_id) and children reference (x_id, user_id), so a row can
-- only point at a row of the same user. Optional references use
-- ON DELETE SET NULL (x_id) so only the reference column is cleared.
--
-- Rollback: the matching *_finance_schema.rollback.sql in supabase/rollback/.
-- (File stamps are not repeated in file text: privacy:check reads a Luhn-valid
-- 14-digit run as a card number.)
-- Proof: tests/db/finance-schema.test.ts (pglite scratch database).

begin;

-- FKs to auth.users take SHARE ROW EXCLUSIVE: fail fast instead of blocking sign-ins for other apps.
set local lock_timeout = '3s';

do $preflight$
begin
  if to_regnamespace('finance') is not null then
    raise exception 'FINANCE_SCHEMA_EXISTS: schema finance already exists; this migration only creates it';
  end if;

  if to_regclass('auth.users') is null then
    raise exception 'FINANCE_AUTH_USERS_MISSING';
  end if;

  if to_regprocedure('auth.uid()') is null then
    raise exception 'FINANCE_AUTH_UID_MISSING';
  end if;

  if (select count(*) from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) <> 3 then
    raise exception 'FINANCE_API_ROLES_MISSING';
  end if;
end;
$preflight$;

create schema finance;

comment on schema finance is
  'Fawxzzy Finance app data. Owner rows via RLS for authenticated; service_role for server jobs; anon has no access.';

-- ---------------------------------------------------------------------------
-- updated_at trigger function (security invoker, empty search_path)
-- ---------------------------------------------------------------------------

create function finance.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function finance.touch_updated_at() is
  'BEFORE UPDATE trigger: sets updated_at to the transaction time. Not callable directly.';

-- ---------------------------------------------------------------------------
-- Tables
-- Money is bigint cents. Amount cap: 100000000000 cents per value.
-- ---------------------------------------------------------------------------

create table finance.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 60),
  type text not null check (type in ('checking', 'savings', 'credit_card', 'loan', 'cash')),
  last4 text check (last4 ~ '^[0-9]{1,4}$'),
  balance_cents bigint check (balance_cents between -100000000000 and 100000000000),
  balance_as_of date,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_id_user_id_key unique (id, user_id)
);

comment on column finance.accounts.last4 is
  'At most the last 4 digits. Never a full number; the check rejects 5+ digits and non-digits.';

create table finance.paychecks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  amount_cents bigint not null check (amount_cents between 0 and 100000000000),
  schedule jsonb not null check (jsonb_typeof(schedule) = 'object' and octet_length(schedule::text) <= 4000),
  deposit_account_id uuid,
  holiday_rule text not null default 'before' check (holiday_rule in ('before', 'after')),
  is_primary boolean not null default false,
  split jsonb check (jsonb_typeof(split) in ('object', 'array') and octet_length(split::text) <= 4000),
  icon text check (char_length(icon) <= 64),
  color text check (char_length(color) <= 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint paychecks_id_user_id_key unique (id, user_id),
  constraint paychecks_deposit_account_fkey foreign key (deposit_account_id, user_id)
    references finance.accounts (id, user_id) on delete set null (deposit_account_id)
);

create table finance.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  amount_cents bigint not null check (amount_cents between 0 and 100000000000),
  bill_type text not null check (bill_type in ('fixed', 'fixed_term', 'variable', 'payoff', 'one_time')),
  schedule jsonb not null check (jsonb_typeof(schedule) = 'object' and octet_length(schedule::text) <= 4000),
  paid_from_account_id uuid,
  pays_account_id uuid,
  icon text check (char_length(icon) <= 64),
  color text check (char_length(color) <= 32),
  category text check (char_length(category) between 1 and 60),
  notes text check (char_length(notes) <= 2000),
  date_is_estimate boolean not null default false,
  auto_mark_paid boolean not null default false,
  save_for_it boolean not null default false,
  balance_cents bigint check (balance_cents between -100000000000 and 100000000000),
  balance_as_of date,
  apr_bps integer check (apr_bps between 0 and 100000),
  paused_at timestamptz,
  paused_reason text check (char_length(paused_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bills_paid_from_account_fkey foreign key (paid_from_account_id, user_id)
    references finance.accounts (id, user_id) on delete set null (paid_from_account_id),
  constraint bills_pays_account_fkey foreign key (pays_account_id, user_id)
    references finance.accounts (id, user_id) on delete set null (pays_account_id)
);

-- to_account_id is required, so its foreign key keeps the default NO ACTION:
-- an in-use target cannot be deleted (archive it instead). A user delete
-- still cascades because both rows go in the same statement.
create table finance.set_asides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  amount_cents bigint not null check (amount_cents between 0 and 100000000000),
  to_account_id uuid not null,
  from_paycheck_id uuid,
  enabled boolean not null default true,
  icon text check (char_length(icon) <= 64),
  color text check (char_length(color) <= 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint set_asides_to_account_fkey foreign key (to_account_id, user_id)
    references finance.accounts (id, user_id),
  constraint set_asides_from_paycheck_fkey foreign key (from_paycheck_id, user_id)
    references finance.paychecks (id, user_id) on delete set null (from_paycheck_id)
);

-- template_id points at a bill, paycheck or set-aside depending on kind, so it
-- has no foreign key; identity is (user_id, kind, template_id, scheduled_date).
create table finance.occurrence_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bill', 'paycheck', 'setaside')),
  template_id uuid not null,
  scheduled_date date not null,
  status text check (status in ('paid', 'skipped', 'received')),
  actual_amount_cents bigint check (actual_amount_cents between 0 and 100000000000),
  actual_date date,
  override_amount_cents bigint check (override_amount_cents between 0 and 100000000000),
  override_date date,
  note text check (char_length(note) <= 500),
  manual boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint occurrence_records_identity_key unique (user_id, kind, template_id, scheduled_date)
);

create table finance.spend_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  logged_on date not null,
  amount_cents bigint not null check (amount_cents between 0 and 100000000000),
  category text check (char_length(category) between 1 and 60),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table finance.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 16000),
  updated_at timestamptz not null default now()
);

create table finance.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 9 and 2048 and endpoint like 'https://%'),
  p256dh text not null check (char_length(p256dh) between 1 and 256),
  auth_secret text not null check (char_length(auth_secret) between 1 and 256),
  user_agent text check (char_length(user_agent) <= 512),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);

-- Server-only: written by the reminder job (service_role). No client access.
create table finance.reminder_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  sent_at timestamptz not null default now(),
  primary key (user_id, dedupe_key)
);

-- Test-mode gate. A user may read only their own row; only service_role writes.
create table finance.testers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (char_length(note) <= 200),
  added_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

create trigger accounts_touch_updated_at before update on finance.accounts
  for each row execute function finance.touch_updated_at();
create trigger paychecks_touch_updated_at before update on finance.paychecks
  for each row execute function finance.touch_updated_at();
create trigger bills_touch_updated_at before update on finance.bills
  for each row execute function finance.touch_updated_at();
create trigger set_asides_touch_updated_at before update on finance.set_asides
  for each row execute function finance.touch_updated_at();
create trigger occurrence_records_touch_updated_at before update on finance.occurrence_records
  for each row execute function finance.touch_updated_at();
create trigger spend_logs_touch_updated_at before update on finance.spend_logs
  for each row execute function finance.touch_updated_at();
create trigger settings_touch_updated_at before update on finance.settings
  for each row execute function finance.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Indexes: every foreign key by its leading columns, plus (user_id, date)
-- for range queries. Primary keys and unique keys that already lead with
-- the foreign key columns are not repeated.
-- ---------------------------------------------------------------------------

create index accounts_user_id_sort_order_idx on finance.accounts (user_id, sort_order);
create index paychecks_user_id_idx on finance.paychecks (user_id);
create index paychecks_deposit_account_idx on finance.paychecks (deposit_account_id, user_id);
create index bills_user_id_idx on finance.bills (user_id);
create index bills_paid_from_account_idx on finance.bills (paid_from_account_id, user_id);
create index bills_pays_account_idx on finance.bills (pays_account_id, user_id);
create index set_asides_user_id_idx on finance.set_asides (user_id);
create index set_asides_to_account_idx on finance.set_asides (to_account_id, user_id);
create index set_asides_from_paycheck_idx on finance.set_asides (from_paycheck_id, user_id);
create index occurrence_records_user_id_scheduled_date_idx on finance.occurrence_records (user_id, scheduled_date);
create index spend_logs_user_id_logged_on_idx on finance.spend_logs (user_id, logged_on);
create index push_subscriptions_user_id_idx on finance.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- Row level security (enabled on every table; not forced)
-- ---------------------------------------------------------------------------

alter table finance.accounts enable row level security;
alter table finance.paychecks enable row level security;
alter table finance.bills enable row level security;
alter table finance.set_asides enable row level security;
alter table finance.occurrence_records enable row level security;
alter table finance.spend_logs enable row level security;
alter table finance.settings enable row level security;
alter table finance.push_subscriptions enable row level security;
alter table finance.reminder_log enable row level security;
alter table finance.testers enable row level security;

create policy accounts_select_own on finance.accounts for select to authenticated
  using ((select auth.uid()) = user_id);
create policy accounts_insert_own on finance.accounts for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy accounts_update_own on finance.accounts for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy accounts_delete_own on finance.accounts for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy paychecks_select_own on finance.paychecks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy paychecks_insert_own on finance.paychecks for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy paychecks_update_own on finance.paychecks for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy paychecks_delete_own on finance.paychecks for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy bills_select_own on finance.bills for select to authenticated
  using ((select auth.uid()) = user_id);
create policy bills_insert_own on finance.bills for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy bills_update_own on finance.bills for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy bills_delete_own on finance.bills for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy set_asides_select_own on finance.set_asides for select to authenticated
  using ((select auth.uid()) = user_id);
create policy set_asides_insert_own on finance.set_asides for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy set_asides_update_own on finance.set_asides for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy set_asides_delete_own on finance.set_asides for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy occurrence_records_select_own on finance.occurrence_records for select to authenticated
  using ((select auth.uid()) = user_id);
create policy occurrence_records_insert_own on finance.occurrence_records for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy occurrence_records_update_own on finance.occurrence_records for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy occurrence_records_delete_own on finance.occurrence_records for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy spend_logs_select_own on finance.spend_logs for select to authenticated
  using ((select auth.uid()) = user_id);
create policy spend_logs_insert_own on finance.spend_logs for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy spend_logs_update_own on finance.spend_logs for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy spend_logs_delete_own on finance.spend_logs for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy settings_select_own on finance.settings for select to authenticated
  using ((select auth.uid()) = user_id);
create policy settings_insert_own on finance.settings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy settings_update_own on finance.settings for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy settings_delete_own on finance.settings for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy push_subscriptions_select_own on finance.push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
create policy push_subscriptions_insert_own on finance.push_subscriptions for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy push_subscriptions_update_own on finance.push_subscriptions for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy push_subscriptions_delete_own on finance.push_subscriptions for delete to authenticated
  using ((select auth.uid()) = user_id);

-- reminder_log: no policy (service_role only).
create policy testers_select_own on finance.testers for select to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Privileges. Start from nothing inside finance (this also neutralises any
-- provider default privileges), then grant the exact matrix above.
-- ---------------------------------------------------------------------------

revoke all on schema finance from public, anon, authenticated, service_role;
revoke all on all tables in schema finance from public, anon, authenticated, service_role;
revoke all on function finance.touch_updated_at() from public, anon, authenticated, service_role;

grant usage on schema finance to authenticated, service_role;

grant select, insert, update, delete on table
  finance.accounts,
  finance.paychecks,
  finance.bills,
  finance.set_asides,
  finance.occurrence_records,
  finance.spend_logs,
  finance.settings,
  finance.push_subscriptions
to authenticated;

grant select on table finance.testers to authenticated;

grant all privileges on table
  finance.accounts,
  finance.paychecks,
  finance.bills,
  finance.set_asides,
  finance.occurrence_records,
  finance.spend_logs,
  finance.settings,
  finance.push_subscriptions,
  finance.reminder_log,
  finance.testers
to service_role;

commit;
