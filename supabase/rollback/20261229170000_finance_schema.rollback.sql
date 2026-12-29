-- Rollback for the *_finance_schema.sql migration with the same stamp in
-- supabase/migrations/.
--
-- DESTROYS ALL FINANCE DATA: drops schema finance and everything inside it.
-- Take and verify a data export before running this against a real project.
--
-- Guarded to that one schema. It refuses (and changes nothing) when:
--   - schema finance does not exist (FINANCE_SCHEMA_MISSING);
--   - any object outside finance depends on an object in finance, for example
--     a view, foreign key, trigger, policy or column default in another schema
--     (FINANCE_ROLLBACK_OUTSIDE_DEPENDENTS). DROP ... CASCADE would otherwise
--     reach out and drop those outside objects too.
-- Unknown dependent kinds count as outside (fail closed). Internal
-- dependencies (deptype 'i': toast tables, row types, a view's own rule) are
-- parts of the object itself and are skipped.

begin;

-- Dropping finance FKs locks auth.users: fail fast instead of blocking sign-ins for other apps.
set local lock_timeout = '3s';

do $guard$
declare
  finance_oid oid := to_regnamespace('finance');
  outside_count integer;
  outside_list text;
begin
  if finance_oid is null then
    raise exception 'FINANCE_SCHEMA_MISSING: schema finance does not exist; nothing to roll back';
  end if;

  with finance_objects (cls, obj) as (
    select 'pg_namespace'::regclass::oid, finance_oid
    union all
    select 'pg_class'::regclass::oid, c.oid from pg_class c where c.relnamespace = finance_oid
    union all
    select 'pg_proc'::regclass::oid, p.oid from pg_proc p where p.pronamespace = finance_oid
    union all
    select 'pg_type'::regclass::oid, t.oid from pg_type t where t.typnamespace = finance_oid
  ),
  dependents as (
    select distinct d.classid, d.objid, d.objsubid
      from pg_depend d
      join finance_objects f on d.refclassid = f.cls and d.refobjid = f.obj
     where d.deptype <> 'i'
  ),
  located as (
    select
      pg_describe_object(dep.classid, dep.objid, dep.objsubid) as what,
      case dep.classid
        when 'pg_class'::regclass::oid then
          (select c.relnamespace from pg_class c where c.oid = dep.objid)
        when 'pg_proc'::regclass::oid then
          (select p.pronamespace from pg_proc p where p.oid = dep.objid)
        when 'pg_type'::regclass::oid then
          (select t.typnamespace from pg_type t where t.oid = dep.objid)
        when 'pg_constraint'::regclass::oid then
          (select k.connamespace from pg_constraint k where k.oid = dep.objid)
        when 'pg_rewrite'::regclass::oid then
          (select c.relnamespace from pg_rewrite r join pg_class c on c.oid = r.ev_class where r.oid = dep.objid)
        when 'pg_trigger'::regclass::oid then
          (select c.relnamespace from pg_trigger g join pg_class c on c.oid = g.tgrelid where g.oid = dep.objid)
        when 'pg_attrdef'::regclass::oid then
          (select c.relnamespace from pg_attrdef a join pg_class c on c.oid = a.adrelid where a.oid = dep.objid)
        when 'pg_policy'::regclass::oid then
          (select c.relnamespace from pg_policy p join pg_class c on c.oid = p.polrelid where p.oid = dep.objid)
      end as nsp
    from dependents dep
  )
  select count(*), string_agg(what, '; ' order by what)
    into outside_count, outside_list
    from located
   where nsp is distinct from finance_oid;

  if outside_count > 0 then
    raise exception 'FINANCE_ROLLBACK_OUTSIDE_DEPENDENTS: % object(s) outside schema finance depend on it: %',
      outside_count, outside_list;
  end if;
end;
$guard$;

drop schema finance cascade;

commit;
