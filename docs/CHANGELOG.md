# Historial técnico y notas de validación

> Este archivo conserva notas de implementación, cambios por versión y resultados de pruebas que antes estaban anexados al README principal. Las descripciones de estado que aparecen aquí son **históricas y corresponden al corte de cada entrada**; no sustituyen el baseline vigente de [`REMOTE_BASELINE.md`](REMOTE_BASELINE.md), el [informe de remediación de producción](PRODUCTION_REMEDIATION_2026-12-02.md) ni el resumen actual del [README principal](../README.md).
>
> Los números de pruebas son resultados de ejecuciones concretas sobre snapshots distintos. Por ejemplo, la entrada v74 registra `npm test` 449/449, mientras que la validación local del paquete base en `REMEDIATION_README.md` registra 450/450. No son resultados de una misma ejecución, no deben sumarse y no forman un único contador actual.

---

## Notas técnicas anteriores al historial de versiones (referencia histórica)

Las instrucciones actuales de pruebas de seguridad y entornos aislados se mantienen en [`SECURITY_TESTING.md`](SECURITY_TESTING.md), no en este historial.


## Imágenes privadas y avatar

La implementación local v36 permite adjuntar hasta seis imágenes por carta/respuesta, muestra la primera como miniatura en `letter-stamp` y permite elegir, cambiar o quitar un avatar. La fuente local de `letters-api` añade la generación de URL firmada para esa primera miniatura; la función remota continúa en v11 hasta que se publique este cambio. El bucket `private-media` se encuentra creado y registrado por la migración `20261124052017_ensure_private_media_bucket.sql`; es privado, limita los objetos a 5 MiB y permite `image/jpeg`, `image/png` y `image/webp`. Los logs de Supabase anteriores confirman carga firmada y verificación de un objeto de avatar con HTTP 200. La columna `user_profiles.avatar_path` ya existía en producción; no se reejecutó la migración local histórica que la declara. La lectura de imágenes de carta desde ambas cuentas sigue requiriendo validación manual. Consulta [`docs/MEDIA_AND_AVATARS.md`](MEDIA_AND_AVATARS.md).

### Ajustes de Configuración v35

La corrección de sesiones incluida en v34 evita los ciclos de petición por sesión: `sessions:revoke-others` llama una vez al RPC `revoke_other_app_sessions`, que bloquea y revoca las demás sesiones, invalida sus refresh tokens y elimina sus suscripciones push en una transacción. La UI actualiza `session-list` de forma optimista, conserva el desplazamiento y no vuelve a renderizar toda la vista. El botón se deshabilita durante la operación y se restaura la lista si el servidor rechaza la acción.

La subida de avatares e imágenes usa `letters-api` v11, que reconoce `media:prepare-upload`, `media:sign-letter-image`, `profile:avatar:set` y `profile:avatar:remove`; el error anterior “Acción no reconocida” se debía a que producción todavía ejecutaba v8 y no al JPEG de 55 KB. `profile-avatar-preview` muestra la imagen local antes de subir y conserva la anterior si falla la operación. El botón `tool-btn image-tool-btn` se rediseñó con icono SVG, etiqueta visible, foco accesible y adaptación a tema oscuro/tamaños pequeños.
El avatar persistido también se representa dentro del `span.avatar` de la barra lateral y se actualiza al confirmar el cambio. El encabezado de página deja de mostrar el marco de foco rosado. El botón de revocación masiva solo se renderiza cuando existe otra sesión activa además de la actual. En teléfonos pequeños, `tool-btn image-tool-btn` se convierte en un control cuadrado de 44 px con icono y nombre accesible, sin texto desbordado. Guardar borrador dirige a Borradores cuando se confirma una copia local o remota; desde una tarjeta de Borradores, Revisar y enviar abre directamente `modal-card`, mientras que Seguir escribiendo mantiene la ruta del editor.

### Optimización de imágenes y miniaturas v36

La vista de `profile-avatar-preview` utiliza un placeholder con brillo suave durante la carga de la foto y no muestra el texto alternativo como contenido provisional. Las imágenes se solicitan con prioridad alta para esa vista y, si un recurso falla, se conserva el fallback de iniciales. El procesador limita las exportaciones de prueba a unas pocas iteraciones adaptativas en lugar de probar decenas de combinaciones secuenciales. Los avatares se optimizan hasta 512 px / 512 KiB; las imágenes de carta hasta 1.600 px / 3 MiB. La subida privada sigue siendo una única petición PUT con URL temporal.

La lista de correspondencia y el inicio reciben `firstImageUrl` para la primera imagen insertada en el HTML de cada carta. `letters-api` comprueba que la ruta corresponde a la carta o su hilo y al remitente antes de firmarla; como máximo se firma una miniatura por carta y se limita el trabajo concurrente a seis cartas. La vista valida el origen de Supabase y muestra el icono del sello si la miniatura falla. Las demás imágenes siguen dentro del cuerpo de la carta y no se sustituyen por miniaturas adicionales.

**Publicación pendiente:** el ZIP incluye el cambio local de `supabase/functions/letters-api/index.ts`, pero no se ha desplegado ni modificado el proyecto remoto durante esta entrega. Para que `letter-stamp` muestre imágenes en producción, primero debe publicarse la nueva fuente de `letters-api` y después el frontend v36 en GitHub Pages. No se requiere migración SQL ni cambio de bucket.


### Correcciones de lectura y miniaturas v37 (24 de noviembre de 2026)

El papel de lectura ahora usa una jerarquía tipográfica consistente, una medida de línea limitada, espaciado de párrafos y listas, y reglas específicas para escritorio, móviles y la vista previa de envío. El contenido largo puede crecer sin quedar recortado por la hoja. Las imágenes del editor conservan su posición y muestran un placeholder animado durante la decodificación; el texto alternativo ya no utiliza el nombre local del archivo. Se aplica el mismo texto genérico al sanitizar en cliente y servidor, incluidas cartas y borradores ya guardados.

Para los sellos, `letter-stamp` mantiene su fallback hasta que carga la primera miniatura privada firmada. La fuente local de `letters-api` incluida en v36/v37 genera `firstImageUrl` únicamente después de validar la relación entre objeto, carta/hilo y remitente. **La publicación de esta función sigue siendo necesaria**: según la última comprobación disponible, el proyecto remoto conserva `letters-api` v11. No se desplegó ninguna Edge Function ni se modificó el esquema remoto durante v37. No requiere migración SQL ni hacer público `private-media`.


### Búsqueda reactiva y estados de imagen v38 (24 de noviembre de 2026)

Los buscadores de Buzón, Enviadas, Borradores, Favoritos, Archivo y Papelera ejecutan consultas en vivo con una pausa breve de 170 ms, pero ya no vuelven a renderizar la aplicación completa. Solo se sustituye `letter-list-results`, manteniendo el control de búsqueda, el foco, el encabezado y el scroll. Cada petición tiene un ID de secuencia para descartar respuestas antiguas que lleguen fuera de orden. El término es temporal: no se guarda en el navegador ni se conserva al cambiar de apartado; el campo desactiva autocompletado y autocorrección.

Al abrir una carta, una imagen que todavía no tenga una URL firmada conserva el placeholder `Cargando imagen…` en lugar de mostrar prematuramente `Imagen no disponible`. El error solo aparece después de un fallo real de carga. En las tarjetas, `letter-stamp` sigue mostrando la primera imagen insertada mediante `firstImageUrl`; la Edge Function local ya contiene esa firma privada y valida la carta/hilo y el remitente. La publicación remota de `letters-api` sigue pendiente según el último estado comprobado (v11); sin ella, el frontend no puede obtener las URL privadas y conserva el sello de respaldo.

Esta entrega no añade migraciones SQL, no cambia el bucket y no modifica el proyecto remoto.

### Miniaturas fiables en Borradores y carga inmediata v39 (24 de noviembre de 2026)

