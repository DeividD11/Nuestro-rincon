# Auditoría y remediación de producción — Nuestro Rincón
**Fecha de corte:** 2 de diciembre de 2026 (UTC)
**Proyecto:** `tiqbmuubpbmxqvtkcdhq` · PostgreSQL 17.11 · región `us-west-2`
**Estado:** servicio activo. La auditoría complementaria fue de solo lectura; no se aplicaron cambios adicionales de producción en esta revisión.

## Resumen ejecutivo

La base actual tiene buenos controles en sus tablas de aplicación: las 26 tablas públicas tienen RLS activo; ninguna concede `SELECT` o `INSERT` a `anon` o `authenticated`; las 36 claves foráneas están validadas y no hay triggers públicos deshabilitados. Las dos migraciones de seguridad ya registradas el 2 de diciembre siguen aplicadas.

Quedan tres bloqueos operativos antes de llamar completa a la remediación: (1) el backup externo no está configurado y sus ejecuciones programadas fallan por falta de variables/secretos; (2) el worker de limpieza de Storage y su programación no están activos; (3) las URLs firmadas siguen durando 24 horas y Realtime continúa con Broadcast público de capacidad HMAC. Esos tres cambios requieren configuración o publicación coordinada; no se activaron a medias.

## 1. Seguridad crítica / urgente

### Controles confirmados
- `public`: 26/26 tablas con RLS activo; 0 tablas sin RLS.
- Privilegios efectivos revisados en todas las tablas públicas: `anon` y `authenticated` no tienen `SELECT` ni `INSERT`; `service_role` conserva acceso de backend.
- Privilegios por defecto de nuevas tablas/secuencias y funciones endurecidos por la migración `20261202013312`; `public.rls_auto_enable()` vuelve a lanzar errores y el event trigger `ensure_rls` está habilitado.
- No hay hallazgos Supabase de severidad `warning` o `critical` en el último chequeo. Los 25 avisos `INFO` de RLS sin políticas reflejan el diseño server-only: el cliente no accede directamente a tablas de aplicación.
- Las funciones de negocio se llaman desde Edge Functions con una sesión opaca propia. `verify_jwt=false` se conserva intencionalmente: no debe cambiarse a `true` sin migrar el mecanismo de autenticación.
- La política heredada de `public.user_sessions` se mantiene: exige issuer JWT específico, sesión activa y expiración válida. No se retiró porque todavía no se ha probado que no exista un consumidor del issuer legado.

### Defensa en profundidad por revisar
- `storage.objects` tiene RLS activo y no tiene políticas; el bucket `private-media` es privado. Aunque los roles API tienen ACL de tabla, sin políticas RLS no obtienen filas/operaciones permitidas. No se crearon políticas ni se abrió el bucket.
- `realtime.messages` tiene RLS activo y no tiene políticas, pero conserva ACL de lectura/escritura de los roles API para soportar el uso de canales públicos. La aplicación deriva un tópico HMAC de 256 bits por usuario/sesión, valida la sesión en backend y emite solo señales de invalidación `notifications_changed`, no asuntos, nombres, IDs ni contenido de cartas. No se revocaron ACL ni se convirtieron canales a privados: con sesiones opacas propias, ese cambio requiere sustituir y probar el puente cliente/backend como un único release.
- Las URLs de Storage siguen firmándose por 86.400 segundos (24 h). Reducir el TTL a una hora está preparado en el candidato, pero no se desplegó porque debe publicarse junto con la actualización de caché del frontend.

## 2. Integridad y arquitectura

- 36 claves foráneas en `public`, todas validadas; ninguna sin validar.
- 7 triggers de aplicación consultados; ninguno deshabilitado.
- Una política RLS en `user_sessions`, descrita arriba; no se modificó.
- El ledger remoto contiene 28 migraciones. El inventario de código en la rama de remediación contiene 33 archivos SQL (31 del paquete v49 más las 2 migraciones aplicadas en producción). Ocho entradas históricas siguen sin fuente SQL reproducible y hay una discrepancia documentada de timestamp/nombre en el tramo de noviembre. No se inventaron scripts ni se ejecutó `migration repair` masivo, `db push` o `db reset --linked`.
- Los cambios de código y el historial deben seguir reconciliándose por diffs individuales antes de cualquier release de funciones.

## 3. Rendimiento

Planes reales `EXPLAIN (ANALYZE, BUFFERS)` en rutas de consulta con una cuenta activa:
- Paginación Inbox: 4,54 ms.
- Paginación Sent: 4,93 ms.
- Búsqueda de texto: 3,15 ms.

