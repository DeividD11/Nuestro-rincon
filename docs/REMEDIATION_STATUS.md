<<<<<<< HEAD
# Registro de remediación — 2 de diciembre de 2026

**Versión documental:** 1.1  
**Corte de referencia:** 2 de diciembre de 2026 UTC / 1 de diciembre de 2026 America/Bogota

Este documento organiza la evidencia por tema; **no es una segunda fuente del estado remoto**. Las funciones desplegadas, las versiones, el ledger y la clasificación entre activo, incluido, candidato local o pendiente se consultan únicamente en [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md). Los recuentos de archivos SQL están en [`MIGRATION_RECONCILIATION_2026-12.md`](MIGRATION_RECONCILIATION_2026-12.md), y los resultados de una ejecución de pruebas se encuentran en el informe fechado que corresponda.

## Evidencia y procedimientos

| Tema | Evidencia / procedimiento |
|---|---|
| Privilegios por defecto y RLS | [`PRODUCTION_REMEDIATION_2026-12-02.md`](PRODUCTION_REMEDIATION_2026-12-02.md) registra la intervención y las comprobaciones transaccionales. |
| Historial SQL | [`MIGRATION_RECONCILIATION_2026-12.md`](MIGRATION_RECONCILIATION_2026-12.md) documenta los archivos locales; el estado comparativo remoto se lee en el baseline. |
| Limpieza de medios privados | [`PRIVATE_MEDIA_CLEANUP.md`](PRIVATE_MEDIA_CLEANUP.md) describe worker, secretos, pruebas sintéticas y condiciones previas. |
| Transporte de notificaciones | [`REALTIME_AUTH_BRIDGE.md`](REALTIME_AUTH_BRIDGE.md) describe la implementación local y el release coordinado. |
| Web Push | [`PUSH_NOTIFICATIONS_ROADMAP.md`](PUSH_NOTIFICATIONS_ROADMAP.md) contiene la arquitectura, consentimiento, secretos y pruebas aisladas. |
| Búsqueda | [`LETTER_SEARCH_PERFORMANCE.md`](LETTER_SEARCH_PERFORMANCE.md) define mediciones `EXPLAIN (ANALYZE, BUFFERS)` y criterios antes de crear índices. |
| Seguridad | [`SECURITY_TESTING.md`](SECURITY_TESTING.md) limita pruebas destructivas a proyectos desechables. |
| Publicación | [`SYNC_RELEASE_RUNBOOK.md`](SYNC_RELEASE_RUNBOOK.md) define comprobaciones, orden y confirmación de producción. |

## Restricciones

No ejecutar `db push`, `db reset --linked` ni `migration repair` masivo. No desplegar cambios de API, transporte o vigencia de URL de forma parcial cuando el contrato depende del frontend. No activar trabajos de limpieza sin pruebas sintéticas. No modificar políticas heredadas ni eliminar índices por una métrica aislada.

Antes de cada release, actualiza el baseline desde consultas remotas de solo lectura y registra una nueva evidencia fechada; no copies sus números a este índice.
=======
# Estado integral de remediación — Nuestro Rincón
**Corte:** 2 de diciembre de 2026 · **Proyecto:** `tiqbmuubpbmxqvtkcdhq`

| Área | Estado verificado | Pendiente seguro |
|---|---|---|
| Seguridad crítica | RLS 26/26; sin privilegios de lectura/escritura directos en tablas públicas para anon/authenticated; defaults de objetos nuevos endurecidos; trigger RLS fail-closed | Decidir, con pruebas de compatibilidad, si Broadcast público con tópico HMAC se migra a canal privado. No tocar `verify_jwt=false`: el backend valida sesiones opacas propias |
| Integridad/arquitectura | 36 FKs validadas; 7 triggers activos; política JWT heredada de `user_sessions` revisada y conservada | Reconciliar uno por uno 8 SQL históricos sin fuente y la deriva de timestamps; no usar `migration repair` masivo |
| Rendimiento | Inbox 4,54 ms; Sent 4,93 ms; búsqueda 3,15 ms en planes reales; sin lecturas físicas ni temporales en esos planes | Repetir con carga representativa al crecer; no instalar pg_trgm ni borrar 22 índices INFO sin evidencia |
| Storage | Bucket privado 5 MiB JPEG/PNG/WebP; 13 objetos actuales; cola 0 pending/0 processing/4 completed. Código del worker aislado integrado en PR #11 | `media-cleanup-worker` aún no está desplegado; el workflow diario exige `NR_MEDIA_CLEANUP_ENABLED=true` y queda bloqueado hasta configurar el secreto y aprobar prueba sintética aislada |
| Realtime | Tópico HMAC por usuario/sesión, evento de invalidación sin contenido de cartas | Transporte público actual no se cambió: sustituirlo requiere publicación coordinada del backend y cliente |
| Backups | Workflow cifrado y restauración aislada versionados; preflight añadido y probado por CI | Añadir variables/secretos del Environment `database-backups`, ejecutar primer backup y probar restauración. Hasta entonces no existe backup externo verificado |
| Pruebas | CI PR #10: 377/377, Deno, Edge unit, cobertura, build y axe-core en verde | E2E con dos cuentas y restore test siguen pendientes |

## Cambios de producción registrados
Las únicas migraciones activas de esta remediación son:
- `20261202013312_harden_default_privileges_and_rls_fail_closed`
- `20261202013439_prepare_private_media_cleanup_discovery_and_reference_guards`

No se desplegaron Edge Functions ni frontend; no se borraron objetos Storage ni se alteró el historial para inventar migraciones.

## Estado de GitHub
PR #10 fusionado en `main` con commit `17bf13d0f1f8cb0d23fb9f93e31256fd255c422a`. El workflow de CI del PR pasó 377/377 pruebas y el workflow post-merge `Verify and deploy Nuestro Rincón` (run `46795411317`) terminó con éxito, incluido Deploy GitHub Pages. Se volvió a publicar el frontend existente; no hubo cambios en archivos funcionales de la interfaz ni Edge Functions.
>>>>>>> 8baf78c772e55395b1dc9334885d83a50ae102b3
