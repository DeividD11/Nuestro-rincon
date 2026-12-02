# JavaScript: inventario de HTML sinks y frontera de sanitización

Este inventario es una lista de revisión de sinks JavaScript, no una recomendación de sustituir indiscriminadamente `innerHTML`. La aplicación utiliza plantillas HTML para renderizar componentes; esos sinks se mantienen siempre que el contexto de datos pase por escape/saneamiento apropiado.

## Frontera única

`assets/js/utils/dom.js` contiene `escapeHtml()` y `sanitizeRichHtml()`. `sanitizeRichHtml()`:

- Reconstruye el árbol desde una lista permitida de elementos (`P`, `DIV`, `BR`, `STRONG`, `B`, `EM`, `I`, `U`, `UL`, `OL`, `LI`, `BLOCKQUOTE`, `IMG`).
- Para imágenes exige `data-image-path` que coincida con la ruta privada de cartas esperada; restringe `alt`, `width` y `height`, y solo conserva URL firmada validada por `getPrivateMediaReadUrl()` o una URL `blob:` temporal.
- Solo conserva alineación `text-align` entre `left`, `center`, `right` y `justify`.
- No copia atributos genéricos ni conserva scripts, iframes, SVG o manejadores `on*`.

No añadir un segundo sanitizer de cartas en las vistas/servicios. La sanitización de contenido enriquecido debe pasar por `sanitizeRichHtml()`; el escape de texto/atributos por `escapeHtml()`.

## Sinks encontrados

| Ubicación (búsqueda del ZIP auditado) | Uso | Frontera / riesgo revisado |
|---|---|---|
| `assets/js/app.js` — fallback de inicio | Plantilla estática de error de arranque | No contiene datos externos. |
| `assets/js/views/app-view.js` — `root.innerHTML` | Shell de aplicación | Los valores de perfil/estado dinámicos se escapan con `escapeHtml`; el cuerpo enriquecido utiliza las vistas de cartas. |
| `assets/js/views/auth-view.js` — varios `root.innerHTML` | Plantillas de autenticación/recuperación | Revisar siempre cada interpolación con `escapeHtml`; conservar las pruebas de semántica y recuperación. |
| `assets/js/views/correspondence-view.js` — `container.innerHTML` | Render parcial de la lista / contenido de cartas | `renderLetterContent` y tarjetas usan escape; HTML del cuerpo se pasa por `sanitizeRichHtml`. |
| `assets/js/controllers/navigation-controller.js` — `container.innerHTML` | Sustitución parcial de resultados de lista | La fuente es `view.renderListResults(state)`; no sustituir por reconstrucción de toda la app. |
| `assets/js/controllers/draft-controller.js` — lectura de `#letter-editor.innerHTML` | Captura del contenido editable | Se sanea inmediatamente con `sanitizeRichHtml()` antes de persistir/enviar. |
| `assets/js/controllers/draft-controller.js` — placeholder de carga | HTML estático de icono/etiqueta | Constante local, sin contenido de usuario. |
| `assets/js/controllers/letter-controller.js` — diálogo de envío | Plantilla de confirmación | Título usa `escapeHtml`; cuerpo de carta viene de `renderLetterBodyHtml`/frontera saneada. |
| `assets/js/controllers/letter-controller.js` — raíz de impresión PDF | CSS/estructura estática y mensajes ya preparados | El contenido de la carta se construye desde `renderLetterBodyHtml`; conservar exportación autocontenida. |
| `assets/js/controllers/app-click-handler.js` — lista de sesiones | Captura/restauración temporal del markup propio ya renderizado | No usar como mecanismo para introducir datos externos. La nueva lista sigue construida por la vista. |
| `assets/js/services/draft-export-service.js` — `parsed.body.innerHTML` | Serialización de documento HTML exportado | Entrada pasa por `sanitizeRichHtml`; títulos, nombres, fechas y atributos se escapan. |
| `assets/js/utils/letter-images.js` — placeholders y serialización DOM | Envolturas de imagen | El documento de partida se crea desde `sanitizeRichHtml`; markup del placeholder es constante. |
| `assets/js/utils/dom.js` — retorno `result.innerHTML` | Resultado del sanitizador | Salida de la única frontera de sanitización; no tratarlo como entrada cruda. |

No se encontró `insertAdjacentHTML`, `outerHTML`, `document.write`, `eval()` ni `new Function()` en el código `assets/js` examinado.

## Pruebas hostiles por flujo

`tests/js-hostile-content-sinks.test.mjs` verifica escape de los cinco caracteres HTML, los elementos/atributos permitidos por el sanitizador y que los sinks de plantillas revisados sigan usando la frontera apropiada. En pruebas de navegador futuras se deben añadir casos de payloads hostiles en cada flujo (perfil, título, asunto, cuerpo de carta, respuesta, notificación y exportación), validando tanto la vista normal como la vista previa y el HTML exportado.

## Reglas de mantenimiento

1. Antes de añadir un sink, documentar su archivo, propósito, fuente de datos y escape/sanitización.
2. Texto plano: `textContent` o `escapeHtml()` en una plantilla; atributos: `escapeHtml()` con contexto de atributo.
3. Contenido enriquecido: solo `sanitizeRichHtml()`.
4. Plantillas estáticas de placeholders pueden seguir usando `innerHTML` cuando no interpolan datos no confiables.
5. No usar coincidencias estáticas de texto para borrar un sink: verificar el flujo real y sus pruebas antes de cambiarlo.


## Cobertura de regresión v74

Las rutas de respuesta de contratos (settings, páginas, avatar/media y sesión) conservan sus payloads genéricos; esta etapa no introduce cache de respuestas de API. La caché limitada se aplica solo a URLs firmadas de miniaturas, con expiración original y vaciado por identidad. Mantener la lista de sinks sincronizada con `tests/security.test.mjs` y los tests de contenido hostil por flujo; no reemplazar plantillas sanitizadas por nodos manuales de forma masiva.
