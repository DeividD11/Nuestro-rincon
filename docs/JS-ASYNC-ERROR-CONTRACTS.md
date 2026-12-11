# JavaScript: contratos asíncronos y clasificación de errores

## Clases de resultado

| Clase | Códigos / condiciones | Tratamiento correcto |
|---|---|---|
| Ausencia esperable | `getLocalDraftStrict()` devuelve `null` cuando la clave no existe; `NotFoundError` solo se traduce a ausencia en la lectura legacy. | Continuar como “no hay copia local”. No usar esta ruta para ocultar fallos de IndexedDB. |
| Cancelación obsoleta | `REQUEST_ABORTED`, `MEDIA_UPLOAD_ABORTED`, `AbortError`, operación sustituida, `SESSION_CONTEXT_CHANGED`. | No mostrar error a la nueva cuenta. No escribir estado/DOM ni reintentar con otra identidad. |
| Recuperable / servicio temporal | `NETWORK_OFFLINE`, `NETWORK_ERROR`, `REQUEST_TIMEOUT`, `429 RATE_LIMITED`, `502/503/504`. | Mantener la copia local; permitir reintento con espera. Respetar `Retry-After`; no reintentar antes del plazo solicitado. |
| Autenticación | `401`, refresh fallido o `SESSION_CONTEXT_CHANGED`. | Invalidar solo la sesión propietaria. Una respuesta vieja nunca puede cerrar ni alterar una sesión nueva. |
| Conflicto de edición | `DRAFT_CONFLICT` / estado `conflict`. | Conservar la instantánea local y pedir reconciliación; no sobrescribir silenciosamente la versión remota. |
| No confirmado / potencial pérdida | `DRAFT_SAVE_UNCONFIRMED`, `DRAFT_CREATE_UNCONFIRMED`, `DRAFT_RECOVERY_SAVE_FAILED`, `DRAFT_DISCARD_SYNC_RACE`. | Mantener la copia local, marcar operación pendiente/conflicto y no presentar éxito. |
| Fallo real de almacenamiento | `LOCAL_DRAFT_STORAGE_UNAVAILABLE`, `LOCAL_DRAFT_DATABASE_OPEN_FAILED`, `LOCAL_DRAFT_READ_FAILED`, `LOCAL_DRAFT_PENDING_WRITE_FAILED`, `LOCAL_DRAFT_WRITES_BLOCKED`, error de transacción. | Propagar el fallo en flujos de privacidad/borrado. No sustituir por `null`, `[]` ni “guardado”. |
| Limpieza incompleta | `LOCAL_CLEANUP_INCOMPLETE`. | Cerrar la sesión local si el borrado remoto ya se confirmó; informar expresamente de datos locales que no pudieron limpiarse. No declarar limpieza completa. |

## Contratos documentados

- `ApiError`: `message`, `status`, `code`, `details`, `retryAfterSeconds`. El cliente HTTP mantiene un timeout sobre `fetch()` y lectura completa del cuerpo; admite `signal` y no repite escrituras.
- `SessionService.refreshSession()`: deduplica una renovación por identidad. Una respuesta tardía después de logout/cambio devuelve `null` y no restaura credenciales.
- `captureSessionSnapshot()` / `isCurrentSession()`: la instantánea se toma antes de `await` y se valida antes de efectos observables.
- `OperationRegistry.begin(resource)`: reemplaza/aborta la operación anterior de ese recurso. `finish()` elimina solo su propia operación.
- `deleteLocalDraftsForUserStrict(userId)`: bloquea nuevas escrituras de esa cuenta, espera las ya aceptadas, lee las claves del prefijo y confirma una transacción de borrado; lanza error ante cualquier fallo.
- `deleteLocalDraftsForUser(userId)`: compatibilidad legacy que devuelve `{status:'failed', deleted:0, error}` en vez de ocultar el estado del fallo.
- `uploadPrivateMedia(url, blob, {signal, timeoutMs})`: devuelve `{status}` solo si Storage confirma HTTP satisfactorio; diferencia cancelación, timeout, URL inválida, archivo inválido, HTTP y red.
- `syncDraftSnapshot(controller, snapshot, key, options)`: devuelve estados como `local`, `empty`, `discarded`, `conflict` o `saved`; lanza cuando no puede confirmar una operación o cambió el propietario de sesión. El controlador conserva el estado visible.
- `moveDraftsToTrashInBatches(repository, ids, options)`: devuelve `{ movedIds, failedIds }`; admite lotes de hasta 100 y propaga cancelación/cambio de sesión. No modifica `AppState`; la coordinación visual y la limpieza local pertenecen a `DraftController`.

