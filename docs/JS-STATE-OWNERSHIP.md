# JavaScript: propiedad del estado y ciclo de vida

Este documento define quién puede modificar cada dato de la aplicación y cómo se invalida el trabajo asíncrono cuando cambia la identidad de sesión. Conserva la composición actual de `AppController` mediante mixins de prototipos; no impone una reescritura MVC.

## Regla de propiedad

- `AppState` es el contenedor de estado visible. No es una API de escritura global: cada grupo de propiedades tiene un controlador propietario.
- `AppView` renderiza el estado recibido. No es propietario de datos de dominio ni realiza solicitudes.
- `SessionService` es propietario de `user`, `accessToken`, `refreshToken`, `sessionId`, `sessionEpoch` y `authRequestEpoch`. Nunca escribe `AppState`.
- Los repositorios traducen contratos de datos y delegan HTTP. No importan controladores, vistas ni `AppState`.
- Los servicios de infraestructura (IndexedDB, subida privada, conversión de imágenes) no modifican estado de presentación.
- Los casos de uso pueden coordinar repositorio y persistencia. `draft-bulk-actions-service.js` recibe repositorio, IDs, señal y predicado de sesión; solo devuelve conjuntos de resultados. Durante la migración, `draft-sync-service.js` conserva un adaptador explícito `controller`; el estado visible sigue perteneciendo a `DraftController`, y este acoplamiento transitorio se debe retirar por resultados/comandos, no duplicando estado.

## Propietario por grupo de datos

| Dato / recurso | Propietario | Ciclo de vida / límite |
|---|---|---|
| Identidad, tokens y epoch | `SessionService` | Login/registro, refresh, logout o invalidación. La rotación del token conserva el epoch si `userId` y `sessionId` siguen iguales. |
| Ruta, historial, listas, paginación, búsqueda y caché de rutas | `NavigationController` | Desde `openRoute` hasta cambio de ruta o invalidación de sesión. `routeRequestId` invalida respuestas de navegación antiguas. |
| Carta seleccionada, hilo, respuesta y vista previa de envío | `LetterController` | Desde apertura/creación de vista previa hasta cerrar, cambiar selección o invalidar sesión. |
| Editor, autosave, borrador activo, clave local, conflictos, colas de sincronización y estado de descarte masivo | `DraftController` | Desde apertura del editor hasta salida/descartar/cambiar sesión. Los servicios de persistencia/sincronización y el caso de uso de lotes devuelven resultados; el controlador aplica estado/feedback. |
| Notificaciones, cursor, contador no leído, lectura optimista y polling | `NotificationController` | Una identidad/epoch; refrescos y lecturas usan snapshots y `OperationRegistry`. |
| Preferencias, tema, perfil/avatar, push y lista de sesiones | `SettingsController` | Operaciones con propietario de sesión y una operación vigente por recurso. |
| Revocación entre pestañas, invalidación privada y cierre de canales | `SessionLifecycleController` | Toda transición de sesión pasa por `invalidateSessionOperations()`/`resetPrivateSessionState()`. |
| Listeners, `MutationObserver`, `IntersectionObserver` y cola de miniaturas | `AppEventCoordinatorController` | Desde `bindEvents()` hasta `unbindEvents()`; listeners agrupados en un `AbortController`. |
| Dato persistido de una carta | `LetterRepository` + `letters-api` | El cliente no es autoridad de autorización. Los controles de propiedad permanecen en el servidor. |
| Copias de borrador en IndexedDB | `services/local-drafts.js` | Claves con prefijo `userId:`. Las rutas strict distinguen ausencia de fallo real. |
| Firma/transferencia de medios privados | `private-media-upload.js` y repositorio | Operación cancelable, URL de Storage validada contra origen/ruta permitidos. |
| Sondeo adaptativo de notificaciones | `NotificationController` + `AdaptivePoller` | Consulta por `letters-api` con sesión opaca; se detiene al ocultar la pestaña, perder conexión o cambiar la sesión. |

## Instantánea de sesión obligatoria

Antes del primer `await` de una operación autenticada que pueda escribir estado, DOM, caché, almacenamiento local o mostrar un error, capturar:

```js
const owner = captureSessionSnapshot(this.session);
```

Después de cada frontera asíncrona y antes del efecto observable:

```js
if (!isCurrentSession(this.session, owner)) return;
```

La instantánea exige `userId`, `sessionId` y `sessionEpoch`. `hasSameSessionIdentity()` ignora únicamente el epoch para comparar la misma sesión lógica durante la renovación del token; no debe usarse para permitir que una respuesta pinte estado después de invalidar el epoch.

## Operaciones por recurso

