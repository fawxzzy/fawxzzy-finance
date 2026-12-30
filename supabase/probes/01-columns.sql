select c.relname as tbl, a.attnum as ord, a.attname as col, format_type(a.atttypid, a.atttypmod) as typ, a.attnotnull as notnull, pg_get_expr(d.adbin, d.adrelid) as dflt, a.attidentity as ident, a.attgenerated as gen
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where n.nspname = 'finance' and c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped
order by c.relname, a.attnum