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
