select n.nspname as schema_name, count(*) filter (where c.relkind in ('r','p')) as tables, count(*) filter (where c.relkind in ('r','p') and c.relrowsecurity) as rls_tables
from pg_namespace n left join pg_class c on c.relnamespace = n.oid
where n.nspname not like 'pg_%' and n.nspname <> 'information_schema'
group by 1 order by 1