Las tarjetas ya no dependen exclusivamente de que el listado incluya `firstImageUrl`. Si ese campo no llega (por ejemplo, porque la Edge Function remota aún no incorpora el enriquecimiento de lista), el frontend localiza la primera ruta `data-image-path` en el cuerpo del borrador y solicita una URL temporal mediante `media:sign-letter-image`. El servidor sigue validando sesión, ID de carta y ruta privada; el navegador solo acepta URLs HTTPS del proyecto Supabase y del bucket `private-media`. Las firmas se agrupan con un máximo de seis solicitudes concurrentes y se reutilizan temporalmente. Así, `letter-stamp` puede mostrar la miniatura en Borradores con el endpoint de firma ya disponible en `letters-api` v11, sin hacer público Storage ni requerir una nueva migración SQL.

Al elegir una imagen desde el editor, el marco `Cargando imagen…` se inserta inmediatamente, antes de compresión, generación de URL de subida y transferencia. El placeholder es temporal y el sanitizador lo excluye del HTML persistido; tras completar la subida se sustituye por el `<img>` real, que mantiene el estado animado hasta su decodificación. Si la carga falla, se retira el placeholder y se conserva el texto de la carta.

Esta actualización no despliega Edge Functions ni modifica el proyecto remoto o el esquema SQL. `firstImageUrl` sigue siendo una optimización opcional para las listas; el fallback del frontend funciona con el endpoint autenticado `media:sign-letter-image` ya presente en la versión remota v11 verificada anteriormente.


### Miniaturas rápidas y estado de carga del sello v40 (24 de noviembre de 2026)

`letter-stamp-fallback` conserva el espacio y muestra un brillo animado y un indicador de carga, con el mismo patrón visual que `avatar-preview-placeholder`. El indicador permanece mientras la miniatura se descarga y decodifica; si la carga falla se conserva un estado neutral. Las animaciones respetan `prefers-reduced-motion`.

Las tarjetas solicitan una imagen privada transformada de 96 × 96 px, con recorte `cover` y calidad 72, en vez del archivo original completo. Las imágenes se cargan de forma diferida (`loading=lazy`), con decodificación asíncrona y prioridad baja; la carta conserva su imagen original y calidad completa. Si Image Transformations no está habilitado o la URL transformada falla, el frontend solicita la URL firmada original, mantiene el placeholder durante el cambio y evita dejar un sello roto.

La fuente local de `letters-api` incorpora `media:sign-letter-thumbnail`, que comprueba la sesión, la participación del usuario, la carta/respuesta y la ruta privada antes de emitir la URL. **Publicación pendiente:** desplegar la nueva `letters-api` y después el frontend v40 en GitHub Pages. No se agregó una migración SQL ni se hizo público el bucket. Image Transformations depende del plan y de su activación en Storage; si no está disponible, la funcionalidad continúa con el original, aunque sin la reducción de transferencia. Revisa Storage → Settings / Usage para conocer la disponibilidad y el consumo del proyecto.


### Optimización global de imágenes y caché de avatar v41 (24 de noviembre de 2026)

La barra lateral usa ahora el mismo indicador circular y brillo del avatar de Configuración. Los nodos de ambas imágenes se conservan entre cambios de ruta; al volver a Configuración no se crea otra etiqueta `<img>` ni se vuelve a solicitar/decodificar la foto si la identidad del avatar sigue siendo la misma. La vista de Configuración consulta `AvatarNodeCache` correctamente y no genera una imagen de reemplazo antes de restaurar el nodo existente. Al cambiar la foto, la vista previa local permanece en pantalla mientras se precarga y decodifica la URL privada nueva.

`letters-api` genera URL de avatar transformadas a 256 × 256 y calidad 78, y URL de lectura de adjuntos a 1.440 × 1.440 y calidad 78. Los objetos originales del bucket privado no se alteran. Si Storage Image Transformations no está disponible, los endpoints recurren a la URL firmada original. La Edge Function mantiene una caché LRU acotada de URL firmadas por ruta y variante, hasta 2.048 entradas y con vencimiento antes de la expiración del token; además deduplica firmas idénticas simultáneas para evitar llamadas repetidas dentro de la misma instancia. El navegador mantiene los nodos de avatar y las miniaturas cercanas a pantalla se firman en lotes de cuatro.

El sello elimina el panel de fondo cuadrado durante la carga y deja únicamente el indicador circular sobre un fondo transparente. El contenido de `letter-body` utiliza un fondo sólido y normaliza el color de texto, `-webkit-text-fill-color`, opacidad, filtros y sombras para evitar variaciones visuales entre bloques y al final de una carta.

**Publicación pendiente:** v41 incorpora cambios de `letters-api` además del frontend. No se desplegó Supabase ni se cambió el esquema o el bucket en esta entrega. Para usar las transformaciones y la caché nuevas, publicar `letters-api` v41 y después el frontend v41. No requiere migración SQL. Si las transformaciones de Storage no están habilitadas en el proyecto, la aplicación conserva el acceso privado usando el original; la reducción de transferencia dependerá de que Storage permita las variantes transformadas.

### Corrección de centrado del indicador del sello v42 (24 de noviembre de 2026)

El spinner de `letter-stamp-fallback` utiliza ahora una animación independiente que conserva `translate(-50%, -50%)` tanto al inicio como al final de cada giro. Antes, la animación genérica solo interpolaba `rotate(360deg)`, sobrescribía la traslación de centrado y hacía que el círculo viajara diagonalmente antes de volver a su posición. La nueva animación mantiene el centro fijo, conserva el giro uniforme y desactiva el movimiento respetando `prefers-reduced-motion`. No cambia las solicitudes de imágenes, el backend, Storage ni el esquema de datos; basta con publicar el frontend v42 en GitHub Pages.

### Limpieza del placeholder de avatar en la barra lateral v43 (24 de noviembre de 2026)

Mientras el avatar de la barra lateral está cargando, las iniciales del usuario ya no se dibujan detrás del indicador circular. El texto del placeholder se vuelve transparente y se anula su tamaño tipográfico únicamente durante `.is-loading`; si la carga falla y se retira ese estado, las iniciales vuelven a quedar disponibles como fallback. El spinner se amplía ligeramente a 16 px, gana contraste en temas claro y oscuro y permanece centrado mediante márgenes simétricos, por encima del brillo de carga. No cambia la URL, el caché, la compresión, el backend, Storage ni el esquema de datos. Basta con publicar el frontend v43 en GitHub Pages.


### Fiabilidad del avatar lateral v44 (24 de noviembre de 2026)

El avatar de `user-mini` ahora distingue entre reutilizar una imagen válida y reconstruir un nodo que perdió su `<img>`. Cuando el estado contiene una URL pero el nodo cacheado solo conserva las iniciales, el render crea una imagen nueva y no vuelve a sustituirla por el nodo antiguo. Al restaurar una imagen ya descargada se comprueba `complete`/`naturalWidth` y se espera su decodificación; así no queda oculta por un `is-loading` cuyo evento `load` ocurrió antes de volver a insertarla. Si una URL privada falla, la app solicita una firma nueva una sola vez por ruta del avatar. El indicador circular usa la misma animación con traslación centrada de `letter-stamp-fallback`, sin deriva diagonal.

Es una corrección de frontend y gestión de nodos: no cambia la base de datos, el bucket ni las Edge Functions.


## Actualización técnica v46 — remediación de cinco hallazgos de auditoría

Esta versión incluye: (1) manifiesto verificable de RPC y workflow manual de release que bloquea el despliegue si el contrato remoto no coincide; (2) cola transaccional de limpieza de imágenes privadas al retirar cuerpos/versiones, con borrado únicamente por Storage API, protección contra rutas aún referenciadas y reintentos idempotentes al guardar/purgar cartas; (3) backup cifrado v2 de PostgreSQL más objetos del bucket privado `private-media`, hashes SHA-256 por objeto y restauración aislada de Storage; (4) CSP con `blob:` limitado a `img-src`; y (5) pruebas de los flujos críticos de Navigation, Letter, Draft y Settings.

