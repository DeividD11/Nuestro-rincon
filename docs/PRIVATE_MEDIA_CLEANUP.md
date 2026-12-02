<<<<<<< HEAD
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
=======
# Limpieza programada de Storage privado

**Proyecto:** `tiqbmuubpbmxqvtkcdhq`  
**Estado:** código y workflow preparados; el worker todavía no está desplegado y la programación permanece desactivada.

## Protecciones

El worker `media-cleanup-worker` es independiente de `auth-api` y `letters-api`; no importa módulos compartidos de esas funciones ni modifica la autenticación de usuarios, la caché o la duración de URL firmadas.

Solo usa tres RPC protegidas para `service_role`:

- `enqueue_stale_private_media_cleanup_jobs`: descubre objetos de `private-media` de más de 30 días sin referencias en cartas, versiones o avatares.
- `claim_private_media_cleanup_jobs`: vuelve a revisar referencias y reclama hasta 12 trabajos y los procesa en lotes de 4 para limitar el tiempo máximo de cada invocación.
- `finish_private_media_cleanup_job`: registra éxito o reintento.

El worker acepta rutas canónicas de adjuntos y avatares, y elimina los objetos mediante Storage API, nunca con DELETE directo a `storage.objects`. Un 404 se considera idempotente. El endpoint valida un token dedicado URL-safe de 40–256 caracteres mediante comparación en tiempo constante. La clave interna `service_role` no se incluye en GitHub ni en el repositorio.

## Configuración requerida

Crear el Environment de GitHub `supabase-media-cleanup` y configurar:

- Variables: `NR_MEDIA_CLEANUP_PROJECT_REF`, `NR_SUPABASE_URL`, `NR_SUPABASE_PUBLISHABLE_KEY`.
- Secretos: `NR_SUPABASE_ACCESS_TOKEN`, `NR_MEDIA_CLEANUP_TOKEN`.

Generar el token localmente (por ejemplo, `openssl rand -hex 32`) y guardar el mismo valor únicamente en Edge Function Secrets de Supabase y en el secreto GitHub `NR_MEDIA_CLEANUP_TOKEN`. Nunca enviarlo por chat ni subirlo al repositorio.

Mantener `NR_MEDIA_CLEANUP_ENABLED` sin definir o en `false`. El workflow diario solo se ejecuta cuando su valor es exactamente `true`. El despliegue es independiente, manual y exige seleccionar `YES`; despliega únicamente este worker con `--no-verify-jwt`, ya que el propio endpoint valida su Bearer secreto. No cambiar `verify_jwt` en `auth-api` ni `letters-api`.

## Validación antes de producción

Probar primero en un proyecto Supabase aislado con objetos sintéticos: (1) imagen referenciada en `letters.body`; (2) imagen referenciada solo en `letter_versions.body_snapshot`; (3) avatar referenciado; (4) objeto huérfano de más de 30 días; y (5) objeto reciente. Los tres primeros y el reciente deben permanecer; solo el huérfano antiguo puede borrarse. Revisar el estado de cola, los conteos y los logs.

Después de la prueba aislada, revisar de nuevo las referencias de Storage y autorizar por separado la activación de `NR_MEDIA_CLEANUP_ENABLED=true`. El horario es diario a las 08:11 UTC (03:11 en Bogotá), con concurrencia serializada y un máximo de 12 trabajos por ejecución, en lotes de 4.

No instalar `pg_cron` ni `pg_net`: el calendario lo aporta GitHub Actions. Para detener la automatización, volver la variable a `false` o desactivar el workflow.
>>>>>>> 8baf78c772e55395b1dc9334885d83a50ae102b3
