# Estado integral de remediación — Nuestro Rincón
**Corte:** 2 de diciembre de 2026 · **Proyecto:** `tiqbmuubpbmxqvtkcdhq`

| Área | Estado verificado | Pendiente seguro |
|---|---|---|
| Seguridad crítica | RLS 26/26; sin privilegios de lectura/escritura directos en tablas públicas para anon/authenticated; defaults de objetos nuevos endurecidos; trigger RLS fail-closed | Decidir, con pruebas de compatibilidad, si Broadcast público con tópico HMAC se migra a canal privado. No tocar `verify_jwt=false`: el backend valida sesiones opacas propias |
| Integridad/arquitectura | 36 FKs validadas; 7 triggers activos; política JWT heredada de `user_sessions` revisada y conservada | Reconciliar uno por uno 8 SQL históricos sin fuente y la deriva de timestamps; no usar `migration repair` masivo |
| Rendimiento | Inbox 4,54 ms; Sent 4,93 ms; búsqueda 3,15 ms en planes reales; sin lecturas físicas ni temporales en esos planes | Repetir con carga representativa al crecer; no instalar pg_trgm ni borrar 22 índices INFO sin evidencia |
<<<<<<< HEAD
| Storage | Bucket privado 5 MiB JPEG/PNG/WebP; 13 objetos actuales; cola 0 pending/0 processing/4 completed. Código del worker aislado integrado en PR #11 | `media-cleanup-worker` aún no está desplegado; el workflow diario exige `NR_MEDIA_CLEANUP_ENABLED=true` y queda bloqueado hasta configurar el secreto y aprobar prueba sintética aislada |
=======
| Storage | Bucket privado 5 MiB JPEG/PNG/WebP; 13 objetos actuales, ninguno >30 días; cola 0 pending/0 processing/4 completed | Desplegar worker solo después de secreto y prueba sintética; cron no está activo |
>>>>>>> 218c14e9d8a742cca96b018c55fdef6de43843a9
| Realtime | Tópico HMAC por usuario/sesión, evento de invalidación sin contenido de cartas | Transporte público actual no se cambió: sustituirlo requiere publicación coordinada del backend y cliente |
| Backups | Workflow cifrado y restauración aislada versionados; preflight añadido y probado por CI | Añadir variables/secretos del Environment `database-backups`, ejecutar primer backup y probar restauración. Hasta entonces no existe backup externo verificado |
| Pruebas | CI PR #10: 377/377, Deno, Edge unit, cobertura, build y axe-core en verde | E2E con dos cuentas y restore test siguen pendientes |

## Cambios de producción registrados
Las únicas migraciones activas de esta remediación son:
- `20261202013312_harden_default_privileges_and_rls_fail_closed`
- `20261202013439_prepare_private_media_cleanup_discovery_and_reference_guards`

No se desplegaron Edge Functions ni frontend; no se borraron objetos Storage ni se alteró el historial para inventar migraciones.

## Estado de GitHub
<<<<<<< HEAD
PR #10 fusionado en `main` con commit `17bf13d0f1f8cb0d23fb9f93e31256fd255c422a`. El workflow de CI del PR pasó 377/377 pruebas y el workflow post-merge `Verify and deploy Nuestro Rincón` (run `46795411317`) terminó con éxito, incluido Deploy GitHub Pages. Se volvió a publicar el frontend existente; no hubo cambios en archivos funcionales de la interfaz ni Edge Functions.
=======
PR #10 abierto, no fusionado. Su workflow de Pages/CI finalizó correctamente tras corregir el test de recuento de migraciones (de 31 a 33). El workflow de Pages no despliega en un evento pull_request; el job de despliegue quedó omitido como se esperaba.
>>>>>>> 218c14e9d8a742cca96b018c55fdef6de43843a9
