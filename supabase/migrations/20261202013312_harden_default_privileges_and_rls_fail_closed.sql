-- Nuestro Rincón: cerrar los privilegios heredados por objetos nuevos y
-- hacer que la activación automática de RLS falle de forma cerrada.
-- Conserva explícitamente los privilegios actuales/declarados para service_role.
begin;

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

-- PostgreSQL concede EXECUTE a PUBLIC por defecto a las funciones nuevas.
-- El REVOKE global es necesario: un REVOKE por esquema no cancela ACL globales.
alter default privileges for role postgres
  revoke execute on functions from public;

alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;

-- El event trigger debe existir; si no, no damos por aplicada una migración
-- que afirma garantizar RLS automático.
do $migration$
begin
  if not exists (
    select 1
    from pg_catalog.pg_event_trigger e
    where e.evtname = 'ensure_rls'
      and e.evtenabled = 'O'
      and e.evtevent = 'ddl_command_end'
      and e.evttags @> array['CREATE TABLE']::text[]
  ) then
    raise exception 'RLS_EVENT_TRIGGER_MISSING_OR_DISABLED';
  end if;
  if pg_catalog.to_regprocedure('public.rls_auto_enable()') is null then
    raise exception 'RLS_AUTO_ENABLE_FUNCTION_MISSING';
  end if;
end;
$migration$;

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  cmd record;
  tbl name;
begin
  for cmd in
    select *
    from pg_catalog.pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name = 'public' then
      select c.relname
        into tbl
      from pg_catalog.pg_class c
      where c.oid = cmd.objid
        and c.relkind in ('r', 'p');

      if tbl is null then
        raise exception 'RLS_AUTO_ENABLE_TARGET_NOT_FOUND: %', cmd.object_identity;
      end if;

      begin
        execute pg_catalog.format(
          'alter table %I.%I enable row level security',
          cmd.schema_name,
          tbl
        );
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception
        when others then
          raise log 'rls_auto_enable: failed to enable RLS on %: %',
            cmd.object_identity, sqlerrm;
          -- No se oculta el error: la sentencia DDL completa debe revertirse.
          raise;
      end;
    else
      raise log 'rls_auto_enable: skip % (schema outside public)', cmd.object_identity;
    end if;
  end loop;
end;
$function$;

commit;