**Estado histórico v46 (no representa el backend actual):** en esa revisión el baseline remoto era `auth-api` v11, `letters-api` v11 y 25 migraciones. La entrada local `20261125010000_private_media_cleanup_queue.sql` carece de timestamp equivalente en el ledger remoto; en el release v49 se verificó que los objetos correspondientes ya existen en producción. No debe reaplicarse sin reconciliación. El backup v2 requiere configurar `NR_BACKUP_STORAGE_SERVICE_KEY` y las restantes credenciales del Environment `database-backups`; no se afirma que ya exista un backup ejecutado/restaurado. Consulta `docs/SYNC_RELEASE_RUNBOOK.md` y `docs/BACKUP_RESTORE.md`.

### Preferencias, tema y confirmación de acciones

El selector de tema muestra una vista previa en Configuración: el cambio solo se confirma al pulsar «Guardar preferencias» y, si se abandona la sección sin guardar, se restaura el último tema confirmado. La transición entre temas utiliza una revelación circular desde el punto de interacción cuando el navegador admite View Transitions. Las acciones de avatar y preferencias muestran un estado de proceso inmediato y actualizan ese mismo aviso al confirmarse o fallar.

### Sincronización de acciones y transición circular de tema v47 (27 de noviembre de 2026)

El cambio de avatar presenta un aviso persistente desde que comienza la preparación y la subida. El mismo aviso cambia a confirmación solo después de que Storage y el perfil confirman el guardado y la imagen privada se ha precargado y decodificado para las vistas disponibles. Si la URL firmada todavía no puede visualizarse, la foto local permanece visible y el mensaje describe ese estado sin anunciar un fallo de guardado inexistente. Las acciones críticas de formularios, cartas, sesiones, imágenes, invitaciones y preferencias utilizan un único aviso transaccional: comienza en estado de proceso y se actualiza a éxito, información o error según el resultado real.

El tema claro, oscuro o del sistema se muestra como vista previa al seleccionar una opción en Configuración. Solo se conserva al enviar «Guardar preferencias»; salir de Configuración sin guardar restaura el último valor confirmado en el servidor y en la caché local. El cambio entre temas utiliza una revelación circular CSS/vectorial mediante la API nativa View Transitions, con el centro tomado de las coordenadas exactas del puntero o del control cuando se usa teclado. Si el navegador no admite la API, la transición falla o la persona prefiere movimiento reducido, el tema se aplica de forma directa y accesible.

Verificación local de esta entrega: 283 pruebas automatizadas, cobertura de líneas 36,24 %, funciones 51,58 % y ramas 55,23 %; 24 combinaciones de contraste, verificación del proyecto y build de GitHub Pages correctos. No se ejecutó E2E en navegador real en este entorno.


## Correcciones de correspondencia v48 (27 de noviembre de 2026)

Esta entrega cambia el tema a una vista previa no persistente hasta pulsar «Guardar preferencias»; salir de Configuración descarta el cambio. Se eliminó el enlace «Saltar al contenido principal». Los borradores de respuestas se guardan en IndexedDB y aparecen en Borradores, mientras que el editor de una carta nueva se abre vacío; al guardar una respuesta se navega a Borradores. Los paneles de conversación muestran extractos de texto sin expandir imágenes, pero el PDF reúne el hilo completo y sus imágenes privadas. También se añadieron miniaturas de sello, avisos de cierre de sesión y eliminación de cuenta, y estilos de alto contraste para los párrafos del hilo.

Las cartas y respuestas enviadas pueden editarse desde el detalle o las tarjetas cuando la cuenta actual sea su remitente. La edición conserva una versión anterior y valida la revisión esperada para evitar sobrescribir cambios concurrentes. **Requisito de backend pendiente:** `20261127090000_edit_sent_letter_content.sql` y la operación `letter:edit` de `letters-api` se incluyen en el paquete, pero no se han aplicado ni desplegado en Supabase remoto. La edición de contenido enviado no estará disponible en producción hasta que se pruebe esa migración en un proyecto aislado, se aplique de forma controlada y se publique la Edge Function compatible. El resto de los cambios de interfaz no requiere migraciones nuevas.

No se realizaron cambios en producción durante esta entrega.

Validación local v48: 299 pruebas automatizadas correctas, 36,34 % de cobertura de líneas, 52,28 % de funciones y 55,03 % de ramas; auditoría de contraste AA correcta para 24 combinaciones, verificación estructural y build de GitHub Pages correctos. Estas comprobaciones no sustituyen una prueba de navegador real ni las pruebas de Deno/PostgreSQL.


## Correcciones de imágenes, edición, retirada y navegación v49 (28 de noviembre de 2026)

La versión v49 corrige la firma de miniaturas privadas de `letter-stamp`, hace que los sellos y las imágenes del cuerpo se descarguen al salir del viewport y se vuelvan a cargar al regresar, y elimina sus animaciones y transiciones. El PDF precarga las imágenes en un árbol renderizable fuera del viewport, espera su decodificación antes de abrir la impresión y comienza cada carta o respuesta en una hoja nueva.

La API de `letters-api` admite editar una carta enviada por su propio remitente y adjuntar imágenes a ese contenido. Descartar una creación enviada por el autor la retira del hilo y la devuelve a Borradores; al reenviarla, los estados personales y la notificación del destinatario se reactivan. La purga definitiva del autor no solicita una confirmación de la otra cuenta; una eliminación iniciada por el destinatario mantiene el acuerdo compartido. Los botones Volver y Cancelar restauran la ruta, búsqueda y posición previas.

El inventario local v49 contiene 31 archivos SQL en su corte histórico. El paquete candidato añade dos migraciones propuestas (33 archivos en total); no se han aplicado en remoto. La migración `20261128030000_withdraw_sent_letters_and_owner_purge.sql` quedó registrada por Supabase con la versión `20261128031503`; no debe volver a ejecutarse. El estado remoto actual al 1 de diciembre de 2026 es `letters-api` v18 ACTIVE, como se detalla en el corte remoto de [`docs/REMOTE_BASELINE.md`](REMOTE_BASELINE.md).

## Correcciones de PDF y limpieza de borradores v50 (27 de noviembre de 2026)

El PDF vuelve a recuperar el hilo completo desde `letters-api` para obtener las URL firmadas vigentes, carga las imágenes de forma anticipada y espera sus eventos `load` y `decode()` antes de abrir la impresión. El documento no contiene placeholders ni indicadores de carga; las imágenes quedan limitadas a un área proporcionada de la página A4 y la firma con el contador del mensaje se conserva como un bloque indivisible. Cada carta o respuesta comienza en una página nueva. La hoja de impresión usa margen cero y márgenes interiores propios para evitar que el navegador reserve espacios que desplacen el contenido. Chromium no tiene espacio disponible para sus encabezados y pies automáticos cuando se aplica margen cero; si otro navegador, controlador o preferencia de impresión todavía los muestra —fecha, título, URL o numeración— desactiva «Encabezados y pies de página» en las opciones de impresión. Son elementos generados por el navegador, no parte de la carta.

En Borradores, las tarjetas locales incluyen «Descartar». La primera iteración de limpieza masiva se situó en esa carpeta; la revisión v51 traslada la acción destructiva a Papelera y la redefine para procesar los elementos descartados, sin tocar los borradores que continúan en preparación.

**Supabase:** verificado el proyecto `tiqbmuubpbmxqvtkcdhq` en estado `ACTIVE_HEALTHY`, con `letters-api` v13, `auth-api` v11 y 26 migraciones registradas. Los flujos de papelera y purga ya existen en la API remota; esta versión no requiere una migración SQL ni una nueva Edge Function. No se aplicaron cambios al esquema, no se desplegaron funciones y no se modificaron cartas ni archivos del usuario durante la preparación de v50.

Validación local v50: 313 pruebas automatizadas correctas; verificación estructural, auditoría de contraste y build de GitHub Pages correctos. Cobertura: 34,03 % de líneas, 51,19 % de funciones y 57,34 % de ramas. No se ejecutó una prueba E2E en navegador real ni pruebas Deno/pgTAP; la composición final de impresión y las operaciones destructivas deben probarse desde la aplicación publicada con datos controlados antes de usarlas de forma habitual.


