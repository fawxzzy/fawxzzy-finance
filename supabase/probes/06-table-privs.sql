select c.relname as tbl, case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end as grantee, x.privilege_type as priv
from pg_class c join pg_namespace n on n.oid = c.relnamespace, aclexplode(c.relacl) x
where n.nspname = 'finance' and c.relkind in ('r','p')
order by 1, 2, 3