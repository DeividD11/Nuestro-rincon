# Limpieza de `private-media` — estado remoto 2 de diciembre de 2026

## Lo aplicado

La migración `20261202013439_prepare_private_media_cleanup_discovery_and_reference_guards` ya está aplicada en producción. Amplía la constraint para aceptar paths válidos de adjuntos y avatares, añade `enqueue_stale_private_media_cleanup_jobs`, comprueba referencias desde `letters.body`, `letter_versions.body_snapshot` y `user_profiles.avatar_path`, y convierte los triggers de captura en `AFTER`. La reclamación usa `FOR UPDATE SKIP LOCKED` y vuelve a revisar que el objeto no esté referenciado.

La cola remota quedó con 0 jobs `pending`, 0 `processing` y 4 `completed`. Dos marcadores `pending` todavía referenciados se quitaron de la cola. No se borraron cartas ni objetos del bucket. La función de descubrimiento no se ha invocado sobre objetos reales.

## Lo que falta para la recolección programada

El worker `media-cleanup-worker` no está desplegado y no hay cron activo (`pg_cron` no está instalado). El workflow diario `.github/workflows/media-cleanup.yml` existe solo en el paquete local. Antes de habilitarlo hay que:

1. Conectar el repositorio GitHub donde vive la app y publicar el workflow y la Edge Function en el mismo release revisado.
2. Generar `NR_MEDIA_CLEANUP_TOKEN` aleatorio, de al menos 40 caracteres URL-safe, y configurarlo como secreto tanto en el entorno de Edge Functions como en el Environment GitHub `supabase-media-cleanup`.
3. Configurar `NR_SUPABASE_URL` y `NR_SUPABASE_PUBLISHABLE_KEY` en ese Environment.
4. Ejecutar manualmente el worker con objetos sintéticos y verificar que una imagen en `letters.body`, otra referenciada solo en `letter_versions.body_snapshot` y un avatar referenciado permanecen; un huérfano de más de 30 días es elegible; uno más reciente no lo es.
5. Revisar logs y conteos antes de habilitar el cron diario `11 8 * * *` UTC (03:11 America/Bogota).

## Seguridad y límites

La detección se limita a nombres con los formatos de Nuestro Rincón, con más de 30 días, y sin referencias en las tres ubicaciones conocidas. Antes de habilitar el cron hay que verificar en el código completo que no existan nuevas formas de referencia a Storage. La eliminación binaria se realiza con Storage API desde el worker; nunca usar `DELETE` directo sobre `storage.objects`.

La aplicación remota `letters-api` v18 todavía procesa manualmente su cola de cartas y admite solo paths `letters/...`; el worker nuevo también debe desplegarse antes de empezar a encolar automáticamente paths de avatares. No invocar `enqueue_stale_private_media_cleanup_jobs` hasta que el worker esté probado, para evitar jobs de avatar que la versión v18 actual no procesa.

## Reversión

Mientras el worker no se despliegue, la migración solo cambia los triggers y prepara funciones. Para detener la ejecución programada futura, desactivar el workflow y retirar el secreto. No eliminar jobs ni revertir la constraint manualmente sin plan de migración compensatoria.