## Reubicación de vaciado masivo en Papelera v51 (27 de noviembre de 2026)

El botón destructivo de limpieza masiva ya no aparece en Borradores. Se encuentra únicamente en el encabezado de Papelera, con el texto «Eliminar todo de la papelera», y opera sobre todas las páginas de esa carpeta. El proceso confirma individualmente la purga de cada carta o respuesta que ya se encontraba en Papelera; nunca mueve ni elimina borradores, cartas de otras carpetas o copias locales de escritura.

Las creaciones del usuario que ejecuta la acción se eliminan definitivamente para ambas personas sin requerir la confirmación de la otra cuenta. Para una carta o respuesta creada por la otra persona, se registra la confirmación de quien vacía su Papelera; el contenido compartido se purga cuando se cumplen las confirmaciones de ambas partes. Los elementos que esperan la otra confirmación siguen visibles en Papelera y se informan por separado. Los errores individuales no detienen el procesamiento del resto y la vista se actualiza al terminar.

La acción masiva se bloquea mientras otra operación individual de carta está pendiente, evita ejecuciones simultáneas y requiere conexión para no presentar como vaciado un proceso no confirmado. No se requiere una migración ni un despliegue nuevo de Supabase: se reutiliza la operación `purge` que ya existe en `letters-api`.


## Actualización v54 — notificaciones, borradores y Papelera

- Los iconos de notificación reutilizan los sellos `letter-stamp`: las miniaturas privadas se solicitan bajo demanda, validan carta/propietario y recuperan la imagen al volver al viewport.
- Las copias remotas creadas por una misma ráfaga de autosincronización se agrupan en Borradores. La acción de descarte mueve todas las copias del grupo a Papelera; no elimina su contenido de forma definitiva.
- La sincronización conserva siempre el `letterId` y `creationRequestId` ya confirmados en IndexedDB, incluso cuando una instantánea en cola tenga una fecha más reciente.
- El vaciado de Papelera usa una acción autenticada por lotes para evitar consumir el límite de ocho operaciones de seguridad por minuto con llamadas individuales. Los elementos compartidos siguen sujetos a la confirmación de la otra cuenta.
- El tema claro utiliza una paleta coherente con la jerarquía del tema oscuro, y el placeholder de imágenes adapta el contraste al contexto claro/oscuro (incluido el papel de carta que conserva su superficie crema).
- Supabase: `letters-api` v14; no se requiere migración de esquema.

## Refinamiento visual y sellos de notificación v55 (29 de noviembre de 2026)

El tema claro usa ahora una paleta cálida mate sin superficies blancas puras. Los tokens de fondo, superficie, línea, texto, acento, foco y sombra se mantienen coherentes con la jerarquía del tema oscuro; los componentes comparten radios, grosores de borde, espaciado y estructura, mientras que cambian únicamente las tonalidades. La paleta se comprueba con la auditoría de contraste incluida en el proyecto.

Las notificaciones reutilizan la implementación `letter-stamp.has-image`. El renderizador toma el identificador de carta de `letter_id` (no el identificador propio de la notificación), conserva `sender_id`, valida la ruta de la primera imagen y deja que el observador de miniaturas solicite una URL privada firmada al entrar en pantalla. Se mantiene el fallback del sello y la recuperación del recurso al volver al viewport. No se introdujeron accesos públicos al bucket ni se alteró el esquema de datos.

La carta de cumpleaños se entrega en la conversación como texto independiente listo para copiar en «Escribir carta»; no se crea ni se envía automáticamente una carta dentro de la cuenta.

Validación local v55: 326 pruebas automatizadas; 24 combinaciones de contraste en ambos temas; verificación estructural e imports correcta; build de GitHub Pages correcto. Cobertura Node.js de `assets/js`: 34,48 % de líneas, 52,75 % de funciones y 56,96 % de ramas. No se ejecutó una prueba E2E de navegador real en esta sesión.


## Guardado fiable y herramienta de imagen responsive v56 (29 de noviembre de 2026)

El autoguardado local continúa persistiendo cada cambio en el dispositivo, mientras que las peticiones remotas se agrupan con un debounce de 3,2 segundos y un intervalo automático mínimo de 8 segundos. La cola por cuenta procesa los borradores pendientes de forma serial. Cuando `letters-api` devuelve HTTP 429 (`RATE_LIMITED`), el cliente conserva la copia local, lee `retryAfterSeconds` o `Retry-After` y programa un reintento con la instantánea más reciente. El identificador idempotente de una nueva carta se persiste antes de crearla, evitando duplicados si la creación remota se confirma pero el guardado posterior debe reintentarse. No se muestra el aviso genérico de error ni se envía una ráfaga al recuperar conexión. Los límites de producción no se modifican.

La herramienta «Imagen» del editor conserva su icono y su etiqueta dentro del botón en escritorio, tablet y móvil. El ancho, alto, flex-basis, padding y caja del icono están definidos de forma explícita; en móvil el grupo de herramientas puede pasar a varias filas sin recortar la etiqueta ni permitir que sobresalga del botón.

No se requieren migraciones SQL ni nuevos despliegues de Edge Functions para estos cambios de frontend. Los errores ajenos a la limitación 429 conservan el tratamiento de error correspondiente. Consulta `docs/DRAFT_SYNC.md` para el contrato y las reglas de reintento.


## Editor nuevo y corrección responsive v57 (29 de noviembre de 2026)

Al pulsar «Escribir carta» en la navegación —incluso cuando el enlace ya está activo— se inicia una composición vacía con un `creationRequestId` y una clave local nuevos. El contenido que estuviera en el editor anterior se persiste y queda en la cola de sincronización; para reanudarlo se utiliza la acción «Seguir escribiendo» desde Borradores. La sincronización tardía compara identidades no vacías: dos editores con `letterId = null` no se consideran la misma composición. Al completar la sincronización anterior se retira únicamente su emergencia, sin borrar la recuperación de otro editor que siga activo.

El botón «Imagen» usa una cuadrícula interna de dos columnas, una para el SVG de 18 px y otra para la etiqueta. El mismo contrato de ancho, caja y desbordamiento se aplica en escritorio, tablet y móvil; se eliminó la antigua regla móvil contradictoria de 44 px que ocultaba/reintroducía el texto según el orden de las hojas de estilo.

Esta entrega solo modifica el frontend y sus pruebas. No requiere migraciones, no despliega Edge Functions y no modifica borradores ni otros datos de Supabase.


## Metadatos de cartas y limpieza de pruebas residuales v58 (29 de noviembre de 2026)

Las tarjetas de correspondencia muestran en la línea `.letter-info small` el nombre de la otra persona y la fecha completa con hora y minutos. El timestamp se representa mediante `<time datetime="…">`, evitando repetir la fecha en una segunda columna. El formato utiliza el idioma `es-CO` y la zona horaria local del navegador mediante el formateador compartido.

**Actualización de repositorios existentes:** la distribución v57/v58 no contiene `tests/v52-password-notifications-drafts.test.mjs`. Si se extrajo un ZIP sobre una carpeta Git existente, la extracción no borra archivos antiguos que ya estaban en el repositorio. El log de GitHub aportado muestra que ese archivo residual añade 19 pruebas antiguas (353 en total frente a las 334 de la distribución v57) y provoca 14 fallos por expectativas ya sustituidas. Retíralo del repositorio con `git rm tests/v52-password-notifications-drafts.test.mjs`; no desactives `npm test` ni elimines el gate de GitHub Actions.

Verificación local v58: `npm test`, `npm run check`, `npm run check:contrast`, `npm run build:pages` y `npm run test:coverage`. No se necesitan cambios de Supabase, migraciones SQL ni despliegues de Edge Functions.


### Aclaración CI v58: limpieza de pruebas antiguas

La verificación `npm run check` detecta de forma explícita `tests/v52-password-notifications-drafts.test.mjs` cuando queda en una carpeta Git existente después de extraer una versión más reciente. El error muestra el comando `git rm` correspondiente. No se ha desactivado `npm test`, no se han omitido pruebas y no se ha debilitado el pipeline de GitHub Pages.

