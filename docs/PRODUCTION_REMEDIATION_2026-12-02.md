# Informe de ejecución en producción — 2 de diciembre de 2026

## Alcance

Por instrucción del usuario, se continuó sin habilitar Supabase Branching. La organización no admite ramas en el plan actual. Se consultó el proyecto remoto antes y después de las migraciones. Las operaciones DDL se probaron primero dentro de transacciones que terminaron en `ROLLBACK`.

## Migraciones aplicadas

| Versión | Nombre | Resultado |
|---|---|---|
| `20261202013312` | `harden_default_privileges_and_rls_fail_closed` | Aplicada y verificada |
| `20261202013439` | `prepare_private_media_cleanup_discovery_and_reference_guards` | Aplicada y verificada |

### Verificación de la migración 20261202013312

- ACL por defecto en `public` para tablas, secuencias y funciones: `anon` y `authenticated` eliminados; `service_role` conservado.
- Las funciones nuevas no reciben `EXECUTE` de `PUBLIC`.
- Tabla de prueba temporal obtuvo `relrowsecurity=true`.
- `anon`/`authenticated` no obtuvieron SELECT/EXECUTE/USAGE; `service_role` sí conservó los permisos de su modelo.
- La transacción de prueba terminó en `ROLLBACK`; tabla y función de prueba no quedaron en el esquema.
- `public.rls_auto_enable()` relanza excepciones; `ensure_rls` sigue habilitado.

### Verificación de la migración 20261202013439

- `enqueue_stale_private_media_cleanup_jobs(integer,timestamptz)` existe y su `EXECUTE` está limitado a `service_role`.
- Los triggers de cartas y versiones quedaron `AFTER`.
- La constraint admite paths válidos de cartas y avatares.
- Se eliminaron dos filas de la cola con estado `pending` que aún apuntaban a contenido referenciado; no se borraron objetos binarios ni cartas.
- Cola final: 0 pending, 0 processing y 4 completed.
- La función de descubrimiento no se ejecutó contra objetos Storage reales.

## Estado de los demás componentes

- Proyecto `ACTIVE_HEALTHY`, PostgreSQL 17.11.
- `auth-api` v11 y `letters-api` v18 siguen ACTIVE; ninguna Edge Function nueva se desplegó.
- `pg_cron` no está instalado y no hay worker diario activo.
- El frontend sigue usando el transporte Realtime actual y el backend actual; no se aplicó el reemplazo por polling.
- No se bajó aún a una hora la vigencia remota de URLs firmadas; hacerlo sin desplegar el frontend/caché coordinados puede dejar imágenes con enlaces caducados.
- No se instalaron extensiones ni índices de búsqueda y no se borraron índices.
- La política heredada de `user_sessions` permanece sin cambios.

## Advisors

Tras las migraciones: sin hallazgos de severidad warning/critical en seguridad ni salud. Persisten 25 avisos informativos RLS-enabled-without-policy (coherentes con el patrón server-only actual) y 22 candidatos de índices no usados. No se eliminaron índices.

## Límites de validación

No están disponibles `psql`, Deno, Supabase CLI ni Docker. No se ejecutaron los tests pgTAP, `deno check`, Edge unit tests ni pruebas E2E de dos cuentas. Branching fue rechazado por el plan. El paquete base sí pasó 450/450 pruebas JavaScript, análisis estático, build de Pages y 24 verificaciones de contraste.

## Siguiente release requerido

Conectar el repositorio GitHub, publicar coordinadamente el frontend y `letters-api` para URLs firmadas de una hora y polling autenticado, desplegar el worker con secreto aleatorio y probarlo manualmente con objetos sintéticos antes del cron. Mantener búsqueda, índices y policy `user_sessions` sin cambios hasta tener evidencia adicional.