Las pruebas fueron sobre el volumen actual y con páginas pequeñas; son una línea base, no una promesa de latencia futura con cargas grandes. No hubo bloques leídos de disco ni uso temporal en esos planes. Las estadísticas de `pg_stat_statements` muestran medias aproximadas de 3,94 ms para la paginación keyset (851 llamadas) y 5,83 ms para la función de listado anterior (486 llamadas). No se instaló `pg_trgm` ni se añadió un índice de búsqueda porque la evidencia actual no lo justifica. Los 22 avisos INFO de índices no utilizados se conservan: varios índices son restricciones/soporte de relaciones y el histórico/carga no permite declararlos obsoletos.

## 4. Storage y Realtime

- Bucket `private-media`: privado, límite 5 MiB por archivo y MIME admitidos JPEG/PNG/WebP.
- Inventario consultado: 13 objetos (10 rutas de cartas y 3 de avatar), aproximadamente 1,46 MiB; ninguno supera hoy los 30 días.
- Cola de limpieza: 0 `pending`, 0 `processing`, 4 `completed`.
- La función de descubrimiento de archivos antiguos está limitada a `service_role`; la prueba de detección anterior fue dentro de una transacción revertida. No se borró ningún objeto.
- `pg_cron` y `pg_net` no están instalados. El código del worker independiente `media-cleanup-worker` y sus workflows se integraron en `main` mediante PR #11 (CI completo en verde), pero la Edge Function aún no está desplegada y la programación diaria está bloqueada por defecto: solo se ejecutará si `NR_MEDIA_CLEANUP_ENABLED=true`. No se desplegará ni activará hasta configurar el token dedicado y completar una prueba con objetos sintéticos en un proyecto aislado.
- Realtime sigue usando Broadcast público con tópico HMAC de alta entropía y payload solo de invalidación. No se expone contenido de cartas en el evento; aún requiere endurecimiento coordinado si se migra a otro transporte.

## 5. Backups y pruebas

### Backups
La organización Supabase está en plan Free; no se asume que tenga backups administrados diarios de la plataforma. El workflow externo de GitHub `Backup encrypted Supabase database` existe, pero las ejecuciones programadas observadas fallaron porque no estaba definida `NR_BACKUP_PROJECT_REF` (y las demás variables/secretos requeridos aparecían vacíos en el job). Por lo tanto, **no hay un backup externo verificado ni una restauración de prueba acreditada en esta revisión**.

El workflow ahora agrega una prevalidación que:
1. detecta los secretos/variables faltantes antes de instalar herramientas;
2. exige que el destino sea exactamente `tiqbmuubpbmxqvtkcdhq`;
3. informa solo los nombres ausentes, nunca imprime valores secretos.

Para activarlo, el propietario debe configurar en GitHub el Environment `database-backups`: variables `NR_BACKUP_PROJECT_REF`, `NR_BACKUP_AGE_RECIPIENT`, `NR_BACKUP_S3_BUCKET`, `NR_BACKUP_S3_REGION`; secretos `NR_BACKUP_DATABASE_URL`, `NR_BACKUP_STORAGE_SERVICE_KEY`, `NR_BACKUP_S3_ENDPOINT`, `NR_BACKUP_S3_ACCESS_KEY_ID` y `NR_BACKUP_S3_SECRET_ACCESS_KEY`. La conexión DB y las credenciales Storage/S3 no son visibles ni configurables desde el conector usado en esta sesión. Después de configurarlas, se debe lanzar un backup manual, comprobar el objeto cifrado y el checksum, y realizar una restauración en un proyecto aislado.

### Pruebas
- GitHub Actions PR #10: **377/377 pruebas JS**, 0 fallidas; estructura/estática; contraste; `deno check`; Edge unit tests; coverage; build estático; pruebas de accesibilidad axe-core: todo correcto.
- El primer intento del PR falló porque un test de documentación exigía 31 migraciones después de añadir dos migraciones ya aplicadas. Se corrigió la expectativa a 33 y el segundo workflow pasó.
- No se ejecutaron pruebas E2E de integración con dos cuentas en producción. Tampoco se hizo restauración real porque todavía no existe una copia externa verificada.
- El PR #10 se fusionó en `main` con commit `17bf13d0f1f8cb0d23fb9f93e31256fd255c422a`. El workflow post-merge `Verify and deploy Nuestro Rincón` (run `46795411317`) terminó correctamente, incluido el job Deploy GitHub Pages. El PR no cambió archivos de interfaz ni lógica del navegador; Pages volvió a publicar el frontend existente. Las Edge Functions no se desplegaron y permanecen en `auth-api` v11 y `letters-api` v18.

## Operaciones que deliberadamente no se realizaron

No se publicaron cambios funcionales del frontend. PR #11 añadió únicamente código y workflows de limpieza a `main`, con CI completo en verde; no se desplegó ninguna Edge Function y no se activó el worker/cron. Tampoco se alteró Broadcast, no se redujo el TTL de URLs en producción, no se borraron objetos Storage, no se eliminaron índices, no se añadieron extensiones ni políticas y no se modificó la política heredada de `user_sessions`. La producción recibió solo las dos migraciones detalladas anteriormente; esta revisión adicional fue de solo lectura.