`OperationRegistry` mantiene como máximo una operación vigente por clave de recurso. Usar `begin(key)` cuando una nueva carga sustituye la anterior; pasar `operation.signal` a `fetch`/repositorio; comprobar `operation.isCurrent()` después de `await`; llamar `finish()` en `finally`. Claves actuales incluyen `notifications:list`, `notifications:read:<id>`, `settings:preferences`, `settings:sessions`, `profile:avatar`, `push:subscription`, `draft:image-upload:<id>` y `media:stamp:<letterId>:<path>`.

Una operación antigua no puede quitar del registro una operación más reciente: `finish()` solo elimina la misma instancia que creó la operación.

## Invalidación central

`SessionLifecycleController.invalidateSessionOperations(reason)` es el punto único para detener polling, abortar operaciones, descartar colas y vaciar cachés privadas. `resetPrivateSessionState()` llama a esta invalidación y reinicia los grupos de estado privados. `SessionService.clearSession()` invalida epoch y solicitudes de autenticación.

`AppInitializationController.init()` es idempotente. Los listeners se registran bajo un `AbortController`; `destroy()` los desmonta, desconecta observers, detiene pollers y cierra canales. Un init posterior puede crear un nuevo ciclo.

## Separación gradual de casos de uso

Ya se han aislado `profile-avatar-service.js`, `push-subscription-service.js`, `draft-persistence-service.js`, `draft-sync-service.js`, `draft-bulk-actions-service.js` y `notification-actions.js`. Sus contratos públicos existentes se mantienen. El siguiente paso recomendable es sustituir el adaptador de `draft-sync-service` por un resultado de dominio (`saved`, `conflict`, `discarded`, `local`) aplicado por `DraftController`. No duplicar sanitización: `sanitizeRichHtml()` sigue siendo la única frontera de contenido enriquecido.


## Persistencia de credenciales en el navegador (v74)

- El access token vive solo en memoria dentro de `SessionService`; no se escribe en `localStorage`, IndexedDB, cookies ni en el DOM.
- El refresh token se conserva en `sessionStorage` bajo una clave versionada para permitir restaurar la sesión de esa pestaña tras recargar. `sessionStorage` es accesible para JavaScript del mismo origen y, por tanto, no protege frente a XSS; esta decisión es un compromiso explícito entre continuidad de sesión y exposición menor que una persistencia duradera compartida entre pestañas.
- El refresh token se rota mediante el endpoint de renovación; al cambiar identidad o cerrar sesión se sobrescribe/retira el valor anterior. Si el navegador bloquea `sessionStorage`, la sesión permanece solo en memoria y no se restaura tras recargar.
- El acceso al storage está encapsulado en `SessionTokenStorage`. Ningún controlador debe leer ni escribir directamente `refreshStorageKey`.

## Contratos de respuesta en la frontera cliente/repositorio

`LetterRepository` valida antes de entregar datos a controladores: página de cartas (`items`, `hasMore`, `limit` y cursor coherente), preferencias (`settings` como objeto y tipos de campos conocidos), sesiones (`sessions[]` con ID y bandera `isCurrent`) y permiso de carga (`path`, URL HTTPS del mismo proyecto y bucket `private-media`). `SessionService.setSession()` valida el conjunto mínimo de credenciales antes de mutar identidad. Una respuesta incompleta produce un error de contrato; nunca se convierte silenciosamente en lista vacía o configuración por defecto.

## Cachés y ciclos de vida

- Las URLs privadas de miniaturas usan `LruTtlCache` con máximo de 160 entradas. Se respeta el `expiresAt` original del valor, el acceso renueva posición LRU y `invalidateSessionOperations()` vacía la caché al cambiar de identidad.
- `OperationRegistry` pertenece a una instancia de `AppController`. Cada operación se finaliza por su propia referencia; `destroy()` aborta operaciones y desconecta observadores/listeners. `AppView.destroy()` libera referencias a nodos avatar sin perder el root necesario para un `init()` posterior.
- No se coalescen de nuevo las escrituras de IndexedDB en esta etapa: el autosave ya agrupa entradas por temporizador y `waitForLocalDraftWrites()` ofrece un flush estricto para privacidad. Antes de modificar esa estrategia debe medirse con IndexedDB real (incluyendo transacciones lentas, salida de página y recargas) para demostrar que no se pierde la última escritura.

## Fechas

Los renderizadores aceptan `state.settings.time_zone`. `formatDate()` valida el identificador IANA recibido; si es inválido o ausente usa `America/Bogota` (y `UTC` solo si ese fallback no está disponible). Las exportaciones reciben la misma preferencia, sin confiar en el timezone local del equipo.