Los buffers temporales al editar cartas enviadas ahora se mantienen exclusivamente en IndexedDB (`editingSent: true`, `pendingSync: false`). Nunca se incluyen en la emergencia general ni en la cola de sincronización de borradores.

Validación actualizada de esta entrega v58: 349/349 pruebas automatizadas, verificación de 143 archivos y 36 módulos JavaScript, auditoría de 24 combinaciones de contraste, build de GitHub Pages y cobertura aprobada (37,12 % líneas; 52,41 % funciones; 55,52 % ramas). No se ejecutaron pruebas dinámicas contra datos de producción ni se desplegaron funciones o migraciones.


## Corrección de contraste en el estado de entrega v59 (29 de noviembre de 2026)

GitHub Actions ejecutó las 68 pruebas de Playwright de accesibilidad y detectó que `.delivery-status` no alcanzaba WCAG AA dentro del papel de carta del tema claro. El color anterior `#657565` se había auditado contra el fondo blanco legado `#fffdf8`, mientras que `theme-light-polish.css` asigna al papel cálido el fondo real `#eee3d7`. Se cambió el primer plano claro a `#4d614d`, con una relación de contraste aproximada de 5,30:1 sobre ese fondo. El tono verde de estado se conserva y la regla del tema oscuro no cambia.

La regresión queda cubierta por una prueba unitaria que vincula el color del estado con el fondo cálido real y comprueba el umbral 4,5:1. La validación E2E debe confirmar las 68 pruebas en GitHub Actions; no se desactivó ni se redujo el gate WCAG. No se necesitan cambios de Supabase, migraciones SQL ni despliegues de Edge Functions.


## Ajuste responsive de miniaturas en Notificaciones v60 (29 de noviembre de 2026)

Los sellos con imagen de `notification-item` conservan ahora las mismas dimensiones que los sellos de `letter-card`: 42 × 42 px en escritorio y tablet, y 38 × 38 px en móvil (hasta 720 px). La regla flexible de las notificaciones se limita a `.notification-content`; ya no se aplica indiscriminadamente a todos los `div` hijos, por lo que la miniatura no puede crecer hasta el ancho base de 180 px del texto. El recorte de imagen continúa usando `object-fit: cover` dentro del sello y la carga privada no cambia.

La regresión queda cubierta con pruebas que comparan los tamaños entre tarjetas y notificaciones y verifican que el layout flexible no afecte al sello. No se necesitan cambios en Supabase, migraciones SQL ni despliegues de Edge Functions.

## Estabilidad del desplazamiento al leer cartas en móvil v61 (29 de noviembre de 2026)

Se eliminan dos cambios de DOM que podían producir pequeños saltos durante la lectura: el recibo «Leída el…» ya no reconstruye todo el papel y el observador de imágenes ya no retira la URL privada ni vuelve a poner el marco en estado de carga al salir del viewport. Las imágenes conservan su tamaño una vez decodificadas; la carga diferida inicial se mantiene y se promueve a eager cuando la imagen se aproxima al área visible. El desplazamiento manual no se bloquea ni se fuerza a una posición determinada.

Las pruebas de regresión verifican que marcar una carta como leída solo actualice el texto del estado de entrega y que el observador no desmonte imágenes ya cargadas. No se requieren cambios en Supabase, migraciones SQL ni despliegues de Edge Functions.

## Botones persistentes para mostrar contraseñas v63 (29 de noviembre de 2026)

Se restauran controles propios para mostrar y ocultar la contraseña en todos los campos de acceso, registro, recuperación, frases secretas de copias protegidas y seguridad de la cuenta. Cada botón es `type="button"`, está asociado al input por `aria-controls`, expone su estado mediante `aria-pressed` y actualiza su nombre accesible entre «Mostrar contraseña» y «Ocultar contraseña». El evento se delega desde el contenedor estable de la aplicación, por lo que permanece operativo aunque las vistas se reconstruyan; cada clic alterna entre `password` y `text` sin borrar el valor ni cambiar las reglas de validación. Los botones cuentan con iconos de ojo/ojo tachado, foco visible, área de toque móvil y estilos para ambos temas. No se requieren cambios en Supabase, migraciones SQL ni despliegues de Edge Functions.

Validación local v63: `npm test` (366/366), `npm run check` (144 archivos y 37 módulos JavaScript), `npm run check:contrast` (24 combinaciones de ambos temas), `npm run build:pages` y `npm run test:coverage` (55,74 % de ramas, 54,55 % de funciones y 39,22 % de líneas). No se ejecutó una sesión E2E interactiva en navegador. No se alteraron workflows ni umbrales de CI; no se ejecutaron migraciones o despliegues de Supabase.


## Notificaciones en tiempo real, carga de imágenes y estados transaccionales v64 (29 de noviembre de 2026)

El parche de remediación actualiza la bandeja mediante `AdaptivePoller` autenticado, con lectura inicial inmediata, intervalo de 30 s mientras hay actividad y 2 min tras 90 s de inactividad. El sondeo se detiene con la pestaña oculta o sin conexión y se despierta al recuperar foco/conectividad. Cada lectura pasa por `letters-api` y `requireSession`; el cliente no abre WebSockets ni recibe tópicos públicos. Este cambio reduce la inmediatez a un máximo aproximado del intervalo configurado, pero elimina la posibilidad de observar o inyectar señales en tópicos Broadcast públicos.

El Broadcast público de notificaciones queda retirado en el parche local. La aplicación usa sondeo autenticado y conserva la consulta de notificaciones y sus permisos; la contrapartida es que la actualización entre sesiones puede tardar hasta el intervalo activo de 30 s. Realtime privado se considera una evolución aparte y exige un emisor JWT/JWKS confiable; no se habilita solo cambiando `private: true`. Consulta `docs/REALTIME_AUTH_BRIDGE.md`.

Las miniaturas de cartas y notificaciones se firman en lotes de hasta 12 elementos por petición, con validación de participantes y rutas en el backend; los sellos siguen siendo miniaturas privadas 96×96, los avatares 256×256 y las imágenes de lectura se sirven transformadas hasta 1200×1200 cuando Storage admite transformaciones. Se adelanta la preparación de imágenes con un margen de viewport mayor y se establece preconnect al proyecto Supabase. Los `select` usan una flecha SVG controlada con espacio interior uniforme. Los avisos de acciones largas conservan el spinner y cambian el texto por etapas (compresión, preparación, subida, sincronización y confirmación).

**Despliegue requerido para retirar Realtime:** primero aplicar y validar las migraciones de endurecimiento en un entorno aislado; después desplegar `letters-api` y publicar el frontend actualizado. Para el recolector automático de Storage también se debe desplegar `media-cleanup-worker` y configurar el secreto `NR_MEDIA_CLEANUP_TOKEN` tanto en Supabase Edge Functions como en el Environment `supabase-media-cleanup` de GitHub Actions, además de la URL y publishable key. No desplegar solo una mitad del cambio; seguir `docs/SYNC_RELEASE_RUNBOOK.md`.


### HTML y alternativas de imágenes

Las cartas admiten una descripción alternativa opcional al insertar imágenes. Una descripción vacía conserva el valor `alt=""` para imágenes decorativas; el servidor valida la ruta privada, vuelve a firmar la imagen y conserva únicamente dimensiones positivas dentro del límite permitido. Las fechas se representan con `time[datetime]` cuando el valor puede interpretarse y se utiliza texto normal cuando no existe una fecha válida.


## Auditoría y mejoras de semántica HTML v66 (29 de noviembre de 2026)

Esta entrega aplica las correcciones HTML pendientes de la auditoría: la página `404.html` ya ofrece un encabezado y un enlace de retorno sin una redirección inmediata que impida leer el contexto; el selector de códigos de recuperación oculta conjuntamente el control y su etiqueta hasta que esté disponible; la lista completa de resultados ya no es una región viva y los cambios de búsqueda se anuncian mediante el estado resumido; y se retiraron los atributos `align` obsoletos del README. Se conserva el marcado semántico de las tarjetas, encabezados del editor y del diálogo, enlaces internos nativos, fechas mediante `time[datetime]`, formularios POST y las etiquetas visibles que ya se habían corregido en la versión anterior.

