# Reconstrucción y reconciliación de la base de datos

## Fuentes de estado e inventario

El estado remoto vigente, el ledger y la clasificación de los despliegues se mantienen exclusivamente en [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md). El inventario local de SQL, sus hashes y los duplicados por archivo se documentan en [`MIGRATION_RECONCILIATION_2026-12.md`](MIGRATION_RECONCILIATION_2026-12.md). No copies cifras de esos documentos a este runbook: revísalos inmediatamente antes de operar.

Este documento describe un procedimiento de reconstrucción y reconciliación; no certifica que el ZIP pueda restaurar por sí solo una instancia nueva ni autoriza aplicar migraciones a producción.


## Reglas para la producción

- No usar `supabase db push`, `supabase db reset --linked` ni `supabase migration repair` masivo.
- No fabricar los ocho archivos históricos ausentes.
- No renumerar migraciones ya registradas ni volver a ejecutar archivos que correspondan a entradas remotas con timestamps distintos.
- No borrar índices porque el advisor indique `idx_scan = 0`.
- No eliminar la política histórica de `user_sessions` sin descartar consumidores externos del issuer.

## Reconstrucción canónica

1. Obtener un dump estructural remoto con una conexión de solo lectura/solo dump y archivar fecha, SHA-256 y versión de PostgreSQL.
2. Inventariar esquemas, tablas, columnas, constraints, índices, extensiones, funciones, triggers, políticas, propietarios, ACLs, buckets y configuración de Edge Functions. No incluir datos personales ni contenido privado.
3. Comparar el dump con el ZIP y clasificar cada diferencia como: objeto ya aplicado sin ledger, migración remota sin fuente, migración local no aplicada, duplicado, cambio manual o drift legítimo.
4. Crear un baseline independiente desde el estado real remoto. Ejecutar el rebuild solo en un proyecto temporal independiente, nunca en producción.
5. Verificar que el rebuild produce las mismas firmas de funciones, constraints, índices, triggers, RLS, grants y buckets. Mantener por separado los cambios de datos y los secretos.
6. Mantener el ledger productivo intacto. Cualquier corrección histórica debe tener comparación de contenido y aprobación específica; nunca una reparación en bloque.

## Cambios de diciembre ya aplicados

- `20261202013312`: revoca privilegios por defecto a roles de API y hace fail-closed el event trigger RLS. `service_role` conserva los defaults de aplicación necesarios.
- `20261202013439`: extiende la cola de limpieza a rutas de avatares, actualiza triggers a `AFTER` y añade descubrimiento de huérfanos con 30 días de gracia. No activa worker, cron ni elimina objetos Storage.

Las verificaciones remotas están descritas en `PRODUCTION_REMEDIATION_2026-12-02.md` y pueden repetirse con `supabase/diagnostics/verify-remediation-20261202.sql`.

## Validación de futuros cambios

El plan actual no permite Supabase Branching. Usa un proyecto temporal independiente si se necesita una prueba dinámica de migraciones. Debe ser un ref distinto al productivo, sin datos reales, y se debe cotizar/aprobar su coste por separado. El paquete aún requiere pgTAP, `deno check`, tests Edge, pruebas E2E con dos cuentas y pruebas sintéticas de Storage antes de terminar el release.
