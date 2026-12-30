select c.relname as tbl, con.conname, con.contype, pg_get_constraintdef(con.oid) as def
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'finance'
order by c.relname, con.contype, con.conname