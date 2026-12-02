-- Verificación de solo lectura para el estado de remediación de 2026-12-02.
-- No modifica datos, ACL, esquema ni objetos Storage.
select jsonb_build_object(
  'project_postgres', version(),
  'public_default_acl', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'schema', n.nspname,
      'object_type', d.defaclobjtype,
      'acl', d.defaclacl
    ) order by d.defaclobjtype), '[]'::jsonb)
    from pg_catalog.pg_default_acl d
    join pg_catalog.pg_roles r on r.oid=d.defaclrole
    join pg_catalog.pg_namespace n on n.oid=d.defaclnamespace
    where r.rolname='postgres' and n.nspname='public'
  ),
  'rls_event_trigger_enabled', exists (
    select 1 from pg_catalog.pg_event_trigger
    where evtname='ensure_rls' and evtenabled='O'
  ),
  'rls_function_fail_closed', position('raise;' in pg_get_functiondef('public.rls_auto_enable()'::regprocedure)) > 0,
  'cleanup_queue', (
    select jsonb_build_object(
      'pending', count(*) filter (where status='pending'),
      'processing', count(*) filter (where status='processing'),
      'completed', count(*) filter (where status='completed')
    ) from public.private_media_cleanup_jobs
  ),
  'cleanup_discovery_exists', to_regprocedure('public.enqueue_stale_private_media_cleanup_jobs(integer,timestamp with time zone)') is not null,
  'pg_cron_installed', exists(select 1 from pg_catalog.pg_extension where extname='pg_cron'),
  'latest_migrations', (
    select coalesce(jsonb_agg(jsonb_build_object('version', version, 'name', name) order by version desc), '[]'::jsonb)
    from (select version, name from supabase_migrations.schema_migrations order by version desc limit 4) m
  )
)::text as remediation_state;
