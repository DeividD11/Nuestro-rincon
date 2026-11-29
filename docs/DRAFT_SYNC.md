# Sincronización de borradores

## Persistencia y envío

La escritura local es inmediata: cada cambio del título o del cuerpo actualiza la instantánea de recuperación y se persiste en IndexedDB. La sincronización remota se agrupa con un debounce de 3,2 segundos y una separación mínima de 8 segundos entre operaciones automáticas de la cuenta. La cola es serial por usuario para evitar escrituras concurrentes y conflictos de revisión artificiales.

El límite de producción para acciones del grupo `write` es de 30 solicitudes por minuto por usuario. Las acciones de creación/guardado de borradores usan ese grupo. El cliente no aumenta ese límite ni repite una escritura de forma ciega: deja la copia marcada como pendiente y evita nuevas solicitudes hasta que la ventana de espera termine.

## Manejo de HTTP 429

`letters-api` responde `RATE_LIMITED` con `retryAfterSeconds`. `ApiClient` también inspecciona el encabezado HTTP `Retry-After` y conserva el mayor intervalo válido en `ApiError.retryAfterSeconds`.

`DraftController` trata `429` y `RATE_LIMITED` como un estado recuperable:

1. Mantiene la última copia en IndexedDB y en el mecanismo de recuperación de emergencia.
2. Programa una única cola temporizada de reintentos, usando el intervalo indicado por el servidor y un pequeño margen.
3. Antes de crear un borrador, el `creationRequestId` idempotente también se guarda localmente; así, si el servidor crea la carta pero una actualización posterior recibe 429, el siguiente intento reutiliza el mismo ID y no duplica el borrador. Al cumplirse la espera, vuelve a leer la instantánea más reciente de IndexedDB antes de sincronizarla.
4. Si hay varios borradores pendientes, los procesa uno por uno y conserva la separación mínima entre escrituras.
5. Al recuperar conectividad, la cola se reactiva sin enviar todos los borradores en una ráfaga.

Una limitación temporal no se presenta al usuario como pérdida del borrador: el estado visible indica que la copia local está segura y que la sincronización está programada. Los errores distintos de 429 siguen el flujo de error existente.

## Alcance y seguridad

- Los reintentos solo aceptan claves IndexedDB que comienzan con el ID de la cuenta de la sesión actual.
- El cambio no introduce Supabase Auth, credenciales privadas en el navegador ni escritura directa desde el frontend a tablas.
- No requiere migraciones ni cambios en las Edge Functions; usa el contrato `RATE_LIMITED` ya servido por `letters-api`.
- Un borrador que queda local por desconexión o limitación conserva `pendingSync` y se vuelve a considerar al reconectar o abrir la aplicación.


## Identidad del editor y nueva composición

Cada entrada en «Escribir carta» desde un enlace de navegación solicita `newComposition`. Si ya había una composición abierta, conserva su última instantánea y solo la vuelve a encolar cuando no tiene una sincronización remota confirmada (`letterId` ausente, `localOnly`, `pendingSync` o `saved === false`). Un borrador remoto ya confirmado no genera otra escritura al pulsar el enlace activo. Después asigna otra clave local y otro `creationRequestId` al editor vacío. El usuario reanuda un borrador existente desde «Seguir escribiendo» en Borradores, no reutilizando el editor de composición nueva.

Al confirmar una sincronización, `sameDraftEditor` solo reconoce el editor actual si coincide una identidad no vacía (`letterId` remoto o `creationRequestId` de una composición nueva). La igualdad entre dos valores nulos de `letterId` nunca identifica una carta. Una sincronización antigua tampoco repuebla el editor recién abierto ni elimina una emergencia que pertenezca a otro editor activo.


## Edición de cartas ya enviadas

Los cambios provisionales de una carta enviada usan una clave local `edit-sent:<letterId>` y permanecen exclusivamente en IndexedDB con `editingSent: true` y `pendingSync: false`. No se escriben en la clave de emergencia general, no pasan por `queueDraftSync`, `enqueueDraftSync`, el sondeo de pendientes ni el temporizador de reintentos. Al salir o cerrar la página se conserva la copia temporal local; la modificación remota solo ocurre mediante el flujo explícito de edición que valida remitente y revisión. Las emergencias antiguas marcadas `editingSent` se eliminan al leerlas y no se restauran como borradores.
