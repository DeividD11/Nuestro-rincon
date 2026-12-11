begin;
select plan(4);

select ok(
  exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid = 'public.private_media_cleanup_jobs'::regclass
      and c.conname = 'private_media_cleanup_path_ck'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%avatars%'
  ),
  'la cola admite rutas de adjuntos y avatares, no rutas arbitrarias'
);

select ok(
  pg_catalog.to_regprocedure('public.enqueue_stale_private_media_cleanup_jobs(integer,timestamp with time zone)') is not null,
  'existe la RPC interna para descubrir objetos antiguos'
);

select ok(
  not pg_catalog.has_function_privilege('anon', 'public.enqueue_stale_private_media_cleanup_jobs(integer,timestamp with time zone)', 'EXECUTE')
  and not pg_catalog.has_function_privilege('authenticated', 'public.enqueue_stale_private_media_cleanup_jobs(integer,timestamp with time zone)', 'EXECUTE'),
  'la RPC de descubrimiento no es ejecutable por clientes'
);

select ok(
  pg_catalog.has_function_privilege('service_role', 'public.enqueue_stale_private_media_cleanup_jobs(integer,timestamp with time zone)', 'EXECUTE'),
  'solo el worker de servidor conserva EXECUTE en la RPC de descubrimiento'
);

select * from finish();
rollback;
