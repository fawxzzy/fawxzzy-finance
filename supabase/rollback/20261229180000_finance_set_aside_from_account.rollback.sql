-- Rollback for the *_finance_set_aside_from_account.sql migration with the same
-- stamp in supabase/migrations/.
--
-- Drops finance.set_asides.from_account_id with its index and foreign key. The
-- values in that column are lost (which account a set-aside moves money out
-- of); every other column and row stays. Nothing outside finance is touched.
--
-- Refuses (and changes nothing) when the column does not exist
-- (FINANCE_FROM_ACCOUNT_MISSING) or when an object other than its own index
-- and foreign key depends on it (FINANCE_FROM_ACCOUNT_DEPENDENTS), so a plain
-- DROP COLUMN can never cascade into something else.

begin;

set local lock_timeout = '3s';

do $guard$
declare
  col smallint;
  other_count integer;
begin
  select a.attnum into col
    from pg_attribute a
   where a.attrelid = to_regclass('finance.set_asides')
     and a.attname = 'from_account_id'
     and not a.attisdropped;

  if col is null then
    raise exception 'FINANCE_FROM_ACCOUNT_MISSING: finance.set_asides.from_account_id does not exist; nothing to roll back';
  end if;

  select count(*) into other_count
    from pg_depend d
   where d.refclassid = 'pg_class'::regclass
     and d.refobjid = 'finance.set_asides'::regclass
     and d.refobjsubid = col
     and d.deptype <> 'i'
     and not (
       d.classid = 'pg_constraint'::regclass
       and d.objid = (select k.oid from pg_constraint k
                       where k.conname = 'set_asides_from_account_fkey'
                         and k.conrelid = 'finance.set_asides'::regclass)
     )
     and not (
       d.classid = 'pg_class'::regclass
       and d.objid = coalesce(to_regclass('finance.set_asides_from_account_idx'), 0::oid)
     );

  if other_count > 0 then
    raise exception 'FINANCE_FROM_ACCOUNT_DEPENDENTS: % other object(s) depend on finance.set_asides.from_account_id', other_count;
  end if;
end;
$guard$;

drop index if exists finance.set_asides_from_account_idx;
alter table finance.set_asides drop constraint if exists set_asides_from_account_fkey;
alter table finance.set_asides drop column from_account_id;

commit;