## Promesas ignoradas

Un `void asyncOperation()` se considera fire-and-forget explícito. Debe existir captura de error si el rechazo puede afectar al usuario/datos. `catch(() => {})` solo se permite para tareas accesorias cuya pérdida no cambia el estado persistido ni la confirmación al usuario (p. ej. limpieza de caché/feedback auxiliar); no usarlo en persistencia, borrado, envío, confirmación remota o transferencia de contenido.

## Retry-After y tiempo límite

El cliente interpreta `Retry-After` en segundos o fecha HTTP. Si el servidor pide esperar más que el presupuesto interactivo de reintento automático, devuelve el error junto con `retryAfterSeconds`; no reduce el plazo para reintentar antes. El mismo AbortController/time budget cubre cabeceras y `response.text()`. La operación exterior puede cancelar mediante `signal`.


## Contratos de respuesta de alto impacto (v74)

`SessionService.setSession()` rechaza payloads sin `sessionId`, `accessToken`, `refreshToken` y `user.id`. `LetterRepository.list()` exige una página con `items[]`, `hasMore`, `limit` válido y cursor de continuación cuando corresponda; `settings()` exige `settings` como objeto y valida tipos de campos conocidos; `sessions()` exige un arreglo con `id` e `isCurrent`; `prepareMediaUpload()` exige ruta privada válida, bucket exacto y URL HTTPS del origen del proyecto. Los errores de contrato (`*_RESPONSE_INVALID`) se propagan y no se presentan como una lista vacía ni una subida lista.

## Token storage y renovación por epoch (v74)

`SessionTokenStorage` encapsula sessionStorage. El access token solo se mantiene en memoria; el refresh token se guarda en almacenamiento limitado a la pestaña para conservar la restauración tras recarga. El storage bloqueado deja la sesión activa en memoria pero marca que no podrá restaurarse. La promesa de refresh se asocia a epoch, sessionId, refresh token y referencia de operación; su `finally` solo libera la misma operación que creó, de modo que una renovación antigua no puede borrar la nueva.

## Descargas Blob

`startBlobDownload()` crea el object URL, dispara el click del enlace de descarga de forma síncrona, retira el enlace y programa la revocación 15 segundos después. Los navegadores no ofrecen una señal interoperable de que el gestor de descargas terminó de consumir el Blob; la ventana de gracia evita revocarlo antes de que el navegador inicie la transferencia.

## Cuándo no silenciar

El `catch` vacío solo es apropiado cuando el resultado es prescindible y existe una ruta de recuperación natural (p. ej., renovar una miniatura que ya tiene placeholder). Si la operación afecta a un guardado, recuperación, eliminación, confirmación remota o permiso de carga, debe propagarse un error tipado o devolver un estado explícito que el controlador pueda mostrar. Los errores de forma de respuesta no deben transformarse en valores por defecto.


## Permisos temporales de carga (refuerzo v74)

`assertMediaUploadResponse()` verifica el UUID/shape de la ruta privada según tipo (`avatar` o `letter-image`), que el bucket sea `private-media`, que la URL use HTTPS y el origen configurado, que no incluya usuario/contraseña/hash, que el token firmado no esté vacío y que la ruta codificada en la URL coincida exactamente con `payload.path`. `uploadPrivateMedia()` acepta `AbortSignal` externo y un timeout; distingue `MEDIA_UPLOAD_ABORTED` de `MEDIA_UPLOAD_TIMEOUT`. La respuesta no se convierte en éxito por recibir solo un permiso: el PUT de Storage debe terminar con estado HTTP satisfactorio.
