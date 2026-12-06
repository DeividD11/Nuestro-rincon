# Arquitectura CSS — Nuestro Rincón

Este documento describe la propiedad de estilos, el orden de carga y los contratos de cascada del proyecto. Su objetivo es reducir sobrescrituras accidentales sin renombrar clases, cambiar la identidad visual ni introducir `@layer` de forma prematura.

## Orden efectivo de carga

El orden que se conserva es el declarado en `index.html`:

1. `assets/css/app.css`
2. `assets/css/app-components.css`
3. `assets/css/app-auth.css`
4. `assets/css/editor.css`
5. `assets/css/dialogs.css`
6. `assets/css/security-panels.css`
7. `assets/css/correspondence.css`
8. `assets/css/accessibility.css`
9. `assets/css/recovery.css`
10. `assets/css/theme-transition.css`
11. `assets/css/theme-light-polish.css`
12. `assets/css/password-visibility.css`
13. `assets/css/ux-performance.css`

No se ha cambiado el orden. Las declaraciones normales con igual origen, importancia y especificidad siguen resolviéndose por este orden. Las declaraciones `!important` tienen reglas de precedencia distintas; por ello no se debe inferir que mover una hoja o introducir `@layer` preserve automáticamente el resultado.

## Propietario principal por área

| Hoja | Propiedad principal | Límites y relaciones |
|---|---|---|
| `app.css` | Tokens de núcleo (`--paper`, `--ink`, `--muted`, `--placeholder`, acentos, líneas, foco, espaciado, niveles z y papel editorial), reset/base, estructura de aplicación, navegación y topbar base, tarjetas/paneles base, editor base, layout responsive global, overlay/scroll y estilos de impresión. | Es el origen de los tokens de núcleo y de la estructura base; no es propietario de los tokens semánticos de componentes. |
| `app-components.css` | Tokens semánticos compartidos (`--surface*`, `--line-strong`, `--text-soft`, `--accent-deep`, `--shadow-*`, `--radius-*`, `--content-gutter`) y refinamiento visual de sidebar/nav, topbar, bienvenida, tarjetas, paneles, botones, tabs y formularios. | Es propietario de los tokens semánticos de componentes y de sus variantes base/oscura. No es propietario de los tokens de núcleo ni de los breakpoints de `.editor-footer`. |
| `app-auth.css` | Presentación de las vistas y tarjetas de autenticación. | Conserva las dimensiones de autenticación que no son globales. |
| `editor.css` | `.editor-footer`, distribución de sus controles y adaptaciones a sus breakpoints actuales. | Es el propietario principal del pie del editor. Los campos, toolbar y superficie de escritura siguen teniendo estilos base compartidos en `app.css`/`app-components.css`. |
| `dialogs.css` | Apariencia, estructura interna, campos, acciones y estados de `.nr-dialog` y avisos/toasts específicos. | `app.css` conserva las restricciones mecánicas comunes del overlay, altura dinámica y scroll interno; esta hoja posee la presentación del diálogo. |
| `security-panels.css` | Paneles de invitaciones, códigos y estados privados asociados. | No debe convertirse en hoja de estilos general de formularios. |
| `correspondence.css` | Conversaciones, hilos, cartas, metadatos, sellos, adjuntos, placeholders de imagen y estados de carga de avatar. | Contiene tokens locales `--nr-*` para la composición de correspondencia. El papel editorial se trata como una superficie separada de la interfaz normal. |
| `accessibility.css` | Foco visible/foco dentro, objetivos táctiles, skip link, utilidades visuales accesibles y `prefers-reduced-motion`. | Define el patrón compartido de foco. Los componentes no deben reemplazarlo por sombras translúcidas sin un indicador de contorno alternativo. |
| `recovery.css` | Composición de los paneles/listas de recuperación. | Conserva el alcance de recuperación; no es propietario de tokens globales. |
| `theme-transition.css` | Efecto opcional de View Transitions al cambiar tema. | Está encapsulada en `@supports selector(::view-transition-new(root))`. La transición cromática básica continúa en las reglas ordinarias de `app.css`. |
| `theme-light-polish.css` | Overrides de tokens delimitados a `html[data-theme="light"]` y refinamientos cromáticos residuales del tema claro, incluidos medios y papel editorial. | Sus variables repetidas respecto a `:root` son overrides deliberados del tema, no otra definición global. Las excepciones de papel/carta se mantienen separadas de `--surface`. |
| `password-visibility.css` | Botón y estados de visibilidad de contraseña. | Hoja pequeña y específica; mantiene los nombres de clase actuales. |
| `ux-performance.css` | Refinamientos de controles nativos y pequeños ajustes de UX visual. | No implica que se hayan medido métricas de rendimiento. |

### Componentes con estilos compartidos

Algunos componentes tienen una propiedad deliberadamente dividida entre estructura base y refinamiento. Se documentan para evitar que una tercera hoja cree otra capa sin motivo:

