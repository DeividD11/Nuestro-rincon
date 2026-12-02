# Resultado de validación — Nuestro Rincón

**Fecha:** 1 de diciembre de 2026 (America/Bogota; las entradas del ledger usan fecha UTC 2 de diciembre)  
**Proyecto:** `tiqbmuubpbmxqvtkcdhq`

## Branching

El usuario pidió continuar sin habilitar Branching. Se intentó crear `remediation-validation` después de confirmar el coste informado de USD 0,01344/hora, pero Supabase rechazó la operación: `Branching is supported only on the Pro plan or above`. No se creó esa rama. La lista de ramas solo muestra `main`, cuyo `project_ref` coincide con producción; no se utilizó como entorno de pruebas.

## Cambios ejecutados en producción

1. `20261202013312_harden_default_privileges_and_rls_fail_closed` — aplicada correctamente.
2. `20261202013439_prepare_private_media_cleanup_discovery_and_reference_guards` — aplicada correctamente.

Ambas aparecen en el ledger remoto. La primera se simuló previamente con creación de tabla, secuencia y función dentro de transacción revertida; tras aplicarla se repitió la prueba y se verificó que RLS quedara activo, `anon`/`authenticated` no tuvieran permisos por defecto y `service_role` conservara los suyos. La transacción de prueba terminó en `ROLLBACK` y no dejó objetos.

La segunda se probó dentro de una transacción revertida antes de aplicarla. Después de aplicarla, la verificación remota encontró la función de descubrimiento presente y limitada a `service_role`, los cuatro triggers de limpieza como `AFTER`, la constraint de rutas ampliada y la cola con 0 jobs `pending`, 0 `processing` y 4 `completed`. Los dos marcadores `pending` referenciados se retiraron de la cola; no se borraron objetos Storage ni filas de cartas. El inventario actual tiene 13 objetos (10 rutas de cartas y 3 avatares), ninguno con más de 30 días. Una prueba del descubrimiento dentro de `BEGIN/ROLLBACK`, simulando 31 días de antigüedad, detectó 8 rutas sin referencia; la transacción se revirtió y la cola permaneció con 0 pendientes y 0 en procesamiento.

## Validaciones locales del paquete — corte documental 2 de diciembre de 2026 UTC / 1 de diciembre de 2026 America/Bogota

La suite y los controles estáticos se volvieron a ejecutar después de actualizar la documentación, la captura y sus verificadores:

- `npm test`: **450 pruebas aprobadas, 0 fallidas, 0 omitidas**.
- `npm run check`: correcto. El lint procesó 51/51 archivos JavaScript, sin errores ni candidatos a promesas flotantes; el grafo revisó 130 módulos y 201 dependencias locales, con 0 referencias sin resolver y 0 ciclos; el verificador encontró los 145 archivos requeridos.
- `npm run check:contrast`: correcto; 24 combinaciones de contraste revisadas en tema claro y oscuro.
- `npm run build:pages`: correcto; el frontend estático se generó en `_site/`.
- El ZIP de distribución pasó `testzip()`; conserva 35 archivos SQL (32 contenidos byte a byte distintos), incluye la captura y no incluye metadatos `.git/`.

**Runtime de esta ejecución:** Node.js `v22.16.0` y npm `10.9.2`. El proyecto fija Node.js `24.22.3` y npm `11.19.1`; por tanto, los resultados anteriores son verificaciones ejecutadas con el runtime disponible, no una validación bajo las versiones fijadas. Antes del siguiente release, repite la suite con las versiones del proyecto.

No estaban disponibles `deno`, `psql`, Supabase CLI ni Docker. Por ello no se ejecutaron `npm run check:edge`, `npm run test:edge-unit`, pgTAP, integración HTTP ni E2E con dos cuentas. Tampoco se realizó un despliegue. La URL de GitHub Pages y el renderizado remoto del badge de Actions no pudieron confirmarse desde el navegador en esta revisión; los enlaces se conservaron y las referencias locales se validaron.

## Estado de advisors tras las migraciones

- Seguridad: ningún hallazgo warning/critical. Permanecen 25 avisos INFO de tablas con RLS y sin políticas; los roles de API no tienen privilegios directos en las tablas de aplicación y el acceso sigue centralizado en Edge Functions con `service_role`.
- Rendimiento: 22 avisos INFO de índices sin uso observado; no se eliminó ninguno.
- Salud: sin hallazgos.

## Pendiente de validación / despliegue

No están disponibles `psql`, `deno`, Supabase CLI ni Docker en este entorno. Por tanto no se ejecutaron pgTAP, `deno check`, pruebas unitarias Edge ni pruebas de integración con dos cuentas. Tampoco se desplegaron funciones.

Sigue pendiente desplegar coordinadamente el frontend y `letters-api` para las URLs firmadas de una hora y el reemplazo de Realtime por polling; desplegar/configurar el worker diario; ejecutar benchmarks de búsqueda; sincronizar el repositorio Git; y confirmar si la política histórica `user_sessions` tiene consumidores externos.

**Producción no permaneció intacta:** se aplicaron las dos migraciones descritas. No se modificaron filas de cartas/usuarios, no se borraron objetos de Storage, no se eliminaron índices, no se desplegaron Edge Functions y no se cambió Realtime.
