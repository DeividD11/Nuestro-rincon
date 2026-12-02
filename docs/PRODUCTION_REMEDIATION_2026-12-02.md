# Informe de ejecución en producción — 2 de diciembre de 2026

## Alcance

Se continuó sin habilitar Supabase Branching. La creación de la rama de Supabase fue rechazada por el plan actual. Las migraciones se aplicaron directamente a producción después de ensayos SQL transaccionales que terminaron en ROLLBACK.

## Migraciones aplicadas y verificadas

| Versión UTC | Nombre | Resultado |
|---|---|---|
| 20261202013312 | harden_default_privileges_and_rls_fail_closed | Aplicada y verificada |
| 20261202013439 | prepare_private_media_cleanup_discovery_and_reference_guards | Aplicada y verificada |

### Privilegios por defecto y RLS

- En el esquema public, las tablas y secuencias nuevas ya no conceden por defecto privilegios a anon ni authenticated.
- Las funciones nuevas ya no reciben EXECUTE de PUBLIC; anon y authenticated tampoco lo heredan para funciones nuevas en public.
- service_role conserva los permisos declarados para el modelo de backend.
- public.rls_auto_enable() vuelve a lanzar la excepción si falla la activación de RLS. El event trigger ensure_rls sigue habilitado.
- Se creó temporalmente una tabla, secuencia y función de prueba en una transacción; se verificaron permisos y relrowsecurity y se hizo ROLLBACK. No quedó ningún objeto de prueba.

### Cola de medios privados

- Se amplió la constraint para admitir paths de imágenes de cartas y avatares.
- Se actualizó la reclamación de jobs para volver a comprobar referencias en letters.body, letter_versions.body_snapshot y user_profiles.avatar_path.
- Los triggers de cartas y versiones son AFTER.
- La función de descubrimiento está limitada a service_role y solo considera objetos del bucket privado con más de 30 días, formato esperado y sin referencias.
- Se retiraron dos marcadores pending que aún apuntaban a contenido referenciado; no se borraron cartas ni objetos Storage.
- Inventario consultado: 13 objetos (10 rutas de cartas y 3 avatares), ninguno con más de 30 días. En una transacción revertida, simulando una antigüedad de 31 días, la función detectó 8 rutas sin referencia. El ROLLBACK dejó la cola igual: 0 pending, 0 processing y 4 completed. No se borró ningún objeto.

## Estado del resto del release

- Proyecto ACTIVE_HEALTHY, PostgreSQL 17.11.
- auth-api v11 y letters-api v18 siguen activas; no se desplegaron Edge Functions durante esta ejecución.
- pg_cron no está instalado y el worker diario no está activo.
- El proyecto remoto continúa con Broadcast Realtime y URLs firmadas de hasta 24 horas. El paquete local propone polling autenticado y firmas de una hora, pero esas modificaciones de frontend y Edge Functions aún no se han desplegado.
- No se instalaron extensiones ni índices nuevos; no se eliminó ningún índice.
- La política heredada de user_sessions se conserva hasta confirmar si tiene consumidores externos.

## Advisors

Tras las migraciones no hubo hallazgos nuevos de severidad warning/critical en seguridad ni salud. Persisten 25 avisos INFO de RLS habilitado sin política y 22 avisos INFO de índices no usados. No se cambiaron políticas ni se borraron índices.

## Validación pendiente

El paquete local pasó 450/450 pruebas JavaScript, análisis estático, build de Pages y 24 verificaciones de contraste. No se ejecutaron pgTAP, deno check, Edge unit tests ni pruebas E2E con dos cuentas, porque el entorno no tiene psql, Deno, Supabase CLI ni Docker. La validación dinámica de esos componentes sigue pendiente.

## Próximo paso

Este commit solo registra las migraciones ya aplicadas y aporta un diagnóstico de solo lectura. No despliega Edge Functions, no habilita el worker ni modifica frontend. El cambio de URLs firmadas y el reemplazo de Broadcast deben publicarse como release coordinado; el worker requiere secretos y prueba sintética antes de programar su ejecución diaria.
