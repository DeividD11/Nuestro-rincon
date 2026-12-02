-- Preparación de detección y cola para adjuntos y avatares huérfanos.
-- Solo se encolan objetos privados de más de 30 días que no estén referenciados.
-- La ejecución programada y el worker HTTP se activan por separado después de
-- configurar secretos y probar objetos sintéticos. La eliminación binaria usa Storage API.
begin;

alter table public.private_media_cleanup_jobs
  drop constraint if exists private_media_cleanup_path_ck;

alter table public.private_media_cleanup_jobs
  add constraint private_media_cleanup_path_ck check (
    object_path ~* '^(letters/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}|[0-9a-f-]{36}/avatars/[0-9a-f-]{36})\.(jpg|jpeg|png|webp)$'
  );

create or replace function public.enqueue_stale_private_media_cleanup_jobs(
  p_limit integer default 500,
  p_now timestamptz default clock_timestamp()
)
returns integer
language plpgsql
security invoker
set search_path to 'pg_catalog', 'public', 'storage'
as $function$
declare
  v_inserted integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 or p_now is null then
    raise exception 'MEDIA_CLEANUP_DISCOVERY_INPUT_INVALID';
  end if;

  with candidates as (
    select o.name as object_path
    from storage.objects o
    where o.bucket_id = 'private-media'
      and o.created_at < p_now - interval '30 days'
      and (
        o.name ~* '^letters/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
        or o.name ~* '^[0-9a-f-]{36}/avatars/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
      )
      and not exists (
        select 1
        from public.private_media_cleanup_jobs j
        where j.object_path = o.name
      )
      and not exists (
        select 1
        from public.letters l
        where pg_catalog.strpos(coalesce(l.body, ''), o.name) > 0
      )
      and not exists (
        select 1
        from public.letter_versions v
        where pg_catalog.strpos(coalesce(v.body_snapshot, ''), o.name) > 0
      )
      and not exists (
        select 1
        from public.user_profiles p
        where p.avatar_path = o.name
      )
    order by o.created_at asc, o.name asc
    limit p_limit
  ), inserted as (
    insert into public.private_media_cleanup_jobs(object_path)
    select c.object_path
    from candidates c
    on conflict (object_path) do nothing
    returning 1
  )
  select count(*)::integer into v_inserted from inserted;

  return v_inserted;
end;
$function$;

create or replace function public.claim_private_media_cleanup_jobs(
  p_limit integer default 20,
  p_now timestamptz default clock_timestamp()
)
returns table(id uuid, object_path text, attempts integer)
language plpgsql
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'MEDIA_CLEANUP_LIMIT_INVALID';
  end if;

  return query
  with candidates as (
    select j.id
    from public.private_media_cleanup_jobs j
    where (
      (j.status = 'pending' and j.next_attempt_at <= p_now)
      or (j.status = 'processing' and j.locked_at < p_now - interval '10 minutes')
    )
    and not exists (
      select 1 from public.letters l
      where pg_catalog.strpos(coalesce(l.body, ''), j.object_path) > 0
    )
    and not exists (
      select 1 from public.letter_versions v
      where pg_catalog.strpos(coalesce(v.body_snapshot, ''), j.object_path) > 0
    )
    and not exists (
      select 1 from public.user_profiles p
      where p.avatar_path = j.object_path
    )
    order by j.next_attempt_at, j.created_at
    for update skip locked
    limit p_limit
  )
  update public.private_media_cleanup_jobs j
     set status = 'processing',
         attempts = j.attempts + 1,
         locked_at = p_now,
         updated_at = p_now
    from candidates c
   where j.id = c.id
  returning j.id, j.object_path, j.attempts;
end;
$function$;


-- Reemplaza los triggers heredados: solo encola una ruta cuando desapareció
-- su última referencia. Se ejecutan AFTER para ver el nuevo estado transaccional.
create or replace function public.capture_letter_media_cleanup_from_letter()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_path text;
begin
  for v_path in
    select captures[1]
    from pg_catalog.regexp_matches(
      coalesce(old.body, ''),
      $pattern$data-image-path[[:space:]]*=[[:space:]]*["'](letters/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp))["']$pattern$,
      'gi'
    ) as regex_result(captures)
  loop
    if not exists (
      select 1 from public.letters l
      where pg_catalog.strpos(coalesce(l.body, ''), v_path) > 0
    ) and not exists (
      select 1 from public.letter_versions v
      where pg_catalog.strpos(coalesce(v.body_snapshot, ''), v_path) > 0
    ) then
      perform public.enqueue_private_media_cleanup_from_html(
        '<img data-image-path="' || v_path || '">'
      );
    end if;
  end loop;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

create or replace function public.capture_letter_media_cleanup_from_version()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_path text;
begin
  for v_path in
    select captures[1]
    from pg_catalog.regexp_matches(
      coalesce(old.body_snapshot, ''),
      $pattern$data-image-path[[:space:]]*=[[:space:]]*["'](letters/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp))["']$pattern$,
      'gi'
    ) as regex_result(captures)
  loop
    if not exists (
      select 1 from public.letters l
      where pg_catalog.strpos(coalesce(l.body, ''), v_path) > 0
    ) and not exists (
      select 1 from public.letter_versions v
      where pg_catalog.strpos(coalesce(v.body_snapshot, ''), v_path) > 0
    ) then
      perform public.enqueue_private_media_cleanup_from_html(
        '<img data-image-path="' || v_path || '">'
      );
    end if;
  end loop;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

-- Una versión anterior de los triggers podía dejar en la cola una ruta que
-- seguía viva en un snapshot. Se quita únicamente el marcador de cola pendiente;
-- no se borra ningún objeto Storage ni ningún registro de carta.
delete from public.private_media_cleanup_jobs j
where j.status = 'pending'
  and (
    exists (select 1 from public.letters l
            where pg_catalog.strpos(coalesce(l.body, ''), j.object_path) > 0)
    or exists (select 1 from public.letter_versions v
               where pg_catalog.strpos(coalesce(v.body_snapshot, ''), j.object_path) > 0)
    or exists (select 1 from public.user_profiles p where p.avatar_path = j.object_path)
  );

drop trigger if exists letters_capture_media_cleanup_update on public.letters;
create trigger letters_capture_media_cleanup_update
after update of body on public.letters
for each row when (old.body is distinct from new.body)
execute function public.capture_letter_media_cleanup_from_letter();

drop trigger if exists letters_capture_media_cleanup_delete on public.letters;
create trigger letters_capture_media_cleanup_delete
after delete on public.letters
for each row
execute function public.capture_letter_media_cleanup_from_letter();

drop trigger if exists letter_versions_capture_media_cleanup_update on public.letter_versions;
create trigger letter_versions_capture_media_cleanup_update
after update of body_snapshot on public.letter_versions
for each row when (old.body_snapshot is distinct from new.body_snapshot)
execute function public.capture_letter_media_cleanup_from_version();

drop trigger if exists letter_versions_capture_media_cleanup_delete on public.letter_versions;
create trigger letter_versions_capture_media_cleanup_delete
after delete on public.letter_versions
for each row
execute function public.capture_letter_media_cleanup_from_version();

revoke all on function public.enqueue_stale_private_media_cleanup_jobs(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.capture_letter_media_cleanup_from_letter() from public, anon, authenticated;
revoke all on function public.capture_letter_media_cleanup_from_version() from public, anon, authenticated;
grant execute on function public.enqueue_stale_private_media_cleanup_jobs(integer, timestamptz) to service_role;
revoke all on function public.claim_private_media_cleanup_jobs(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_private_media_cleanup_jobs(integer, timestamptz) to service_role;

commit;