- **`.modal-card` / `.nr-dialog`:** `app.css` posee overlay, viewport, safe areas y scroll interno; `dialogs.css` posee la apariencia y el contenido de `.nr-dialog`; el aspecto base de `.modal-card` parte de `app.css`.
- **Editor:** `app.css` posee los campos y la superficie base; `app-components.css` aporta refinamientos; `editor.css` posee `.editor-footer`; `correspondence.css` posee el placeholder de inserción de imágenes y la composición de contenido enriquecido.
- **Correspondencia:** `app.css` y `app-components.css` establecen tarjetas generales; `correspondence.css` posee hilos, contenido de cartas y sellos; `theme-light-polish.css` solo introduce los ajustes cromáticos del tema claro y la preservación del papel.
- **Notificaciones:** `app.css` conserva la estructura responsive general; `app-components.css` aporta el componente compartido; `theme-light-polish.css` conserva únicamente ajustes específicos del tema claro.
- **Foco:** `accessibility.css` es el propietario del patrón; los estilos locales existentes pueden definir geometría, pero no deben eliminar el indicador global.

## Tokens de diseño

Los tokens se dividen por alcance para que cada grupo tenga un propietario claro: los tokens de núcleo se definen en `app.css`; los semánticos de componente en `app-components.css`; los overrides de paleta clara en `theme-light-polish.css`; y la paleta oscura de componentes en `app-components.css`.

- **Superficie de núcleo:** `--paper`, `--paper-2`, `--surface-field` (`app.css`). **Superficie semántica de componentes:** `--surface`, `--surface-soft`, `--surface-tint` (`app-components.css`).
- **Texto:** `--ink`, `--muted` (`app.css`); `--text-soft` (`app-components.css`).
- **Placeholder:** `--placeholder`. Es independiente de `--muted` y se muestra con opacidad completa. Tema claro: `#66534a`; tema oscuro: `#b7aaa1`. Para las superficies de campos verificadas, las parejas calculadas quedan entre 5,51:1 y 7,17:1 en claro, y entre 6,31:1 y 7,66:1 en oscuro.
- **Foco:** `--focus-ring`, `--focus-shadow`.
- **Bordes:** `--line` (`app.css`); `--line-strong` (`app-components.css`).
- **Sombras:** `--shadow` (`app.css`); `--shadow-soft`, `--shadow-card`, `--shadow-float` (`app-components.css`).
- **Radios:** `--radius-card`, `--radius-control` (`app-components.css`).
- **Espaciado:** `--space-1` a `--space-6`.
- **Z-index:** `--z-topbar`, `--z-mobile-scrim`, `--z-sidebar`, `--z-modal`, `--z-toast`, `--z-dialog`, `--z-skip-link`.
- **Papel editorial:** `--letter-paper*` mantiene fondo, tinta, cita, borde, sombra y metadatos de la carta separados de los tokens de superficie de la aplicación.

El bloque de `html[data-theme="light"]` en `theme-light-polish.css` redefine explícitamente la paleta que varía con el tema (incluido `--placeholder`); `html[data-theme="dark"]` en `app.css` y `app-components.css` hace lo propio para la paleta oscura. Estos son overrides por tema intencionales, no duplicados dentro del mismo alcance.

`correspondence.css` conserva los tokens `--nr-*` locales para tamaños/ritmo del módulo. No deben trasladarse a `:root` si no representan un valor compartido por toda la aplicación.

## Papel editorial: excepción intencional

El fondo cálido de `.letter-paper` no es una superficie de panel y no debe sustituirse automáticamente por `--surface` ni oscurecerse junto con el tema de la aplicación. Los tokens `--letter-paper`, `--letter-paper-light`, `--letter-paper-dark`, `--letter-paper-ink` y `--letter-paper-quote` conservan esta separación. Los ajustes de borde, sombra y metadatos también se centralizan en tokens específicos de papel.

Los `!important` que fijan el color y rasterizado del texto editorial, fondos del papel y estados especiales de imágenes se mantienen como un contrato localizado mientras se verifica la matriz de contenido enriquecido. No se deben eliminar por un recuento mecánico.

## Estados estáticos y movimiento

