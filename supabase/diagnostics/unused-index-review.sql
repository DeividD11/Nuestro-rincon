-- Diagnóstico de solo lectura. No elimina ni modifica índices.
-- Las estadísticas son válidas únicamente desde pg_stat_reset() y dependen de la carga observada.
select
  s.schemaname,
  s.relname as table_name,
  s.indexrelname as index_name,
  s.idx_scan,
  s.idx_tup_read,
  s.idx_tup_fetch,
  pg_size_pretty(pg_relation_size(s.indexrelid)) as index_size,
  pg_get_indexdef(s.indexrelid) as index_definition,
  con.conname as backing_constraint
from pg_stat_user_indexes s
left join pg_index i on i.indexrelid = s.indexrelid
left join pg_constraint con on con.conindid = s.indexrelid
where s.schemaname = 'public'
order by s.idx_scan asc, pg_relation_size(s.indexrelid) desc, s.relname, s.indexrelname;

select stats_reset from pg_stat_database where datname = current_database();
