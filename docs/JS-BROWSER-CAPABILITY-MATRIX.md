# Matriz de capacidades del navegador

## Alcance del harness

`tests/browser/capability-matrix.html` contiene una comprobación interactiva que puede servirse desde la raíz del proyecto con un servidor HTTP local y abrirse en el navegador objetivo. Informa del `userAgent`, viewport y resultado por capacidad.

| Área | Qué comprueba el harness | Qué no afirma |
|---|---|---|
| IndexedDB | Abrir base temporal, crear object store, escribir, leer, cerrar y borrar. | No representa carga real de datos ni cuota de almacenamiento del dispositivo. |
| Web Crypto | SHA-256 y ciclo AES-GCM de cifrado/descifrado. | No prueba recuperación real ni acceso a secretos de producción. |
| Upload privado | Ejecuta `uploadPrivateMedia()` con `fetch` simulado y comprueba URL, método PUT y tipo de resultado. | No sube nada a Supabase Storage ni prueba permisos, redes móviles o expiración real de una URL. |
| Push | Detecta `ServiceWorker`, `PushManager` y `Notification`, y registra el permiso actual. | No solicita permisos, no crea una suscripción, no envía push ni prueba entrega en segundo plano. |
| Impresión | Detecta `window.print`. | No abre el diálogo ni comprueba impresoras/PDF del sistema. |
| Descargas | Ejecuta el inicio del click de descarga y la revocación diferida del object URL. | El harness no certifica que el gestor de descargas haya guardado el archivo en disco. |

Los resultados `supported: false` de Push o impresión son resultados de capacidad del navegador, no fallos del harness. El harness nunca solicita permisos ni llama al servicio de producción.

## Estado de ejecución de esta entrega

| Navegador / dispositivo | Resultado |
|---|---|
| Chromium headless local, viewport vertical 360 × 800 | No completado: el proceso se inició, pero `--dump-dom` agotó el tiempo y no produjo DOM. |
| Chromium headless local, viewport horizontal 800 × 360 | No ejecutado, porque el primer arranque no llegó a completar la página. |
| Chrome / Edge de escritorio con UI | Pendiente de navegador interactivo. |
| Firefox de escritorio | No disponible en el entorno. |
| Safari macOS | No disponible en el entorno. |
| Safari iOS / iPadOS | No disponible; requiere dispositivo o runner remoto. |
| Chrome Android | No disponible; requiere dispositivo o runner remoto. |

La matriz de esta entrega es, por tanto, una **herramienta de comprobación preparada**, no una certificación multiplataforma. La versión de Chromium detectada localmente era 144.0.7559.96, pero la ejecución no llegó a entregar resultados y no se cuenta como prueba pasada.

## Ejecución manual

1. Desde la raíz del proyecto, iniciar un servidor estático local: `python3 -m http.server 8000`.
2. Abrir `http://127.0.0.1:8000/tests/browser/capability-matrix.html` en cada navegador/dispositivo.
3. Repetir en orientación vertical y horizontal; registrar el `userAgent`, viewport y JSON devuelto.
4. Para probar Storage real, usar exclusivamente un proyecto Supabase aislado y datos temporales; nunca una URL de carga de producción.
5. Para Push real, usar una cuenta de prueba y comprobar permiso, registro del Service Worker, suscripción, envío y entrega en segundo plano. Revocar la suscripción al terminar.
6. Para impresión, abrir el diálogo manualmente y revisar vista previa y márgenes; el harness solo detecta la API.
7. Para descargas, comprobar que el archivo se abre/guarda y que el object URL no se revoca antes de que el navegador inicie el consumo.

## Pruebas relacionadas en Node.js

Las pruebas unitarias cubren cancelación externa, timeout de upload, rechazo de URL externa, shape de respuesta de carga, orden click/revocación de Blob, timezone explícita e inválida, cambio de identidad con promesas diferidas, operación de refresh sustituida, y limpieza local con escrituras IndexedDB lentas simuladas. Estas pruebas no reemplazan la matriz real del navegador.