Las imágenes de cartas conservan la alternativa textual opcional que escribe la persona autora. Una alternativa vacía sigue siendo `alt=""` para imágenes decorativas. `letters-api` valida cada dimensión positiva (máximo 2048 px) de forma independiente, vuelve a firmar la ruta privada y mantiene las dimensiones válidas al emitir el HTML de lectura; se conserva la comprobación de sesión, carta base, hilo y propietario. Los avatares mantienen dimensiones intrínsecas declaradas. No se inventaron variantes `srcset` que no existan en Storage y se conserva la inicialización síncrona del tema para evitar un cambio de tema al primer render.

**Supabase:** `letters-api` se desplegó directamente y se verificó como **v18 ACTIVE**; `auth-api` permanece en v11 ACTIVE y `verify_jwt=false` en ambas funciones por el modelo de sesión opaca personalizado. El despliegue incluyó `source/index.ts`, `_shared/core.ts`, `_shared/storage.ts` y `source/deno.json`. No se aplicaron migraciones, no se cambiaron tablas ni políticas, y no se añadieron secretos. Para repetir manualmente el despliegue desde la raíz del repositorio, el comando CLI equivalente es `supabase functions deploy letters-api --project-ref tiqbmuubpbmxqvtkcdhq`.

Validación local v66: `npm test` (387/387), `npm run check` (144 archivos requeridos y 40 módulos JavaScript), `npm run check:contrast` (24 combinaciones), `npm run build:pages`, `npm run test:coverage` (55,66 % de ramas, 55,51 % de funciones y 42,75 % de líneas) y `node --check` para todos los módulos de `assets/js`. El despliegue remoto confirmó el empaquetado de la función y la versión activa. No se ejecutaron pruebas E2E de Playwright ni `deno check` en el entorno local porque esas herramientas no están instaladas; tampoco se efectuó una prueba funcional con dos sesiones reales.

### Refinamiento HTML y accesibilidad v67 (30 de noviembre de 2026)

El campo de descripción alternativa de las imágenes se solicita en un diálogo accesible de la aplicación, con etiqueta visible, límite de 300 caracteres, control de foco y cancelación sin modificar el borrador. Un valor vacío se conserva como `alt=""` para imágenes decorativas. La validación de URL firmadas de lectura de Storage se centralizó en `getPrivateMediaReadUrl`, que solo admite HTTPS del proyecto configurado y las rutas firmadas `object/sign` y `render/image/sign` del bucket privado. La misma allowlist se utiliza en saneamiento, sellos, miniaturas y exportaciones.

Las tarjetas ahora tienen encabezados HTML reales (`h3`) que contienen el botón de apertura sin introducir encabezados dentro del botón; las colecciones de notificaciones son listas nativas (`ul`/`li`). Se añadió un enlace de salto al contenido principal, una directiva `noindex, nofollow` al shell privado y se conservó una sola región `<main>` en cada exportación HTML completa, incluida la salida de impresión/PDF. Los iconos de navegación y de los encabezados de Configuración son decorativos y están ocultos a tecnologías de asistencia cuando su texto asociado ya proporciona el nombre; los controles iconográficos mantienen nombres accesibles.

No se fabrican `srcset`/`sizes`: las variantes firmadas disponibles corresponden a contextos de tamaño y uso diferentes, pero la aplicación no entrega una familia de candidatos equivalentes lista para selección responsiva por el navegador. Las imágenes mantienen dimensiones intrínsecas conocidas, carga diferida y prioridad según su función. La carga síncrona de `theme-boot.js` se conserva para aplicar el tema antes del primer render.

**Validación local v67:** `npm test` (394/394), `npm run check` (144 archivos requeridos y 40 módulos JavaScript), `npm run check:contrast` (24 combinaciones) y `npm run build:pages` pasaron. `npm run test:coverage` también pasó: 55,84 % de ramas, 55,68 % de funciones y 42,21 % de líneas de `assets/js`. Se validaron con `lxml` diez plantillas/vistas y exportaciones generadas: sin errores de parseo, identificadores duplicados ni etiquetas huérfanas; cada documento completo comprobado tiene una sola región `<main>` y un `<h1>`. Las pruebas de navegador/Playwright, Nu HTML Checker y `deno check` no se ejecutaron en este entorno. La función remota `letters-api` no requería cambios en esta iteración y se mantuvo en v18 ACTIVE, verificada al cierre.


### Estado de lectura de notificaciones al abrir cartas v68 (30 de noviembre de 2026)

Al abrir una notificación desde su tarjeta se actualizan dos recibos independientes: el estado de lectura de la carta (`letter_user_state`) y el estado de la notificación (`notifications.read_at`). Antes solo se actualizaba el primero, por eso el botón «Marcar leída» podía reaparecer al volver a la bandeja. Ahora la tarjeta contiene un botón de apertura accesible que llama a `notification:read` y abre la carta en paralelo. El botón manual «Marcar leída» utiliza el mismo controlador.

La interfaz aplica el estado leído de forma optimista, invalida las vistas almacenadas en caché y agrupa clics repetidos sobre la misma notificación. Mientras el servidor confirma la operación, las consultas de ruta no pueden restaurar un estado anterior. Si la API rechaza la actualización, se revierte el cambio local y se muestra el error. Los resultados de la apertura y del recibo se esperan conjuntamente para evitar rechazos sin gestionar si falla una de las dos operaciones. Se mantienen la lista semántica de notificaciones, los tamaños responsive del sello, las imágenes privadas y los contratos `data-action`, `data-notification-id` y `data-letter-id`.

**Supabase:** `letters-api` v18 remoto expone `notification:read`, valida la sesión opaca y limita el `UPDATE` al `user_id` autenticado. El Broadcast público todavía existe en esa versión remota; el parche local elimina su emisión y recepción, y usa `AdaptivePoller`. Para activarlo se requiere desplegar el backend y el frontend compatibles después de validar las migraciones y el contrato RPC. `auth-api` permanece en v11. Se conserva `verify_jwt=false` porque la función valida la sesión personalizada dentro del handler.

**Validación local v68:** `npm test` (402/402), `npm run check` (144 archivos requeridos y 40 módulos JavaScript), `npm run check:contrast` (24 combinaciones) y `npm run build:pages` pasaron. `npm run test:coverage` pasó con 56,24 % de ramas, 56,64 % de funciones y 42,65 % de líneas de `assets/js`. La prueba visual E2E de dos cuentas y `deno check` no se ejecutaron en este entorno. El entorno local utilizó Node 22.16.0/npm 10.9.2, mientras `.nvmrc` especifica Node 24.22.3/npm 11.19.1.


## Descarte masivo de borradores y contexto de carpetas v71 (1 de diciembre de 2026)

La sección Borradores incorpora «Descartar todos los borradores» con confirmación explícita. Los borradores remotos propios se mueven a Papelera (no se purgan); los borradores y respuestas que solo existen en el dispositivo se limpian de IndexedDB y del respaldo de emergencia. Las ediciones temporales de cartas ya enviadas (`editingSent: true`) quedan excluidas. Antes de modificar contenido se esperan las escrituras locales pendientes de respuestas, se drena la cola de sincronización, se leen de forma estricta las copias locales y se enumera toda la carpeta remota; si falla la lectura o se supera el límite seguro de 800 IDs remotos por operación, no se inicia el movimiento masivo. Las llamadas usan lotes de hasta 100 IDs, y las copias locales solo se eliminan después de confirmar el resultado remoto; los elementos fallidos se conservan.

Las carpetas Buzón, Enviadas y Favoritos ahora muestran el mismo bloque contextual que Borradores, Archivo y Papelera, con modificadores visuales diferenciados por carpeta. Todos los estados de los enlaces de la aplicación (`link`, `visited`, `hover`, `focus` y `active`) reciben `text-decoration: none` desde la última hoja CSS.

