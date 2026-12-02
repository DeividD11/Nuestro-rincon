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
