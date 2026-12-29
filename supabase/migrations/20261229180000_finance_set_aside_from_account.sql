-- Fawxzzy Finance: set_asides.from_account_id (the account a set-aside moves
-- money out of; the app's SetAside.fromAccountId).
--
-- ADDITIVE ONLY, inside schema finance. Adds one nullable column, one
-- same-user foreign key and one index to finance.set_asides. Nothing outside
-- finance is touched; no existing column, constraint, policy or grant changes.
-- Existing rows keep from_account_id null. Table-level grants and RLS policies
-- of finance.set_asides already cover the new column.
--
-- Apply AFTER the *_finance_schema.sql migration. Runs as one transaction and
-- fails closed when schema finance or finance.set_asides is missing, or when
-- the column already exists, so it can never run twice.
--
-- Rollback: the matching *_finance_set_aside_from_account.rollback.sql in
-- supabase/rollback/. (File stamps are not repeated in file text: privacy:check
-- reads a Luhn-valid 14-digit run as a card number.)
-- Proof: tests/db/finance-account.test.ts (pglite scratch database).

begin;

-- Only finance tables are locked here; fail fast rather than queue behind a long transaction.
set local lock_timeout = '3s';

do $preflight$
begin
  if to_regnamespace('finance') is null then
    raise exception 'FINANCE_SCHEMA_MISSING: apply the *_finance_schema.sql migration first';
  end if;

  if to_regclass('finance.set_asides') is null or to_regclass('finance.accounts') is null then
    raise exception 'FINANCE_TABLES_MISSING: finance.set_asides or finance.accounts does not exist';
  end if;

  if exists (
    select 1 from information_schema.columns
     where table_schema = 'finance' and table_name = 'set_asides' and column_name = 'from_account_id'
  ) then
    raise exception 'FINANCE_FROM_ACCOUNT_EXISTS: finance.set_asides.from_account_id already exists';
  end if;
end;
$preflight$;

alter table finance.set_asides add column from_account_id uuid;

-- Same-user reference by construction (accounts carry unique (id, user_id));
-- deleting the source account clears only this column.
alter table finance.set_asides
  add constraint set_asides_from_account_fkey foreign key (from_account_id, user_id)
    references finance.accounts (id, user_id) on delete set null (from_account_id);

create index set_asides_from_account_idx on finance.set_asides (from_account_id, user_id);

comment on column finance.set_asides.from_account_id is
  'Account the set-aside moves money out of (optional); same user as the row.';

commit;
