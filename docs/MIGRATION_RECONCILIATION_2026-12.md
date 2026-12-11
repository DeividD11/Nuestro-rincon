<<<<<<< HEAD
# Reconciliación de migraciones — inventario local actualizado al 11 de diciembre de 2026

## Inventario local del ZIP

- El paquete contiene **37 archivos `.sql`** en `supabase/migrations/`.
- Los archivos representan **34 contenidos byte a byte distintos**, porque hay tres pares duplicados exactos.
- Se añadió `20261211063843_whatsapp_contact_sharing.sql` para almacenar un teléfono E.164 opcional y el consentimiento de compartirlo. **Aplicada en el proyecto remoto el 11 de diciembre de 2026 y registrada en el ledger con la versión `20261211063843`.**
- Se añadió `20261211065552_separate_draft_autosave_rate_limit.sql` para aislar las operaciones de creación y guardado de borradores del límite de escrituras generales. **Aplicada en el proyecto remoto el 11 de diciembre de 2026 y registrada en el ledger con la versión `20261211065552`; el grupo `draft` permite hasta 90 solicitudes por usuario y minuto, frente a 30 para `write`.**
=======
# Reconciliación de migraciones — corte 2 de diciembre de 2026

## Inventario local del ZIP

- El paquete contiene **35 archivos `.sql`** en `supabase/migrations/`.
- Los archivos representan **32 contenidos byte a byte distintos**, porque hay tres pares duplicados exactos.
>>>>>>> 218c14e9d8a742cca96b018c55fdef6de43843a9
- Este total describe únicamente los archivos presentes en el ZIP: **no es el recuento del ledger remoto ni el número de migraciones aplicadas**.
- El estado remoto, versiones aplicadas y resultado comparativo se conservan exclusivamente en [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md).


## Versiones remotas fundacionales sin fuente SQL equivalente local

```text
20261115071151
20261115071601
20261115071646
20261115071754
20261115072054
20261115072214
20261115072253
20261115072415
```

No crear archivos “equivalentes” suponiendo su orden o contenido. La reconstrucción requiere un dump estructural completo del estado remoto y un baseline canónico independiente.

## Discrepancias de archivos locales

```text
20261116000000_lock_down_direct_data_api.sql
20261116001000_first_account_bootstrap.sql
20261116002000_self_service_accounts_and_email_recovery.sql
20261119064344_auth_attempt_rate_limits.sql
20261119090000_shared_letter_purge_and_reply_guard.sql
20261120173200_fix_orphaned_purge_and_list_pagination.sql
20261120235900_transactional_profile_rename.sql
20261121200000_recovery_code_bundles.sql
20261121210000_cursor_based_letter_pagination.sql
20261121220000_authenticated_api_rate_limits_and_web_push.sql
20261123193000_private_media_and_profile_avatars.sql
20261125010000_private_media_cleanup_queue.sql
20261127090000_edit_sent_letter_content.sql
20261128030000_withdraw_sent_letters_and_owner_purge.sql
```

Los pares `20261116000000_lock_down_direct_data_api.sql` / `20261116045159_lock_down_direct_data_api.sql`, `20261116002000_self_service_accounts_and_email_recovery.sql` / `20261116045242_self_service_accounts_and_email_recovery.sql` y `20261201170000_harden_default_privileges_and_rls_fail_closed.sql` / `20261202013312_harden_default_privileges_and_rls_fail_closed.sql` tienen contenido SQL idéntico aunque sus nombres/timestamps difieren. En el último par, solo la versión `20261202013312` corresponde a la entrada aplicada en el ledger. No apliques los duplicados como cambios separados en una reconstrucción limpia.

## Migraciones recientes aplicadas

El estado de aplicación, el ledger y la verificación de las migraciones recientes se detallan en [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md) y en el informe de evidencia de producción. Este documento se limita al inventario de fuentes SQL y sus contenidos.


## Procedimiento seguro para reconstruir la historia

1. Exportar el esquema remoto con un dump estructural y archivar SHA-256, versión Postgres, extensiones, roles, grants, triggers, policies, buckets y Edge Functions; no exportar datos privados de usuarios para reconstrucción estructural.
2. Comparar el dump con un baseline canónico local y clasificar cada diferencia como: objeto ya aplicado sin ledger, migración remota sin fuente, migración local no aplicada, duplicado, cambio manual o drift legítimo.
3. Mantener intacto el ledger productivo. Nunca ejecutar `db push`, `db reset --linked`, `migration repair` masivo ni `DROP/CREATE` de tablas para “alinear” timestamps.
4. Crear un baseline independiente desde el estado remoto y validar un rebuild solo en un proyecto de prueba separado (no en producción).
5. Antes de cada cambio productivo, revisar SQL, grants, locks, dependencias, backup y verificación post-migración.

## Nota sobre Branching

La decisión y el resultado de la validación de Branching forman parte del registro de remediación fechado. Este documento no mantiene una copia del estado de producción ni de las cifras del ledger; consulta [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md).
