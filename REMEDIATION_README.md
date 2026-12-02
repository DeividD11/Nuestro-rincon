# Nuestro Rincón — informe de remediación y sincronización

**Versión del informe:** 2.0 (documental)  
**Corte documental:** 2 de diciembre de 2026 UTC / 1 de diciembre de 2026 America/Bogota  
**Alcance:** evidencia de cambios ya aplicados, validación local del paquete base y condiciones pendientes de release.

> **Fuente de verdad:** el estado remoto vigente, el ledger, las funciones en producción y su reconciliación se mantienen exclusivamente en [`docs/REMOTE_BASELINE.md`](docs/REMOTE_BASELINE.md). Este informe no replica esos recuentos. Para el inventario local del ZIP consulta [`docs/MIGRATION_RECONCILIATION_2026-12.md`](docs/MIGRATION_RECONCILIATION_2026-12.md). La evidencia del cambio de base de datos está en [`docs/PRODUCTION_REMEDIATION_2026-12-02.md`](docs/PRODUCTION_REMEDIATION_2026-12-02.md).

## Resumen de remediación

Las correcciones de privilegios por defecto, gestión de errores al activar RLS y guardas de referencia para la cola de limpieza se aplicaron y verificaron en producción durante el corte indicado. La aplicación no desplegó Edge Functions como parte de esa intervención. Las pruebas transaccionales fueron revertidas; no se borraron cartas ni objetos de Storage.

El paquete conserva el código preparado para el siguiente release, pero el hecho de estar incluido en el ZIP no implica que esté activo en el proyecto remoto. La clasificación vigente de cada servicio está en el baseline canónico.

## Preparación del siguiente release

Antes de autorizar una publicación, vuelve a leer [`docs/REMOTE_BASELINE.md`](docs/REMOTE_BASELINE.md): este informe no mantiene una segunda lista de qué está activo o pendiente. El procedimiento y las confirmaciones requeridas están en [`docs/SYNC_RELEASE_RUNBOOK.md`](docs/SYNC_RELEASE_RUNBOOK.md).

Como mínimo, el release debe:

- Coordinar los cambios de frontend y `letters-api` cuando alteren el transporte de notificaciones o la vigencia de las URL firmadas.
- Probar `media-cleanup-worker` con objetos sintéticos y secretos de ejecución fuera del repositorio antes de publicar o programar tareas.
- Alinear las rutas de Web Push con la configuración VAPID y validar el aislamiento entre dos cuentas en un entorno desechable.
- Completar la reconciliación histórica y las pruebas de búsqueda antes de proponer cambios adicionales de esquema.
- Publicar el paquete documental en el repositorio y comprobar Pages por separado del workflow de Edge Functions.

## Evidencia de validación local

**Corte de validación:** 1 de diciembre de 2026 (America/Bogota). Las cifras y los comandos exactos de esa ejecución se conservan únicamente en [`VALIDATION_RESULT.md`](VALIDATION_RESULT.md), que es la referencia para sus resultados. Este informe no replica los recuentos. El historial v74 de [`docs/CHANGELOG.md`](docs/CHANGELOG.md) corresponde a otro snapshot y debe leerse como evidencia histórica independiente; nunca se deben sumar ambos cortes.

En ese corte no se ejecutaron pgTAP, Deno ni pruebas de integración Edge porque el entorno no disponía de `psql`, `deno`, Supabase CLI ni Docker. La creación de una rama Supabase no se realizó; no se debe interpretar este informe como autorización para probar en producción.

## Reglas de seguridad para continuar

- No ejecutar `supabase db push`, `supabase db reset --linked` ni `supabase migration repair` masivo.
- No desplegar Edge Functions por separado del frontend cuando los contratos de API o el transporte cambien.
- No activar el worker ni su programación hasta completar pruebas sintéticas y configurar los secretos en el entorno de servidor.
- No trasladar `service_role`, claves `sb_secret`, `SUPABASE_SECRET_KEYS`, contraseñas, tokens, códigos de recuperación o claves privadas VAPID a documentación, capturas, frontend ni Git.
- Para cualquier operación que afecte la base de datos o el backend, seguir [`docs/SYNC_RELEASE_RUNBOOK.md`](docs/SYNC_RELEASE_RUNBOOK.md).
