select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as secdef, pg_get_userbyid(p.proowner) as owner, p.proacl::text as acl
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'finance' order by 1