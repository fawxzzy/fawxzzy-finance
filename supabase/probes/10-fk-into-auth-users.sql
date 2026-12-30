select n.nspname as schema_name, c.relname as tbl, con.conname, pg_get_constraintdef(con.oid) as def
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_class r on r.oid = con.confrelid
join pg_namespace rn on rn.oid = r.relnamespace
where con.contype = 'f' and rn.nspname = 'auth' and r.relname = 'users' and n.nspname not in ('auth','storage','realtime','supabase_functions','vault','extensions','graphql','graphql_public','pgsodium')
order by 1, 2, 3