**Supabase:** `letters-api` v18 ya contiene `draft:trash:bulk`, valida la sesión personalizada, verifica que cada carta sea un borrador creado por la cuenta actual y limita cada llamada a 100 IDs. No se añadieron tablas, columnas, políticas ni secretos, y no se requiere desplegar Edge Functions. `letters-api` permanece en v18 ACTIVE y `verify_jwt=false` porque la sesión opaca se valida dentro del handler. El límite de seguridad del endpoint es de ocho llamadas de esta operación por ventana, por lo que el cliente procesa como máximo 800 IDs por acción y aborta antes de mutar si hay más.

Validación local v71: `npm test` (406/406), `npm run check` (144 archivos requeridos y 41 módulos JavaScript), `npm run check:contrast` (24 combinaciones), `npm run build:pages` y `node --check` de los módulos JavaScript modificados pasaron. El entorno ejecutó Node 22.16.0/npm 10.9.2 aunque `.nvmrc` y `package.json` requieren Node 24.22.3/npm 11.19.1. No se ejecutó una acción destructiva real contra cartas de producción ni una prueba E2E de dos cuentas en navegador; los movimientos remotos se probarán al usar el botón en la aplicación con una sesión autenticada.


## Fortalecimiento de JavaScript, sesiones y operaciones asíncronas v72 (1 de diciembre de 2026)

Se incorpora `npm run lint:js` al chequeo `npm run check`. El analizador usa Acorn 8.15 incluido con su licencia, sin añadir dependencias de ejecución ni descargas durante la validación. Comprueba parseo de módulos, referencias no definidas, candidatos evidentes de promesas flotantes y complejidad ciclomática. Las referencias no definidas y promesas flotantes detectadas bloquean el chequeo; la complejidad se presenta como advertencia para permitir una extracción gradual por cohesión. En la validación de esta entrega se analizaron 46 módulos, sin referencias no definidas ni candidatos de promesas flotantes; quedaron 34 avisos de complejidad para refactorizar por etapas.

Se documenta la propiedad de los grupos de estado y su ciclo de vida en `docs/JS-STATE-OWNERSHIP.md`; los contratos asíncronos, los errores que pueden ignorarse y los fallos que deben propagarse están en `docs/JS-ASYNC-ERROR-CONTRACTS.md`; el inventario de sinks y la frontera única de sanitización están en `docs/JS-HTML-SINKS.md`. Se mantiene la composición actual de `AppController`, se aislaron casos de uso de persistencia/sincronización de borradores, notificaciones, Push y avatar, y se conservaron los renderizados parciales. Los `MutationObserver` de miniaturas e imágenes agrupan `MutationRecord.addedNodes` y coalescen el procesamiento en microtareas.

Las operaciones autenticadas de notificaciones, preferencias, sesiones, edición de cartas, borradores y medios capturan una instantánea de sesión (`userId`, `sessionId`, `sessionEpoch`) y verifican su vigencia antes de aplicar efectos. `OperationRegistry` reemplaza y cancela operaciones anteriores del mismo recurso; la invalidación central detiene el polling, aborta operaciones, limpia cachés privadas y desmonta listeners/observers. `init()` es idempotente y `destroy()` permite desmontar y reiniciar el ciclo de la aplicación. El cliente HTTP mantiene un límite temporal hasta completar la lectura del cuerpo, admite `AbortSignal`, respeta `Retry-After` y no repite escrituras; un reintento 401 no puede cambiar de identidad entre cuentas. Las subidas privadas tienen cancelación y validación de origen.

Las rutas estrictas de IndexedDB distinguen ausencia de fallo real. La limpieza por cuenta bloquea nuevas escrituras, espera las ya admitidas, confirma el borrado en una transacción y propaga fallos; el cierre de sesión y de conexiones se realiza incluso cuando la limpieza local queda incompleta, sin declarar éxito falso. Se corrigió además una referencia no definida en la acción de restaurar una carta y se protegió `editDraft()` frente a respuestas tardías de otra sesión.

**Supabase:** no se modificaron funciones Edge, tablas, políticas, migraciones ni secretos. `letters-api` permanece en v18 ACTIVE y `auth-api` en v11 ACTIVE; las acciones existentes siguen validando la sesión opaca personalizada.

**Validación local v72:** `npm run lint:js` (46 módulos; 0 errores de referencias y 0 candidatos de promesas flotantes; 34 avisos de complejidad), `npm test` (433/433), `npm run check` (144 archivos requeridos y 45 módulos verificados), `npm run build:pages` y `npm run test:coverage` pasaron. Cobertura de `assets/js`: 43,27 % de líneas, 57,74 % de funciones y 56,01 % de ramas; se superan los mínimos configurados. El entorno de esta ejecución utilizó Node 22.16.0/npm 10.9.2 frente al requisito declarado Node 24.22.3/npm 11.19.1. No se ejecutó una prueba E2E con dos sesiones reales ni una matriz de navegadores; tampoco se realizaron operaciones destructivas en producción.

## Refuerzo gradual de JavaScript y aislamiento por sesión v73 (1 de diciembre de 2026)

Esta etapa amplía las protecciones de v72 sin reescribir la composición actual de la aplicación. `captureSessionSnapshot()` e `isCurrentSession()` se aplican también al inicio de respuestas, al envío y al guardado de ediciones de cartas enviadas; una respuesta o un error que regresa después de cambiar de usuario/sesión se descarta y no actualiza el estado, el DOM ni los avisos de la cuenta nueva. El `OperationRegistry` sigue coordinando la cancelación por recurso y la invalidación común por cambio de sesión.

El caso de uso de movimiento masivo de borradores se separa en `draft-bulk-actions-service.js`: recibe identificadores, repositorio y señal de cancelación, realiza lotes acotados y devuelve `movedIds`/`failedIds`; no modifica `AppState` ni renderiza. `DraftController` mantiene la propiedad del estado, persistencia local, progreso y mensajes. Se preservan los contratos públicos previos y se mantiene el límite del endpoint remoto (100 IDs por lote y rate limit de seguridad) sin cambiar Supabase.

Los servicios de dominio de persistencia, sincronización, notificaciones, Push y avatar mantienen operaciones de caso de uso separadas de la presentación. Se conserva una frontera única de sanitización en `utils/dom.js`, una lista documentada de sinks HTML y pruebas con contenido hostil. El observador de mutaciones procesa nodos añadidos y agrupa trabajo; `init()` es idempotente y `destroy()` desmonta recursos para permitir reinicio. La limpieza privada invalida operaciones y detiene conexiones incluso si IndexedDB informa un fallo; el fallo local se comunica expresamente y no se presenta como una eliminación completa.

El cliente HTTP conserva el timeout durante la lectura íntegra del cuerpo, admite cancelación, respeta `Retry-After` y no cambia de identidad al reintentar un 401. Las cargas de medios aceptan `AbortSignal` y timeout. Se mantiene la diferencia entre ausencias/cancelaciones esperables y fallos que comprometen persistencia o privacidad; los contratos y la propiedad de estado están documentados en `docs/JS-STATE-OWNERSHIP.md`, `docs/JS-ASYNC-ERROR-CONTRACTS.md` y `docs/JS-HTML-SINKS.md`.

**Validación local v73:** `npm test` (439/439), `npm run lint:js` (47/47 archivos parseados; 0 errores de referencias indefinidas; 0 candidatos de promesas flotantes; 35 avisos de complejidad no bloqueantes), `npm run check` (144 archivos requeridos y 46 módulos runtime verificados), `npm run check:contrast` (24 combinaciones), `npm run build:pages` y `npm run test:coverage` completados. Cobertura de `assets/js`: 43,46 % de líneas, 58,29 % de funciones y 56,74 % de ramas, por encima de los mínimos configurados. Las advertencias de complejidad quedan para extracciones posteriores por cohesión, no se forzó una división por tamaño.

El entorno de ejecución utilizado fue Node 22.16.0/npm 10.9.2, mientras el proyecto declara Node 24.22.3/npm 11.19.1. No se ejecutó un E2E de dos sesiones autenticadas en navegador real ni una matriz completa de dispositivos. No se ejecutaron operaciones destructivas, SQL, migraciones, cambios de políticas, secretos ni despliegues de Supabase; `letters-api` v18 y `auth-api` v11 permanecen sin cambios.