- Los **placeholders de texto** (`::placeholder` y `data-placeholder` del editor) son pistas estáticas: no se animan ni cambian de color por un ciclo de shimmer; conservan `opacity: 1` para que el contraste no se reduzca.
- Los **marcos de imagen ya renderizados en el cuerpo de una carta** y los **sellos `.letter-stamp`** son deliberadamente estáticos durante carga y scroll: no usan shimmer ni giro.
- El placeholder de inserción de imagen del editor (`.letter-editor .letter-image-upload-placeholder`) puede mostrar shimmer mientras representa una acción/carga del editor; su animación se desactiva con `prefers-reduced-motion`. Las reglas que desactivan shimmer/transform en cartas y sellos quedan como contrato explícito de estado estático, no como una recomendación para borrar esos selectores.
- El spinner de carga del avatar lateral/previsualización es otro estado: usa rotación basada en `transform` y también se desactiva con `prefers-reduced-motion`.
- Los estados de carga/errores no deben eliminarse solo porque no se hayan visto en un render estático. Son candidatos a revisión dinámica, no selectores muertos demostrados.
- Los efectos de View Transitions son mejora progresiva. Los pseudo-elementos solo se usan dentro de `@supports`; los cambios ordinarios de color permanecen en las reglas base. Los estados de foco que incluyen una sombra con `color-mix()` declaran primero un `box-shadow` de fallback usando `--focus-shadow`; el `outline` sólido de 3 px es el indicador principal y no depende de la función. Las transiciones globales de navegación/tarjetas se limitan a color, borde, sombra y `transform`; no quedan transiciones abiertas (`all`) para propiedades de geometría.

## Responsive, viewport y diálogos

Los breakpoints existentes se conservan hasta completar una matriz de inspección visual. Entre los rangos presentes en las hojas hay 360, 399/400, 420, 440, 520, 540, 560, 640, 720/721, 820/821, 980, 1024, 1200, 1439/1440 y 2199/2200 px, además de consultas por hover/pointer y movimiento reducido. No deben normalizarse solo para reducir el número de `@media`.

Se conservan las salvaguardas que evitan desbordamientos y permiten que el contenido reduzca su ancho: `minmax(0, 1fr)`, `min-width: 0`, `overflow-wrap: anywhere` y valores fluidos `clamp()`. Las alturas de viewport mantienen fallback `vh` seguido de `dvh` cuando corresponde. Los diálogos mantienen altura máxima limitada por el viewport/safe areas y scroll vertical interno con `overscroll-behavior-y: contain`.

La comprobación visual de ampliación al 200 %, 320–360 px, orientación horizontal, barras de navegador dinámicas y scroll interno requiere una matriz real en navegador/dispositivo. Los estilos conservan fallback `100vh` seguido de `100dvh`, máximo de altura dinámico y scroll vertical interno en overlays; sin embargo, esta documentación no equivale a una prueba visual. No se certifica todavía el reflujo exacto al 200 % ni el comportamiento de scroll en cada navegador móvil.

## Cascada y uso de `!important`

No se introduce `@layer` en esta fase. Antes de hacerlo sería necesario clasificar cada regla normal e importante en capas con una precedencia deseada, simular el cambio completo y probar todos los estados/temas. Reubicar una regla `!important` en una capa puede cambiar su precedencia de forma contraria a lo esperado.

La reducción actual se concentra en sobrescrituras de tema claro donde los selectores del tema ya tienen especificidad y orden suficientes. Se conservan `!important` en utilidades de solo lector de pantalla, controles intencionalmente ocultos, estilos de impresión y los contratos editoriales/de medios donde las reglas dinámicas pueden inyectar estilos. No se elimina ningún selector por una búsqueda estática de referencias. En esta iteración, el recuento total de `!important` en las 13 hojas pasó de 281 en la base v69 a 164; la mayor reducción se concentra en `theme-light-polish.css`, donde varios overrides reemplazables ahora heredan tokens de tema. El recuento no es por sí mismo un objetivo de calidad: se conservaron los contratos editoriales, de impresión, ocultación accesible y estados que aún pueden ser aplicados dinámicamente.

## Exportaciones

Los documentos exportados y las plantillas de impresión pueden incluir estilos autocontenidos para seguir siendo portátiles fuera de la aplicación. No se deben reemplazar por referencias a estas hojas globales sin comprobar que el HTML/PDF exportado funciona de forma independiente. Esta etapa no modifica los estilos autocontenidos de exportación.

## Política de cambios

1. Mantener clases, identificadores, selectores de acción y orden de carga.
2. Mantener los breakpoints hasta completar comprobaciones visuales comparables.
3. Consolidar valores repetidos solo si representan el mismo estado y superficie.
4. No borrar reglas sin evidencia de ausencia de uso en runtime.
5. No reducir `backdrop-filter` ni sombras sin medición real en dispositivos objetivo.
6. No introducir dependencias ni `@layer` como atajo.
7. Formatear `app.css` por separado de los cambios funcionales y verificar equivalencia del árbol CSS y orden de reglas.


## Formato de `app.css` en cambio separado

El archivo base funcional de esta entrega conserva el orden de reglas existente. El formato de todo `app.css` se entrega como un parche separado (`nuestro-rincon-app-css-formato-only.patch`) para que pueda aplicarse y registrarse en un commit independiente. El parche fue generado a partir del mismo archivo incluido en el ZIP y comparado mediante el árbol PostCSS: se preservan el orden de los 462 nodos de nivel superior, selectores, parámetros de at-rules, propiedades, valores, importancia y comentarios; solo cambia el espacio en blanco/indentación. No se introduce ningún `@layer`.
