# Runbook de sincronización y release — 2 de diciembre de 2026

## Fuente del estado vigente

Antes de cualquier operación, consulta [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md): es la única fuente de versiones desplegadas, ledger, servicios activos y candidatos locales. El historial de cambios ya aplicados está en [`PRODUCTION_REMEDIATION_2026-12-02.md`](PRODUCTION_REMEDIATION_2026-12-02.md), y el corte de pruebas locales está fechado en [`../REMEDIATION_README.md`](../REMEDIATION_README.md). Este runbook describe procedimientos y no mantiene cifras duplicadas de migraciones ni de pruebas.

Los workflows de Pages y de Edge Functions tienen alcances distintos: `pages.yml` publica el frontend estático; `release-supabase-edge.yml` requiere ejecución manual y confirmación explícita de producción. La publicación de Pages no despliega el backend.

## Requisitos antes del release de frontend y Edge Functions

1. Conectar el repositorio GitHub que publica la app. La actualización de cliente es necesaria para coordinar la caducidad de firmas y la sustitución de Broadcast por polling.
2. Revisar el diff completo del frontend y de `letters-api`. No desplegar `letters-api` nueva sin el frontend compatible ni publicar un frontend que espere endpoints que el backend aún no ofrece.
3. Ejecutar `npm test`, `npm run check`, `npm run build:pages`, `npm run check:edge`, `npm run test:edge-unit` con Deno y el contrato RPC de la fuente candidata.
4. Verificar login, renovación/revocación de sesiones, envío/lectura, miniaturas y avatares desde dos cuentas de prueba. Comprobar que los enlaces de imagen se renuevan al cumplir una hora.
5. Verificar backup recuperable y preparar reversión de frontend/Edge a las versiones anteriores.
6. Utilizar el workflow manual `release-supabase-edge.yml` con sus controles de producción. No ejecutar comandos `db push` ni migraciones adicionales desde el workflow.

## Requisitos antes de activar la limpieza programada

1. Publicar `media-cleanup-worker` y `.github/workflows/media-cleanup.yml` desde el repositorio conectado.
2. Configurar `NR_MEDIA_CLEANUP_TOKEN` (aleatorio, mínimo 40 caracteres URL-safe) en Edge Functions y en el Environment GitHub `supabase-media-cleanup`.
3. Configurar `NR_SUPABASE_URL` y `NR_SUPABASE_PUBLISHABLE_KEY` en ese Environment.
4. Ejecutar manualmente con objetos sintéticos: una imagen ligada a `letters.body`, otra solo a `letter_versions.body_snapshot`, un avatar enlazado por `user_profiles.avatar_path`, un huérfano de más de 30 días y otro más reciente. Solo el huérfano antiguo debe ser elegible.
5. Revisar los resultados `discovered`, `processed`, `deleted` y `retries`. No invocar la función de descubrimiento sobre objetos reales antes de completar esa prueba.
6. Solo después, activar el cron diario `11 8 * * *` UTC (03:11 America/Bogota).

La migración que prepara el descubrimiento no activa cron ni llama al worker. El estado de las funciones desplegadas y sus versiones se consulta en el baseline canónico; el worker debe estar desplegado y probado antes de encolar automáticamente avatares huérfanos.

## Búsqueda e índices

Usar `supabase/performance/search-benchmark.sql` con datos sintéticos representativos y `EXPLAIN (ANALYZE, BUFFERS)`. No cambiar la semántica literal de búsqueda ni activar `pg_trgm`/GIN sin plan medido y comparación de resultados. Ejecutar `supabase/diagnostics/unused-index-review.sql` después de observar carga representativa. No eliminar índices solo por métricas aisladas como `idx_scan = 0`.

## Historial y política heredada

Mantener intacto el ledger. No usar `db push`, `db reset --linked` ni `migration repair` masivo. Los ocho SQL históricos no se deben fabricar. Mantener la política de `user_sessions` hasta descartar consumidores externos del issuer JWT heredado.

## Reversión

Para un release de aplicación fallido, volver a publicar el commit anterior del frontend y las versiones anteriores de Edge Functions como unidad. No revertir las dos migraciones de base de datos automáticamente: son cambios aditivos de seguridad y guardas de cola, y una reversión mal diseñada puede reabrir privilegios o volver a poner en cola rutas referenciadas. Desactivar workflow y retirar el secreto si el worker presenta problemas; no borrar objetos/jobs como parte de una reversión.
