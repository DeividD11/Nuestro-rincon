<p><img src="assets/icons/mark.svg" alt="Símbolo de Nuestro Rincón" width="88" height="88"></p>

# Nuestro Rincón

<p><strong>Un espacio privado para escribir, compartir y conservar cartas entre dos personas.</strong></p>
  <p>
    <a href="https://github.com/DeividD11/Nuestro-rincon/actions/workflows/pages.yml"><img src="https://github.com/DeividD11/Nuestro-rincon/actions/workflows/pages.yml/badge.svg" alt="GitHub Pages deployment"></a>
    <img src="https://img.shields.io/badge/Frontend-HTML%20%7C%20CSS%20%7C%20JavaScript-E9D8CA?logo=html5&logoColor=4A332B" alt="Frontend HTML CSS JavaScript">
    <img src="https://img.shields.io/badge/Backend-Supabase%20Edge%20Functions-3ECF8E?logo=supabase&logoColor=123C31" alt="Backend Supabase Edge Functions">
    <img src="https://img.shields.io/badge/Hosting-GitHub%20Pages-222222?logo=githubpages&logoColor=white" alt="GitHub Pages">
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-All%20rights%20reserved-8B5B4D.svg" alt="All rights reserved"></a>
  </p>
  <p>
    <a href="https://deividd11.github.io/Nuestro-rincon/">Abrir aplicación</a>
    ·
    <a href="https://github.com/DeividD11/Nuestro-rincon">Repositorio</a>
    ·
    <a href="docs/SECURITY.md">Modelo de seguridad</a>
    ·
    <a href="docs/ACCESSIBILITY.md">Accesibilidad</a>
  </p>

<p align="center"><img src="assets/branding/readme-interface-demo.png" alt="Captura de la pantalla de inicio de Nuestro Rincón, con la cuenta ficticia Lucía y cartas de ejemplo intercambiadas con Mateo; no contiene datos ni credenciales reales." width="1100"></p>
<p align="center"><small>Vista real renderizada con los componentes y estilos del proyecto; nombres, cartas y cifras son datos ficticios.</small></p>

---

## Antes del primer uso

Nuestro Rincón admite como máximo **dos cuentas activas** y el registro siempre exige una invitación privada válida. La URL pública de GitHub Pages, por sí sola, no permite crear una cuenta.

- **Proyecto ya configurado:** la persona que ya tiene una cuenta inicia sesión y genera una invitación desde **Configuración → Invitación privada**. La comparte por un canal privado; la segunda persona la introduce al seleccionar **Crear cuenta**. La invitación es de un solo uso y caduca a los siete días.
- **Proyecto Supabase completamente nuevo:** solo para una base sin cuentas activas ni pendientes, un operador con rol PostgreSQL `postgres` debe generar la invitación inicial desde SQL Editor. Sigue [`docs/INVITATIONS.md`](docs/INVITATIONS.md); no ejecutes ese procedimiento en el proyecto existente.

El código de invitación autoriza el registro; no es el código personal de recuperación de contraseña. La aplicación utiliza nombre de usuario y contraseña: **el correo es informativo, no es un método de inicio de sesión ni de recuperación**.

## 1. Visión general

**Nuestro Rincón** es una aplicación web de correspondencia privada concebida para dos personas. Permite redactar cartas, guardarlas como borradores, enviarlas, recibir respuestas, organizar la correspondencia y conservarla en un espacio personal.

El proyecto combina una interfaz estática —publicable directamente en **GitHub Pages**— con un backend gestionado en **Supabase**. La aplicación no necesita un servidor Node.js, PHP ni otro proceso web permanente para funcionar en producción.

Su arquitectura mantiene separados los modelos, las vistas, los controladores, los repositorios y los servicios. Las operaciones privadas se realizan en Supabase Edge Functions; el navegador no recibe credenciales privilegiadas ni decide por sí mismo la identidad con la que se ejecuta una operación.

> [!IMPORTANT]
> **Antes de instalar:** Nuestro Rincón depende de un backend Supabase que ya debe estar configurado y operativo. GitHub Pages publica únicamente el frontend estático; no crea la base de datos, Edge Functions, Storage ni secretos. Este ZIP no es una reconstrucción completa de una instancia Supabase nueva.
>
> **Estado remoto:** `docs/REMOTE_BASELINE.md` es la única fuente del estado remoto vigente y sus recuentos. Según el baseline, las funciones principales de autenticación y correspondencia están activas en producción; `media-cleanup-worker` está incluido en el ZIP, pero no desplegado. Web Push tiene service worker y rutas preparadas en el paquete, pero no se activa hasta desplegar funciones compatibles y configurar VAPID; la limpieza programada tampoco está activada. El paquete incluye candidatos locales para cambiar las notificaciones a sondeo autenticado (polling: consultas periódicas del frontend) y reducir la vigencia de las URL firmadas; no están activos hasta un release coordinado de frontend y `letters-api`. Producción conserva el transporte Broadcast y la vigencia de URL que constan en el baseline.
>
> Consulta [`docs/REMOTE_BASELINE.md`](docs/REMOTE_BASELINE.md) para la fuente única de estado, [`docs/MIGRATION_RECONCILIATION_2026-12.md`](docs/MIGRATION_RECONCILIATION_2026-12.md) para el inventario local de SQL del ZIP y el [informe de remediación versionado](REMEDIATION_README.md). No ejecutes `supabase db push`, `supabase db reset --linked` ni `migration repair` masivo.



