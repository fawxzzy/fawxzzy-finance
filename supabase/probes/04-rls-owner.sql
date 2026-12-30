select c.relname as tbl, c.relkind, c.relrowsecurity as rls_on, c.relforcerowsecurity as rls_forced, pg_get_userbyid(c.relowner) as owner
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'finance' and c.relkind in ('r','p','v','m','S')
order by c.relname