## Contratos, sesión y cachés acotadas v74 (1 de diciembre de 2026)

Las fronteras de `LetterRepository` ahora validan el shape mínimo de páginas, settings, sesiones y permisos temporales de carga antes de exponer las respuestas a los controladores. `SessionService.setSession()` valida credenciales y usuario antes de cambiar estado. Las respuestas incompletas se propagan como errores de contrato explícitos, sin transformarse en listas vacías ni preferencias silenciosamente predeterminadas.

El almacenamiento de tokens está encapsulado en `SessionTokenStorage`: el access token permanece en memoria; el refresh token se guarda solo en `sessionStorage`, acotado a la pestaña y eliminado/rotado al cambiar sesión. Esta decisión permite restaurar tras recargar pero no protege contra XSS, porque JavaScript del mismo origen puede leer sessionStorage. Si el navegador lo bloquea, la sesión funciona en memoria y no sobrevive a la recarga. La promesa de renovación queda ligada a epoch, sessionId, refresh token y referencia de operación; un `finally` antiguo no puede borrar una operación de la identidad nueva.

Los renderizadores usan `settings.time_zone` al presentar fechas. El identificador se valida con `Intl.DateTimeFormat`; valores inválidos vuelven a `America/Bogota`. Las exportaciones usan la misma zona. Las descargas Blob pasan por `startBlobDownload()`: el click se dispara antes de programar la revocación 15 segundos después. Las miniaturas privadas usan un LRU limitado a 160 entradas y respetan el vencimiento firmado; la invalidación de sesión vacía esa caché. El teardown de `AppView` libera referencias de avatar sin impedir una inicialización posterior de la misma instancia.

Se incorpora `check:modules` a `npm run check`: analiza import/export estáticos y dinámicos locales entre los módulos JS, informa referencias sin resolver y ciclos. Un flujo programado mensual revisa dependencias de desarrollo con `npm audit`/`npm outdated`; no se añaden dependencias runtime. La coalescencia de IndexedDB no se amplía sin perfil de navegador y pruebas de flush en almacenamiento real: las escrituras ya están agrupadas por el debounce del editor y el borrado estricto espera/flush de las escrituras pendientes.

Validación v74: `npm test` (449/449), `npm run lint:js` (51/51 archivos parseados, 0 errores, 0 candidatos de promesas flotantes y 36 avisos de complejidad no bloqueantes), `npm run check:modules` (129 archivos JS, 203 dependencias locales, 0 referencias sin resolver y 0 ciclos), `npm run check` (144 archivos requeridos), `npm run check:contrast` (24 combinaciones) y `npm run build:pages` pasaron. Cobertura de `assets/js`: 45,01 % de líneas, 56,36 % de funciones y 57,90 % de ramas. El entorno utiliza Node 22.16.0/npm 10.9.2, mientras el proyecto declara Node 24.22.3/npm 11.19.1.

Se añadió `tests/browser/capability-matrix.html` y `docs/JS-BROWSER-CAPABILITY-MATRIX.md` para IndexedDB, Web Crypto, upload simulado, detección de Push, impresión y descarga. Se intentó ejecutar Chromium headless local 144.0.7559.96 en viewport vertical; el proceso no completó `--dump-dom` y no produjo resultados, así que no se declara ninguna matriz de navegador superada. Firefox y Safari/iOS/Android no estaban disponibles. `npm run test:integration` se ejecutó y omitió la única prueba de dos cuentas por falta de variables de un proyecto aislado; no se usó producción. `npm audit --audit-level=high` no pudo consultar el registro por error DNS `EAI_AGAIN registry.npmjs.org`; el workflow mensual `javascript-dependency-audit.yml` mantiene esta revisión programada para CI con conexión. No se añadieron dependencias runtime, no se modificaron datos reales ni se hicieron cambios en Supabase.


## Correspondencia con imágenes independientes y avisos voluntarios v75 (11 de diciembre de 2026)

El botón `delete-all-drafts` solo se muestra cuando la lista tiene borradores remotos, respuestas locales, una vista previa local o páginas adicionales por cargar; durante la carga no reutiliza datos obsoletos. En el lector, las imágenes privadas firmadas se presentan como controles ampliables y abren un diálogo modal con cierre por botón, Escape o clic en el fondo. La barra superior móvil combina la marca `NUESTRO RINCÓN` con el nombre de la pestaña activa; el enlace de la marca lleva a Inicio.

Las cartas y respuestas pueden consistir exclusivamente en imágenes privadas. Al adjuntar la primera imagen a una carta nueva, se registra antes un borrador provisional vacío para obtener el ID que delimita la ruta privada; el servidor solo permite ese cuerpo vacío cuando el cliente envía explícitamente `allowEmptyForMedia`. Envío, respuesta y edición siguen rechazando cuerpos sin texto ni imágenes válidas.

Configuración incorpora el número propio de WhatsApp y un consentimiento desactivado por defecto. El backend solo revela el teléfono de la pareja cuando esa cuenta activa el permiso. Después de enviar una carta o respuesta, el `nr-dialog` pregunta si se desea abrir WhatsApp con un aviso genérico, sin título ni cuerpo de la correspondencia; la persona todavía debe confirmar el envío en WhatsApp. El perfil se vuelve a consultar antes de mostrar el aviso para no reutilizar un permiso retirado que haya quedado en memoria.

**Estado de activación (11 de diciembre de 2026):** la migración `20261211063843_whatsapp_contact_sharing.sql` ya está aplicada en Supabase y `letters-api` v19 está activa. Falta publicar este frontend para mostrar el formulario y el diálogo en GitHub Pages; después, cada cuenta debe registrar su número y decidir si lo comparte. Consulta [`WHATSAPP_CONTACTS.md`](WHATSAPP_CONTACTS.md).

**Validación local v75:** `npm test` (465/465), `npm run check` (53 archivos parseados por el linter, 0 errores y 0 candidatos de promesas flotantes; 38 avisos de complejidad no bloqueantes; 134 módulos JS en el grafo, 208 dependencias locales y 0 ciclos), `npm run check:contrast` (24 combinaciones) y `npm run build:pages` se ejecutaron en Node 22.16.0/npm 10.9.2. El proyecto declara Node 24.22.3/npm 11.19.1; la comprobación Deno y la matriz real de navegadores/dispositivos quedan para CI y pruebas físicas.

## Correcciones de lightbox, borradores y WhatsApp v77 (11 de diciembre de 2026)

El cierre `letter-image-lightbox-close` alinea el glifo en el centro del botón y el visor bloquea el scroll del documento también en gestos táctiles sobre dispositivos móviles. La cabecera móvil vuelve a mostrar el título normal de la sección, sin sustituirlo por la marca y el nombre de pestaña.

El editor añade un párrafo editable después de insertar la primera imagen. Se permite crear un borrador provisional sin texto únicamente cuando `allowEmptyForMedia` está activado para obtener el identificador antes de subir la imagen; el envío sigue requiriendo texto o imágenes válidas.

La configuración ofrece un diálogo `nr-dialog` al iniciar sesión cuando falta el teléfono propio, con acceso directo a `whatsapp-contact-card` o la opción de posponer. No se exige compartir el número.

**Correcciones de producción Supabase (11 de diciembre de 2026):** `letters-api` v20 corrige la validación E.164 y permite el borrador provisional para cargas de imagen. La migración `20261211065552_separate_draft_autosave_rate_limit.sql` crea el grupo `draft` con límite de 90 operaciones por usuario/minuto; el grupo `write` conserva 30/minuto. Se mantiene el espaciado de autoguardado del cliente.

**Validación local v77:** 465 pruebas automatizadas, `npm run check`, `npm run check:contrast` (24 combinaciones), cobertura y `npm run build:pages`; entorno local Node 22.16.0/npm 10.9.2 frente al requisito declarado Node 24.22.3/npm 11.19.1.