<details>
  <summary><strong>Contenido de esta documentación</strong></summary>

  - [Antes del primer uso](#antes-del-primer-uso)
  - [Visión general](#1-visión-general)
  - [Funcionalidades](#2-funcionalidades)
  - [Tecnologías](#3-tecnologías)
  - [Arquitectura](#4-arquitectura)
  - [Estructura del repositorio](#5-estructura-del-repositorio)
  - [Requisitos de desarrollo](#6-requisitos-de-desarrollo)
  - [Configuración del frontend](#7-configuración-del-frontend)
  - [Ejecución local](#8-ejecución-local)
  - [Despliegue en GitHub Pages](#9-despliegue-en-github-pages)
  - [Backend Supabase](#10-backend-supabase)
  - [Seguridad, privacidad y límites](#11-seguridad-privacidad-y-límites-conocidos)
  - [Calidad y pruebas](#12-calidad-y-pruebas)
  - [Solución de problemas](#13-solución-de-problemas)
  - [Documentación adicional](#14-documentación-adicional)
  - [Licencia](#15-licencia)

</details>

## 2. Funcionalidades

### Correspondencia

- Redacción de cartas con título y contenido enriquecido.
- Guardado de borradores y autoguardado local/remoto.
- Vista previa y envío de borradores directamente desde sus tarjetas, incluidos los borradores locales pendientes de sincronización y las respuestas guardadas localmente.
- Envío de cartas y respuestas dentro de conversaciones.
- Navegación entre cartas y respuestas del mismo hilo sin recargar la aplicación ni volver a solicitar cada carta ya cargada.
- Hasta seis imágenes por carta o respuesta; una carta o respuesta puede contener únicamente imágenes, sin texto. Se redimensionan y rasterizan en el navegador antes de subirlas y se muestran con límites adecuados al diseño adaptable.
- Ampliación de imágenes privadas desde la lectura de cartas y respuestas, sin exponer rutas del almacenamiento.
- Miniaturas privadas optimizadas para `letter-stamp` (96 × 96, calidad 72 cuando Storage Image Transformations está disponible), con carga diferida, decodificación asíncrona, placeholder animado y fallback automático al original.
- Bandejas de entrada y enviados.
- Organización mediante Borradores, Favoritos, Archivo y Papelera.
- Recuperación de cartas descartadas y eliminación definitiva conforme a las reglas compartidas.
- Descarga de cartas en texto o HTML e impresión desde el navegador.
- Estados de entrega y lectura cuando la información está disponible.
- Paginación progresiva de carpetas, notificaciones e hilos, con orden estable por fecha e ID y búsqueda textual en PostgreSQL para las cartas aún no cifradas.

### Ejemplo de carta y respuesta (datos ficticios)

Lucía escribe a Mateo: «Hoy pasé por el parque donde conversamos por primera vez. Me hizo sonreír recordarlo». Mateo recibe la carta en su buzón, la abre y responde: «Yo también guardo ese día con cariño. Gracias por escribirme». La respuesta permanece en la misma conversación. Los nombres y textos son ilustrativos; no existe una cuenta de demostración ni credenciales activas en el paquete.

### Borradores y continuidad

- Copia de emergencia local durante la escritura.
- Persistencia complementaria en IndexedDB.
- Sincronización remota agrupada para reducir peticiones por cada pulsación.
- Cola serializada para evitar escrituras simultáneas sobre la misma revisión.
- Detección de conflictos cuando el contenido remoto y el local han cambiado de forma distinta.
- Recuperación de copias pendientes al volver a abrir la aplicación o recuperar la conexión.
- Protección para que un guardado automático atrasado no restaure por accidente un borrador que ya está en Papelera.
- Un borrador nuevo solo se crea cuando el cuerpo contiene texto real, salvo el registro temporal previo requerido para adjuntar una imagen privada; entrar al editor o completar solamente el título no crea registros vacíos.

La copia local permite recuperar el texto aunque la última petición de red no alcance el servidor. El navegador no puede garantizar que una solicitud pendiente se complete al cerrar la pestaña; por eso la recuperación local no depende de la última escritura remota.

### Cuentas y sesiones

- Registro con nombre de usuario y contraseña, sin correo obligatorio.
- Invitaciones privadas de 256 bits, de un solo uso y con caducidad de siete días.
- La primera cuenta activa puede generar, copiar y revocar la invitación para la segunda persona.
- Los intentos de invitación se limitan por IP anonimizada y huella del código; el backend registra auditoría sin guardar el código ni la IP en claro.
- Límite de dos cuentas activas; el registro no admite altas sin una invitación válida.
- Inicio y cierre de sesión.
- Gestión, revocación individual y revocación masiva de todas las demás sesiones sin cerrar la sesión actual.
- Avatar de perfil desde una imagen local, con optimización, cambio y eliminación.
- Número opcional de WhatsApp por cuenta, con consentimiento independiente para compartirlo con la otra persona. Después de enviar una carta o respuesta se puede abrir WhatsApp con un aviso genérico; nunca se envía automáticamente ni incluye el contenido de la carta. El backend quedó activado en Supabase el 11 de diciembre de 2026: migración `20261211063843_whatsapp_contact_sharing.sql` aplicada y `letters-api` v20 activa. El autoguardado y las escrituras de borradores usan el grupo de límite independiente `draft` (90 solicitudes por usuario/minuto), mientras las escrituras generales conservan 30/minuto. Para que aparezca en producción aún debe publicarse este frontend y cada cuenta debe registrar su número y consentimiento (consulta [`WHATSAPP_CONTACTS.md`](docs/WHATSAPP_CONTACTS.md)).
- Renovación de sesión y control de expiración.
- Cambio de nombre visible, nombre de usuario, correo informativo y contraseña.
- Recuperación de contraseña con un código de respaldo individual de un solo uso durante el registro, compatible con la función de autenticación actualmente desplegada.
- Registro idempotente: si se pierde la respuesta después de crear la cuenta, el mismo intento puede reanudarse con los mismos datos y la contraseña original sin consumir otra invitación; los reintentos también quedan sujetos al límite de intentos.
- El código individual se genera antes de enviar el registro y se conserva temporalmente en `localStorage` junto con el identificador idempotente (nunca se guarda la contraseña). PostgreSQL conserva únicamente su hash. Si el resultado del servidor es incierto, la interfaz lo marca como pendiente y no afirma que esté activo hasta confirmar la operación.
- El backend local incluye una implementación ampliada de paquetes de diez códigos; **no está activa en producción**. Su activación exige desplegar de forma coordinada la Edge Function compatible y sus migraciones en un release probado. La función de autenticación actualmente desplegada continúa usando el campo individual `recoveryCode`.
- Registro con verificación transaccional de la invitación y límites de intentos por IP anonimizada y huella del código.
- Eliminación de cuenta con verificación de contraseña y confirmación explícita.

**El correo es informativo:** no se utiliza para iniciar sesión ni para recuperar la cuenta y la aplicación no envía correos transaccionales.

### Experiencia de usuario

- Diseño adaptable para móvil, tableta y escritorio.
- Tema claro, oscuro y automático según el sistema.
- Navegación lateral adaptable.
- Estados de carga, error, vacío y confirmación.
- Diálogos accesibles para acciones importantes y avisos emergentes descartables.
- Modales con fondo inmóvil, bloqueo del desplazamiento de la página y desplazamiento contenido en la tarjeta.
- La vista de Borradores muestra inmediatamente la copia local al salir del editor, sin esperar la sincronización remota.
- Preferencias persistidas por cuenta.
- Respeto por `prefers-reduced-motion` y áreas seguras de dispositivos móviles.

## 3. Tecnologías

| Capa | Tecnología | Responsabilidad |
|---|---|---|
| Interfaz | HTML5 | Estructura semántica de la aplicación |
| Estilos | CSS moderno | Sistema visual, temas y diseño adaptable |
| Lógica cliente | JavaScript ES Modules | Estado, interacción y navegación |
| Hosting | GitHub Pages | Publicación del frontend estático |
| API privada | Supabase Edge Functions | Autenticación propia y operaciones de dominio |
| Persistencia | Supabase PostgreSQL | Cuentas, sesiones, cartas, preferencias y notificaciones internas; Web Push está preparado, pero no activo en producción |
| Archivos privados | Supabase Storage | Imágenes de cartas y avatares en bucket privado con URL firmada y caducidad |
| Seguridad de datos | PostgreSQL RLS y funciones SQL | Restricción de acceso y reglas transaccionales |
| Persistencia local | `localStorage`, `sessionStorage` e IndexedDB | Datos temporales de recuperación, token de renovación limitado a la pestaña y copias de borradores |
| Procesamiento de imágenes | Canvas / ImageBitmap | Redimensionamiento, rasterización y eliminación de metadatos antes de subir |
| Automatización | GitHub Actions | Verificación, pruebas y despliegue continuo |
| Pruebas | Node.js Test Runner | Pruebas de contrato, seguridad, fiabilidad y diseño adaptable |

`sessionStorage` guarda el token de renovación (`refresh token`), que permite obtener nuevos tokens de acceso sin pedir las credenciales en cada renovación; su alcance se limita a la pestaña.

No se utiliza un framework frontend. La aplicación desplegada sigue siendo estática y no necesita dependencias npm en producción. Para la auditoría automatizada se fijan `@playwright/test` y `axe-core` en `package-lock.json`; instala el árbol reproducible con `npm ci` antes de ejecutar Playwright/axe.

## 4. Arquitectura

```mermaid
flowchart TD
    U[Persona usuaria] --> B[Navegador]
    B --> F[Frontend estático: vistas y controladores]
    F --> A1[auth-api]
    F --> A2[letters-api]
    A1 --> DB[(Supabase PostgreSQL)]
    A2 --> DB
    F <--> L[Almacenamiento local del navegador]
    W[media-cleanup-worker<br/>incluido en ZIP; no desplegado] -. componente preparado .-> DB
    GH[GitHub Actions] -->|Frontend estático| P[GitHub Pages]
    P --> B
```

El diagrama resume el recorrido por las dos APIs principales y la publicación del frontend. El worker aparece como componente preparado incluido en el paquete, no como servicio en ejecución en producción. GitHub Pages no despliega Edge Functions.

| Componente | Responsabilidad |
|---|---|
| Frontend estático | Interfaz, navegación y estado local del producto |
| Edge Functions | Validación de sesión y operaciones privadas del dominio |
| PostgreSQL y Storage | Persistencia y archivos privados, con permisos aplicados en backend |
| GitHub Pages | Publicación del frontend; no contiene lógica privilegiada ni secretos de servidor |

El código cliente se organiza por modelos, vistas, controladores, repositorios y servicios. Para el detalle de módulos, consulta [`docs/CONTROLLER_ARCHITECTURE.md`](docs/CONTROLLER_ARCHITECTURE.md). Los principios de estilos y componentes se desarrollan en [`docs/CSS_ARCHITECTURE.md`](docs/CSS_ARCHITECTURE.md).

### Flujo de una operación privada

1. La interfaz solicita una acción mediante el repositorio correspondiente.
2. El servicio API envía la solicitud a la Edge Function e incluye la sesión propia.
3. La Edge Function valida el token y recupera la identidad asociada a esa sesión.
4. El backend verifica permisos y reglas del dominio antes de operar sobre PostgreSQL o Storage.
5. La respuesta vuelve al repositorio y el controlador actualiza el estado y la vista.

El backend no confía en un `user_id` enviado por el navegador como prueba de identidad. Los detalles de módulos, release y servicios preparados se mantienen en documentos especializados y en el baseline remoto.


## 5. Estructura del repositorio

El siguiente árbol es **simplificado y representativo, no exhaustivo**: muestra las áreas principales y algunos archivos de referencia, no todos los elementos del ZIP.

```text
nuestro-rincon/
├── .github/
│   └── workflows/
│       ├── pages.yml             # Verificaciones del frontend y despliegue de Pages
│       ├── security-*.yml         # Pruebas aisladas de DB, integración y UI
│       └── ...                    # Otros workflows del repositorio
├── assets/
│   ├── css/
│   │   ├── app.css               # Tokens, layout y base visual
│   │   ├── app-components.css    # Componentes y secciones compartidas
│   │   ├── app-auth.css          # Autenticación y recuperación
│   │   ├── editor.css            # Editor y pie del editor
│   │   └── accessibility.css     # Foco visible y ajustes de accesibilidad
│   ├── icons/
│   ├── branding/                 # Recursos gráficos de marca y capturas de documentación
│   └── js/
│       ├── config/               # Configuración pública del cliente
│       ├── controllers/          # Coordinador y handlers/controladores especializados
│       ├── models/               # Estado y modelos
│       ├── repositories/         # Operaciones de dominio
│       ├── services/             # API, sesiones y persistencia local
│       ├── utils/                # Diálogos, avisos y funciones comunes
│       ├── views/                # Fachada y vistas de autenticación/correspondencia/configuración
│       ├── app.js
│       └── theme-boot.js
├── docs/
│   ├── ACCESSIBILITY.md          # Navegación por teclado, foco, contraste y lectores de pantalla
│   ├── CI_RELEASE_POLICY.md      # Política de verificación antes de publicar
│   ├── GITHUB_BRANCH_PROTECTION.md # Ruleset recomendado para main
│   ├── LETTER_SEARCH_PERFORMANCE.md # Medición EXPLAIN y candidatos pg_trgm
│   ├── PAGINATION.md             # Cursores keyset y búsqueda
│   ├── PUSH_NOTIFICATIONS_ROADMAP.md # Estado y operación de Web Push
│   ├── CONTROLLER_ARCHITECTURE.md  # Módulos de vistas/controladores y actualización adaptativa
│   ├── REMOTE_BASELINE.md        # Estado conocido del Supabase existente
│   ├── SECURITY.md               # Límites de confianza y controles
│   └── ...                        # Documentación especializada adicional
├── scripts/
│   ├── build-pages.mjs           # Generador de _site/
│   └── package-zip.mjs           # Crea el ZIP fuente sin .git ni artefactos locales
├── supabase/
│   ├── functions/
│   │   ├── auth-api/
│   │   ├── letters-api/
│   │   └── media-cleanup-worker/ # Incluido, aún no desplegado
│   ├── migrations/               # Fuentes SQL locales; inventario en el documento de reconciliación
│   ├── schema/                   # Referencia del esquema
│   └── config.toml
├── tests/                        # Pruebas automatizadas
├── tools/                        # Verificación estática del proyecto
├── 404.html
├── index.html
├── .nojekyll
├── .gitignore
├── LICENSE
├── .nvmrc
├── package.json
├── package-lock.json
└── README.md
```

`assets/` es la única fuente de estilos, módulos e iconos; `index.html` y `404.html` son las únicas entradas HTML. La carpeta `public/` obsoleta se retiró. `_site/` se genera automáticamente durante la compilación y no forma parte de la distribución del código fuente.

## 6. Requisitos de desarrollo

### Antes de instalar: backend Supabase requerido

La aplicación desplegada necesita un proyecto Supabase ya configurado: esquema y permisos, bucket privado, Edge Functions compatibles y secretos de servidor cargados en el entorno de Supabase. El frontend puede instalarse, comprobarse y compilarse sin acceso administrativo a ese backend, pero no puede completar el flujo real de inicio de sesión, correspondencia ni almacenamiento por sí solo.

### Instalación mínima del frontend

- **Node.js 24.22.3** y **npm 11.19.1** son versiones fijadas por `.nvmrc`, `package.json` y el lockfile; no son recomendaciones abiertas.
- Git para clonar el repositorio y un navegador moderno para previsualizar el sitio.
- `npm ci` para instalar exactamente las dependencias de desarrollo registradas en `package-lock.json`.

Con este entorno puedes ejecutar `npm run check`, `npm run check:contrast`, `npm test` y `npm run build:pages`. Estas comprobaciones no despliegan ni modifican Supabase.

### Herramientas para pruebas avanzadas

| Tarea | Requisitos adicionales |
|---|---|
| `npm run check:edge` | Deno 2.9.8; ejecuta `deno check` sobre `auth-api`, `letters-api` y `media-cleanup-worker`, con la configuración de cada función. |
| `npm run test:edge-unit` | Deno 2.9.8; prueba el parser y los contratos HTTP compartidos, sin conectarse a producción. |
| `npm run test:a11y` | Chromium instalado con `npx playwright install --with-deps chromium`; utiliza vistas y datos de prueba locales. |
| `npm run test:e2e` | Playwright/Chromium, un proyecto Supabase aislado, dos cuentas temporales y las variables `NR_E2E_*` del workflow de seguridad. |
| `npm run test:integration` | Proyecto Supabase aislado, invitación inicial de pruebas, dos cuentas temporales, funciones compatibles y variables `NR_TEST_*`. Nunca usar producción. |
| `npm run test:db` | `psql`, proyecto aislado y `NR_TEST_CONFIRM_ISOLATED`, `NR_DB_TEST_PROJECT_REF` y `NR_TEST_DATABASE_URL`. El runner bloquea producción. |
| Exportar o generar esquema | Supabase CLI v3, URL PostgreSQL segura o proyecto previamente vinculado y uso explícito de `--remote`; consulta [`supabase/schema/README.md`](supabase/schema/README.md). |

### Operar una instancia existente o reconstruir una nueva

- **Instancia existente:** confirma primero el estado de [`docs/REMOTE_BASELINE.md`](docs/REMOTE_BASELINE.md). Para operarla se requieren acceso al proyecto Supabase, variables públicas del cliente, funciones y migraciones compatibles ya desplegadas, bucket privado y secretos privilegiados mantenidos en el entorno de servidor. Los datos, objetos privados y secretos existentes no se transportan al compilar Pages.
- **Instancia nueva desde cero:** el ZIP no es una copia restaurable de la base remota. No incluye datos de usuarios, objetos de Storage, secretos ni todas las fuentes SQL históricas; tampoco garantiza por sí solo los roles, ACL, extensiones, triggers, buckets y despliegues equivalentes. Hace falta exportar un baseline estructural, reconciliar el historial, crear esquema y permisos en un proyecto de prueba, configurar Storage y Edge Functions, cargar secretos fuera del repositorio y probar la invitación inicial. Sigue [`docs/DB_REBUILD.md`](docs/DB_REBUILD.md), [`docs/INVITATIONS.md`](docs/INVITATIONS.md) y el [runbook de release](docs/SYNC_RELEASE_RUNBOOK.md). No apliques todas las migraciones del ZIP a una instancia existente.


## 7. Configuración del frontend

La configuración pública del cliente se encuentra en `assets/js/config/app-config.js`. Estas son las claves que utiliza el frontend; los ejemplos son **placeholders**, no credenciales de una instancia activa.

| Clave | Ejemplo ficticio | Uso / exposición |
|---|---|---|
| `supabaseUrl` | `https://<PROJECT_REF>.supabase.co` | URL pública del proyecto al que se conectará el cliente |
| `publishableKey` | `sb_publishable_<PUBLIC_KEY>` | Clave publicable de cliente; no concede privilegios por sí sola y puede estar en el frontend |
| `authFunction` | `auth-api` | Nombre de la Edge Function de autenticación |
| `lettersFunction` | `letters-api` | Nombre de la Edge Function de correspondencia |

`service_role`, `sb_secret`, `SUPABASE_SECRET_KEYS`, contraseñas, tokens privados, códigos de invitación o recuperación, claves privadas VAPID, URL PostgreSQL con contraseña y secretos del worker son **credenciales privilegiadas**: nunca se incluyen en HTML, CSS, JavaScript, documentación pública, capturas ni Git. Solo la `publishableKey` y la URL del proyecto están destinadas a configuración pública.

GitHub Pages sirve archivos estáticos y no interpreta archivos `.env`. Para apuntar a otro proyecto, cambia únicamente los valores públicos correspondientes y verifica por separado que el backend y sus funciones sean compatibles.


## 8. Ejecución local

Clona el repositorio y entra en su directorio:

```bash
git clone https://github.com/DeividD11/Nuestro-rincon.git
cd Nuestro-rincon
```

Ejecuta las verificaciones:

```bash
npm ci
npm run check
npm run check:contrast
npm test
```

Genera el sitio estático:

```bash
npm run build:pages
npm run package:zip
```

`npm run package:zip` genera `dist/nuestro-rincon-source.zip`. El empaquetador excluye `.git/`, dependencias instaladas, salida `_site/`, cobertura, informes de pruebas, archivos temporales, archivos `.env` y ZIP anteriores; incluye el código fuente, documentación, pruebas y workflows. Puedes indicar otra ruta con `npm run package:zip -- --output /ruta/al/paquete.zip`.

Sirve la salida generada desde `_site/` con un servidor estático. Por ejemplo:

```bash
python -m http.server 8000 --directory _site
```

En Windows también puedes usar `py -m http.server 8000 --directory _site`. Abre `http://localhost:8000/` en el navegador. El servidor local solo sirve archivos; no sustituye las Edge Functions ni PostgreSQL.

## 9. Despliegue en GitHub Pages

El workflow `.github/workflows/pages.yml` verifica el frontend, genera `_site/`, sube el artefacto y publica el sitio estático. **Este pipeline no despliega Edge Functions ni aplica migraciones Supabase.**

### Configuración inicial

1. Abre **Settings → Pages** en el repositorio.
2. En **Build and deployment**, selecciona **GitHub Actions** como fuente.
3. Comprueba que GitHub Actions tenga permiso para publicar Pages.
4. Envía los cambios a `main` o inicia manualmente el workflow desde la pestaña **Actions**.

### Pipeline

El workflow `.github/workflows/pages.yml` separa verificación y despliegue. `.nvmrc` fija Node.js 24.22.3, `package.json` declara npm 11.19.1 y `package-lock.json` fija las dependencias de desarrollo; las acciones externas usan SHA completos verificados (con su etiqueta de versión en comentario) y Dependabot propone sus actualizaciones:

**Job `verify`** (en `pull_request`, `push` a `main` y ejecución manual):

1. Checkout del repositorio y configuración de Node.js desde `.nvmrc`; npm se fija en 11.19.1.
2. `npm ci` instala el árbol exacto desde `package-lock.json`.
3. Configura Deno 2.9.8.
4. `npm run check` y `npm run check:contrast` verifican estructura, módulos y 24 combinaciones de contraste.
5. `npm run check:edge` ejecuta `deno check` sobre `auth-api/index.ts`, `letters-api/index.ts` y `media-cleanup-worker/index.ts`, con sus configuraciones e imports.
6. `npm run test:edge-unit` ejecuta las pruebas unitarias Deno del parser/contrato compartido.
7. `npm test` ejecuta pruebas unitarias y de contrato; `npm run test:coverage` calcula cobertura de `assets/js`, aplica los umbrales configurados y genera `coverage/lcov.info`.
8. `npm run build:pages` genera `_site/`; después se instala Chromium y `npm run test:a11y` ejecuta axe-core/WCAG 2.2 A/AA.
9. Sube el informe LCOV como artefacto de diagnóstico y, si el evento es un `push` a `main` o una ejecución manual sobre `main`, genera el artefacto oficial `github-pages` desde `_site/` mediante `actions/upload-pages-artifact`.

**Job `deploy`** (solo para `main`, después de `verify`): depende de `verify` mediante `needs: verify` y ejecuta `actions/deploy-pages` sobre el artefacto `github-pages` ya publicado. No vuelve a descargar ni a empaquetar el sitio. La separación entre jobs evita consultar los metadatos de un artefacto en el mismo instante en que acaba de subirse. Una pull request nunca despliega el sitio. La protección de rama no se activa desde el código: sigue [`docs/GITHUB_BRANCH_PROTECTION.md`](docs/GITHUB_BRANCH_PROTECTION.md) para exigir el check `Verify frontend and Edge Functions` y bloquear force-push/eliminación de `main`.

Si falla una verificación o una prueba, el job `deploy` no se ejecuta.

La publicación de `auth-api`, `letters-api` y el worker se gestiona por separado mediante el workflow manual `.github/workflows/release-supabase-edge.yml`, con confirmación explícita de producción y los controles de [`docs/SYNC_RELEASE_RUNBOOK.md`](docs/SYNC_RELEASE_RUNBOOK.md). No confundas publicar Pages con desplegar el backend.

**URL del sitio:** https://deividd11.github.io/Nuestro-rincon/

## 10. Backend Supabase

Nuestro Rincón utiliza tres Edge Functions definidas en el paquete. La siguiente tabla distingue el estado real de producción de lo que solo está incluido localmente:

| Función / servicio | Responsabilidad | Estado |
|---|---|---|
| `auth-api` | Registro, inicio de sesión, renovación, revocación, recuperación y gestión de cuentas | **Activo en producción** |
| `letters-api` | Cartas, respuestas, borradores, carpetas, preferencias, sesiones y notificaciones internas | **Activo en producción**; Web Push no está habilitado |
| `media-cleanup-worker` | Descubrimiento y eliminación controlada de objetos privados huérfanos de Storage | **Incluido en el ZIP; pendiente de despliegue**. No hay ejecución programada activa |

Las tres funciones están definidas en `supabase/config.toml` con `verify_jwt = false` porque el producto no utiliza Supabase Auth. La autenticación de la aplicación se realiza mediante tokens opacos propios, que las Edge Functions validan consultando sus hashes y vencimientos en PostgreSQL. El worker exige un secreto de ejecución y pruebas con objetos sintéticos antes de habilitar la programación; consulta [`docs/PRIVATE_MEDIA_CLEANUP.md`](docs/PRIVATE_MEDIA_CLEANUP.md).

Supabase inyecta la credencial de servidor en el runtime de Edge Functions. No debe copiarse a la configuración del navegador. Las claves/secretos privilegiados se mantienen únicamente en el entorno de servidor; la clave `publishableKey` es una credencial pública distinta. Consulta [`docs/SECURITY.md`](docs/SECURITY.md).

### Estado remoto y candidatos locales

El estado vigente, las versiones, el historial remoto y la reconciliación se mantienen en un solo lugar: [`docs/REMOTE_BASELINE.md`](docs/REMOTE_BASELINE.md). El resumen de remediación se versiona en [`REMEDIATION_README.md`](REMEDIATION_README.md); el inventario SQL local está en [`docs/MIGRATION_RECONCILIATION_2026-12.md`](docs/MIGRATION_RECONCILIATION_2026-12.md).

- **Activo en producción:** `auth-api` y `letters-api`, según el baseline.
- **Incluido en el ZIP:** `media-cleanup-worker`; no debe confundirse con un servicio desplegado.
- **Candidato local:** sondeo adaptativo autenticado y URL firmadas de menor vigencia. El código local no demuestra que la capacidad esté activa en producción.
- **Pendiente de despliegue coordinado:** frontend y `letters-api` deben publicarse juntos para cambiar Broadcast por sondeo autenticado y ajustar la vigencia de firmas.
- **Web Push:** preparado en el paquete, pero no habilitado en producción; requiere configuración VAPID y publicación compatible. La bandeja interna sigue siendo el canal persistente.

GitHub Pages publica solo el frontend. El workflow manual `release-supabase-edge.yml` publica Edge Functions de forma independiente y requiere el procedimiento y la confirmación descritos en [`docs/SYNC_RELEASE_RUNBOOK.md`](docs/SYNC_RELEASE_RUNBOOK.md). No ejecutes una publicación parcial ni uses el ZIP como reconstrucción completa de una base vacía.


## 11. Seguridad, privacidad y límites conocidos

> **El cifrado de extremo a extremo (E2EE, end-to-end encryption) todavía no está implementado.** Las cartas y borradores pueden permanecer en texto legible en PostgreSQL y en el almacenamiento local del navegador. `docs/E2EE_ARCHITECTURE.md` es una propuesta de diseño, no una garantía de cifrado activo. No almacenes información especialmente sensible bajo la expectativa de que el servidor no pueda leerla.

### Controles implementados

- Autenticación propia; no se utiliza Supabase Auth.
- Contraseñas derivadas con PBKDF2-HMAC-SHA256 mediante Web Crypto, 600.000 iteraciones y sal aleatoria individual.
- Tokens de sesión aleatorios; se almacena el hash del token de acceso.
- Tokens de renovación (`refresh tokens`) rotatorios y detección de reutilización.
- Validación de sesión e identidad en el backend.
- Limitación de intentos de acceso y recuperación.
- Un código de respaldo individual, aleatorio y de un solo uso por cuenta en el flujo de producción actualmente desplegado; PostgreSQL solo almacena su hash. El paquete local de diez códigos todavía no está activo en producción.
- RLS y restricciones de permisos para las tablas y RPC privadas.
- Validación de pertenencia a cartas e hilos.
- Sanitización del HTML de las cartas con listas permitidas.
- Respuestas API con encabezados de protección y políticas de no almacenamiento.

### Limitaciones que deben conocerse

- La aplicación admite dos cuentas activas. El registro exige una invitación privada válida; no se puede completar solo con la URL pública. La primera cuenta activa genera desde Configuración un código aleatorio de 256 bits, de un solo uso y válido durante siete días. PostgreSQL conserva únicamente su hash; el código se muestra una sola vez.
- El código de invitación se muestra una sola vez y debe compartirse por un canal privado. Si se pierde antes de utilizarse, revoca esa invitación pendiente y genera otra. Esto no reemplaza al código personal de recuperación, que sirve para restablecer la contraseña de una cuenta ya creada.
- En una instalación Supabase vacía, la primera invitación de bootstrap se genera manualmente desde el SQL Editor; ese procedimiento solo está autorizado para el rol PostgreSQL `postgres` y se describe en [`docs/INVITATIONS.md`](docs/INVITATIONS.md).
- No hay CAPTCHA, segundo factor ni recuperación por correo.
- Si se pierden todos los códigos de respaldo y la sesión ya no está activa, no hay recuperación por correo. No se debe intentar restablecer la cuenta mediante una operación administrativa improvisada.
- Web Push está preparado en el código, pero **no está activo en producción**: faltan la publicación compatible, secretos VAPID y validación aislada. No se afirma que se hayan enviado avisos externos reales.
- El transporte de notificaciones activo en producción sigue siendo Broadcast público. El sondeo periódico autenticado (polling: consultas repetidas del navegador al backend a intervalos) es un candidato local, pendiente de release coordinado. Consulta [`docs/REALTIME_AUTH_BRIDGE.md`](docs/REALTIME_AUTH_BRIDGE.md).
- El contenido de las cartas se procesa en texto legible en las Edge Functions y PostgreSQL. **E2EE todavía no está implementado**; la arquitectura propuesta y sus riesgos están documentados en [`docs/E2EE_ARCHITECTURE.md`](docs/E2EE_ARCHITECTURE.md).
- `sessionStorage` mantiene el token de renovación (`refresh token`), que permite solicitar un nuevo token de acceso sin repetir el inicio de sesión, y lo limita a la pestaña. `localStorage` conserva temporalmente el código de recuperación pendiente, sin guardar la contraseña. Un XSS persistente podría comprometer una sesión o leer un código pendiente; la sanitización y la CSP forman parte de las defensas, pero no sustituyen una auditoría de seguridad.
- No se declara una auditoría de penetración ni una evaluación dinámica exhaustiva de IDOR/XSS.

Lee [`docs/SECURITY.md`](docs/SECURITY.md) y [`docs/INVITATIONS.md`](docs/INVITATIONS.md) antes de operar el registro. No publiques `service_role`, `sb_secret`, `SUPABASE_SECRET_KEYS`, contraseñas, tokens de acceso o renovación, códigos de invitación/recuperación, claves privadas VAPID, URL PostgreSQL con contraseña ni secretos del worker. No confundas la clave `publishableKey` con una credencial privilegiada.

## 12. Calidad y pruebas

Los comandos principales son:

| Comando | Resultado |
|---|---|
| `npm run check` | Verifica archivos requeridos, sintaxis de módulos, imports, recursos locales, configuración y workflow |
| `npm run test:edge-unit` | Comprueba la lectura incremental del cuerpo, media types, JSON mal formado, límite de bytes y mapeo de errores en Deno |
| `npm run check:edge` | Ejecuta `deno check` sobre `auth-api`, `letters-api` y `media-cleanup-worker` con la configuración de cada función y sus imports |
| `npm run check:contrast` | Audita 24 combinaciones de color de la paleta clara y oscura |
| `npm run test:a11y` | Ejecuta axe-core en Chromium para nueve vistas y ambos temas, incluidos errores, recuperación, Papelera y confirmación destructiva; requiere `npm ci` y Chromium |
| `npm test` | Ejecuta las pruebas de contrato, seguridad, fiabilidad, sesiones, diseño adaptable, búsqueda literal y configuración CI |
| `npm run test:coverage` | Repite la suite con cobertura real de `assets/js`, aplica mínimos de líneas/funciones/ramas y genera `coverage/lcov.info` |
| `npm run build:pages` | Genera el sitio estático en `_site/` |
| `npm run package:zip` | Crea el ZIP fuente sin `.git/`, `.env`, dependencias, build ni resultados locales |
| `npm run test:integration` | Ejecuta escenarios HTTP reales de dos cuentas, sesiones, concurrencia, idempotencia y límites; requiere Supabase aislado |
| `npm run test:e2e` | Ejecuta Playwright en Chromium de escritorio y móvil; requiere un proyecto aislado, dos cuentas y variables `NR_E2E_*` |
| `npm run test:db` | Ejecuta diez archivos pgTAP: rate limits de autenticación, purga compartida, renombrado transaccional, paquete de recuperación, paginación cursor, límites API/Web Push y semántica de búsqueda y limpieza de Storage; bloquea producción. Incluye `private_media_cleanup_queue.test.sql` |

Los diez archivos ejecutados por el runner son: `auth_rate_limits.test.sql`, `shared_letter_purge.test.sql`, `profile_rename_transaction.test.sql`, `recovery_code_bundles.test.sql`, `cursor_pagination.test.sql`, `api_rate_limits_and_push.test.sql`, `search_semantics.test.sql`, `private_media_cleanup_queue.test.sql`, `remediation_security.test.sql` y `media_cleanup_orphan_discovery.test.sql`.

La distribución incorpora pruebas de contratos, recuperación idempotente, aislamiento y regresiones. Los registros del historial y del informe de remediación corresponden a ejecuciones con cortes distintos; no deben sumarse ni tratarse como un contador único actual. Consulta [`docs/CHANGELOG.md`](docs/CHANGELOG.md) para las notas históricas y [`REMEDIATION_README.md`](REMEDIATION_README.md) para el corte de validación local.

### Pruebas de seguridad y entornos aislados

Las pruebas pgTAP, integración HTTP y E2E usan un proyecto Supabase desechable, nunca producción. La guía [`docs/SECURITY_TESTING.md`](docs/SECURITY_TESTING.md) detalla las variables de protección, la preparación de dos cuentas y los escenarios que consumen datos de prueba. No ejecutes pruebas destructivas desde una instalación local o una instancia que contenga datos reales.

Todavía se requieren pruebas manuales con NVDA, VoiceOver y TalkBack; consulta [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md). La suite no sustituye pruebas de integración con el backend remoto ni una inspección en dispositivos físicos. Antes de una publicación importante, valida el registro, acceso, borradores, envío y respuesta, recuperación, Papelera, cierre de sesión y cambio de dispositivo.

## 13. Solución de problemas

| Síntoma | Comprobación recomendada |
|---|---|
| GitHub Pages no publica | Revisa **Settings → Pages**, que la fuente sea **GitHub Actions**, los permisos `pages: write` e `id-token: write` del job `deploy` y el último registro de **Actions**. El job `verify` debe subir `github-pages` con `actions/upload-pages-artifact`; `deploy` debe depender de `verify`. Si el artefacto aparece en la lista del run pero `deploy-pages` no puede leer sus metadatos, vuelve a ejecutar el job `deploy` una vez que la carga haya terminado y revisa el estado de GitHub. |
| La verificación falla por `public/` | Elimina la copia antigua. La fuente web es la raíz del repositorio y `assets/`; `_site/` se genera al compilar. |
| No se conecta a Supabase | Comprueba URL y clave `publishable` en `app-config.js`, el estado de las funciones y la consola del navegador. |
| No se puede guardar un borrador | No cierres ni descartes la copia local. Comprueba la conexión, vuelve a sincronizar y revisa si la interfaz muestra un conflicto de revisión. |
| La segunda persona no aparece como destinataria | La cuenta debe haberse registrado. Los borradores provisionales no se comparten ni se envían automáticamente. |
| Se perdió el acceso | Utiliza el código de recuperación personal, si se conservó. No existe recuperación por correo. |

## 14. Documentación adicional

- [`REMEDIATION_README.md`](REMEDIATION_README.md): informe de remediación versionado, con corte de validación local y tareas pendientes; el estado remoto vigente se mantiene en `docs/REMOTE_BASELINE.md`.
- [`docs/CHANGELOG.md`](docs/CHANGELOG.md): historial técnico y notas históricas de validación por versión.
- [`docs/REMOTE_BASELINE.md`](docs/REMOTE_BASELINE.md): única fuente del estado remoto vigente; conserva snapshots históricos claramente separados.
- [`docs/MIGRATION_RECONCILIATION_2026-12.md`](docs/MIGRATION_RECONCILIATION_2026-12.md): inventario local de SQL y referencia a la reconciliación remota en el baseline.
- [`docs/PRODUCTION_REMEDIATION_2026-12-02.md`](docs/PRODUCTION_REMEDIATION_2026-12-02.md): evidencia resumida de las dos migraciones aplicadas.
- [`docs/ACCOUNT_RECOVERY.md`](docs/ACCOUNT_RECOVERY.md): formato y estado de publicación de códigos de recuperación.
- [`docs/MEDIA_AND_AVATARS.md`](docs/MEDIA_AND_AVATARS.md): bucket privado, límites de imágenes, miniaturas y publicación coordinada.
- [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md): navegación por teclado, gestión del foco, regiones de anuncios, auditoría axe-core, paleta de contraste y matriz manual con lectores de pantalla. Las comprobaciones con NVDA, VoiceOver y TalkBack siguen pendientes de ejecución manual.
- [`docs/CI_RELEASE_POLICY.md`](docs/CI_RELEASE_POLICY.md): verificaciones automáticas y pasos aislados obligatorios antes de publicar cambios de backend.
- [`docs/PAGINATION.md`](docs/PAGINATION.md): cursor keyset para carpetas, hilos y notificaciones.
- [`docs/LETTER_SEARCH_PERFORMANCE.md`](docs/LETTER_SEARCH_PERFORMANCE.md): estado de búsqueda, EXPLAIN, pg_trgm candidato y benchmark en branch aislada.
- [`docs/GITHUB_BRANCH_PROTECTION.md`](docs/GITHUB_BRANCH_PROTECTION.md): ruleset recomendado para proteger `main` (requiere activación manual en GitHub).
- [`docs/PUSH_NOTIFICATIONS_ROADMAP.md`](docs/PUSH_NOTIFICATIONS_ROADMAP.md): estado de Web Push, secretos VAPID, consentimiento, payload genérico y revocación.
- [`docs/REALTIME_AUTH_BRIDGE.md`](docs/REALTIME_AUTH_BRIDGE.md): candidato local de sondeo autenticado, distinto del Broadcast activo en producción hasta un release coordinado.
- [`docs/SECURITY.md`](docs/SECURITY.md): límites de confianza, sesiones, autenticación y controles de privacidad.
- [`docs/SECURITY_TESTING.md`](docs/SECURITY_TESTING.md): preparación de pruebas destructivas solo en entornos Supabase aislados.
- [`docs/INVITATIONS.md`](docs/INVITATIONS.md): generación y uso de invitaciones privadas.
- [`docs/CONTROLLER_ARCHITECTURE.md`](docs/CONTROLLER_ARCHITECTURE.md): detalle técnico de controladores, vistas y coordinación.
- [`docs/LETTERS_CONSISTENCY.md`](docs/LETTERS_CONSISTENCY.md): semántica de carpetas, deduplicación, navegación rápida entre respuestas, borradores no vacíos, consistencia visual y eliminación compartida.
- [`docs/E2EE_ARCHITECTURE.md`](docs/E2EE_ARCHITECTURE.md): diseño, límites, recuperación de claves y migración futura del cifrado de extremo a extremo.
- [`docs/SYNC_RELEASE_RUNBOOK.md`](docs/SYNC_RELEASE_RUNBOOK.md): sincronización segura de código, historial Git, migraciones y Edge Functions.
- [`docs/BACKUP_RESTORE.md`](docs/BACKUP_RESTORE.md): procedimiento de copias cifradas y restauración de prueba; requiere configurar un bucket y credenciales externas.
- [`supabase/schema/README.md`](supabase/schema/README.md): referencia del esquema disponible.

<p><small>Hecho para conservar palabras importantes en un espacio privado.</small></p>

## 15. Licencia

El código se publica para consulta con **Todos los derechos reservados**. La visibilidad pública del repositorio no concede una licencia para reutilizar, modificar o redistribuir el proyecto. Consulta [`LICENSE`](LICENSE) y solicita autorización expresa al titular para cualquier uso no permitido.
