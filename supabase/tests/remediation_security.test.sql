begin;
select plan(8);

select ok(
  not exists (
    select 1
    from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where d.defaclrole = 'postgres'::regrole
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'r'
      and r.rolname in ('anon', 'authenticated')
  ),
  'los roles anon y authenticated no heredan privilegios de tablas nuevas'
);

select ok(
  not exists (
    select 1
    from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where d.defaclrole = 'postgres'::regrole
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'S'
      and r.rolname in ('anon', 'authenticated')
  ),
  'los roles anon y authenticated no heredan privilegios de secuencias nuevas'
);

select ok(
  not exists (
    select 1
    from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where d.defaclrole = 'postgres'::regrole
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'f'
      and (a.grantee = 0 or r.rolname in ('anon', 'authenticated'))
      and a.privilege_type = 'EXECUTE'
  ),
  'PUBLIC, anon y authenticated no heredan EXECUTE en funciones nuevas'
);


select ok(
  not exists (
    select 1
    from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    where d.defaclrole = 'postgres'::regrole
      and d.defaclobjtype = 'f'
      and d.defaclnamespace is null
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ),
  'PUBLIC no hereda EXECUTE en funciones nuevas creadas por postgres'
);
select ok(
  exists (
    select 1
    from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    join pg_catalog.pg_roles r on r.oid = a.grantee
    where d.defaclrole = 'postgres'::regrole
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'r'
      and r.rolname = 'service_role'
      and a.privilege_type = 'SELECT'
  ),
  'service_role conserva el acceso predeterminado necesario para las Edge Functions'
);

select ok(
  exists (
    select 1 from pg_catalog.pg_event_trigger e
    where e.evtname = 'ensure_rls'
      and e.evtenabled = 'O'
      and e.evtevent = 'ddl_command_end'
  ),
  'el event trigger de RLS permanece activo'
);

create table public.__nr_remediation_rls_smoke_test (id uuid primary key);

select ok(
  (select c.relrowsecurity from pg_catalog.pg_class c
   where c.oid = 'public.__nr_remediation_rls_smoke_test'::regclass),
  'una tabla nueva en public recibe RLS automáticamente'
);

select ok(
  not pg_catalog.has_table_privilege('anon', 'public.__nr_remediation_rls_smoke_test', 'SELECT')
  and not pg_catalog.has_table_privilege('authenticated', 'public.__nr_remediation_rls_smoke_test', 'SELECT'),
  'una tabla nueva no queda expuesta a roles de API'
);

drop table public.__nr_remediation_rls_smoke_test;
select * from finish();
rollback;
