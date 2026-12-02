<<<<<<< HEAD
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
=======
-- Diagnóstico de solo lectura para la remediación de Nuestro Rincón.
-- Ejecutar en SQL Editor con permisos de lectura adecuados. No modifica nada.
select jsonb_pretty(jsonb_build_object(
  'postgres_version', version(),
  'migrations', (
    select jsonb_build_object(
      'count', count(*),
      'latest', jsonb_agg(jsonb_build_object('version',version,'name',name) order by version desc) filter (where rn <= 4)
    )
    from (
      select version,name,row_number() over(order by version desc) rn
      from supabase_migrations.schema_migrations
    ) m
  ),
  'public_tables', (
    select jsonb_build_object(
      'count',count(*),
      'rls_enabled',count(*) filter(where c.relrowsecurity),
      'rls_disabled',count(*) filter(where not c.relrowsecurity),
      'anon_select',count(*) filter(where has_table_privilege('anon',c.oid,'SELECT')),
      'authenticated_select',count(*) filter(where has_table_privilege('authenticated',c.oid,'SELECT')),
      'service_role_select',count(*) filter(where has_table_privilege('service_role',c.oid,'SELECT'))
    )
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p')
  ),
  'integrity', (
    select jsonb_build_object(
      'foreign_keys',count(*) filter(where contype='f'),
      'unvalidated_foreign_keys',count(*) filter(where contype='f' and not convalidated)
    )
    from pg_catalog.pg_constraint
    where connamespace='public'::regnamespace
  ),
  'disabled_public_triggers', (
    select count(*)
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid=t.tgrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and not t.tgisinternal and t.tgenabled <> 'O'
  ),
  'user_sessions_legacy_policies', (
    select coalesce(jsonb_agg(jsonb_build_object('name',policyname,'roles',roles,'cmd',cmd)), '[]'::jsonb)
    from pg_catalog.pg_policies
    where schemaname='public' and tablename='user_sessions'
  ),
  'storage', (
    select jsonb_build_object(
      'private_media_bucket_public',b.public,
      'file_size_limit_bytes',b.file_size_limit,
      'object_count',count(o.id),
      'objects_older_than_30_days',count(o.id) filter(where o.created_at < now()-interval '30 days')
    )
    from storage.buckets b
    left join storage.objects o on o.bucket_id=b.id
    where b.id='private-media'
    group by b.id,b.public,b.file_size_limit
  ),
  'media_cleanup', (
    select jsonb_build_object(
      'pending',count(*) filter(where status='pending'),
      'processing',count(*) filter(where status='processing'),
      'completed',count(*) filter(where status='completed')
    )
    from public.private_media_cleanup_jobs
  ),
  'schedulers',jsonb_build_object(
    'pg_cron',exists(select 1 from pg_catalog.pg_extension where extname='pg_cron'),
    'pg_net',exists(select 1 from pg_catalog.pg_extension where extname='pg_net')
  ),
  'realtime', (
    select jsonb_build_object(
      'messages_rls_enabled',c.relrowsecurity,
      'anon_select_grant',has_table_privilege('anon',c.oid,'SELECT'),
      'anon_insert_grant',has_table_privilege('anon',c.oid,'INSERT'),
      'authenticated_select_grant',has_table_privilege('authenticated',c.oid,'SELECT'),
      'authenticated_insert_grant',has_table_privilege('authenticated',c.oid,'INSERT'),
      'policy_count',(select count(*) from pg_catalog.pg_policies p where p.schemaname='realtime' and p.tablename='messages')
    )
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='realtime' and c.relname='messages'
  ),
  'rls_event_trigger', (
    select jsonb_build_object('enabled',evtenabled='O','event',evtevent,'tags',evttags)
    from pg_catalog.pg_event_trigger where evtname='ensure_rls'
  ),
  'default_acl', (
    select coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'object_type',d.defaclobjtype,'acl',d.defaclacl)), '[]'::jsonb)
    from pg_catalog.pg_default_acl d
    join pg_catalog.pg_roles r on r.oid=d.defaclrole
    left join pg_catalog.pg_namespace n on n.oid=d.defaclnamespace
    where r.rolname='postgres' and (n.nspname='public' or d.defaclnamespace=0)
  )
))::text as remediation_diagnostic;
>>>>>>> 8baf78c772e55395b1dc9334885d83a50ae102b3
