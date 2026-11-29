# Actualización inmediata de notificaciones

## Estado de esta versión

La aplicación añade Broadcast de Supabase Realtime para avisar a las pestañas abiertas cuando una operación cambia la bandeja de notificaciones. No utiliza Supabase Auth y no convierte el token opaco de Nuestro Rincón en un JWT.

El navegador solicita `notifications:realtime` a `letters-api`. Esa operación valida la sesión opaca y devuelve un nombre de canal impredecible derivado en el servidor mediante HMAC-SHA256 sobre el UUID de la cuenta y el UUID de la sesión. El canal se limita a esa sesión. El backend solo publica hacia sesiones que continúan activas, no revocadas y dentro de sus vencimientos de inactividad y absolutos.

## Datos y límites de confianza

- El canal Broadcast es público en el sentido del transporte Realtime: no usa las políticas de `realtime.messages` ni una identidad JWT. **No debe describirse como un canal privado con RLS.** La capacidad para conocer el tema es aleatoria, derivada con un secreto de servidor y entregada únicamente después de validar la sesión actual.
- El servidor publica solamente `{ version, at }` como señal de invalidación. No incluye ID de carta, asunto, nombre, remitente, HTML, cuerpo ni URL de imagen.
- Después de recibir la señal, el navegador vuelve a llamar al endpoint `notifications` con su token opaco. La Edge Function vuelve a validar la sesión y solo devuelve las notificaciones de esa cuenta.
- El HMAC incluye `userId` y `sessionId`. Cuando una sesión se revoca o vence, deja de formar parte de los destinos de publicación; otra sesión de la misma cuenta tiene otro tópico.
- Una persona que obtuviera el nombre de un tópico podría observar el momento de las señales o enviar señales redundantes al canal público. No podría consultar el contenido de la bandeja sin un token válido de Nuestro Rincón. El cliente agrupa señales y limita el ritmo de recarga a una actualización como máximo cada 1,2 segundos.
- El tema no es una sustitución de la autorización de datos: nunca se utiliza para leer cartas, imágenes o notificaciones. Es solo una capacidad de invalidación de alcance por sesión.
- Si una evaluación de privacidad exige que incluso los metadatos temporales estén protegidos por RLS, la opción adecuada es el puente OIDC/JWKS asimétrico con JWT de corta duración y canales privados. No se debe cambiar este canal a `private: false` para transmitir contenido.

## Eventos publicados

`letters-api` reúne los UUID de los participantes afectados después de que confirma una operación. Para cada destinatario consulta sesiones aún activas y publica en sus tópicos:

- envío de carta o respuesta;
- edición de una carta ya enviada;
- lectura de un hilo;
- traslado a Papelera, restauración o eliminación definitiva;
- marcado de una notificación como leída.

Los eventos de borradores que solo existen en el dispositivo o las modificaciones de autoguardado no producen avisos a la otra cuenta.

El envío usa el endpoint REST de Broadcast desde la Edge Function. La clave privada que se inyecta a las Edge Functions nunca llega al navegador. Se conserva una señal genérica; las operaciones de lectura continúan autenticadas por la sesión propia.

## Ciclo de vida y respaldo

- Un WebSocket por sesión activa; heartbeat cada 20 segundos.
- Reconexión con backoff exponencial. Al regresar de segundo plano, recuperar conexión o volver al foco, se hace una reconciliación inmediata.
- El socket se cierra mientras la pestaña está oculta para reducir actividad en segundo plano.
- El `AdaptivePoller` sigue disponible como respaldo: 30 segundos mientras la pestaña está activa y 2 minutos en reposo, pero no consulta datos si Realtime está conectado. Si el backend todavía no reconoce `notifications:realtime`, el cliente deja de reintentar esa acción y mantiene el sondeo anterior hasta que se publique la Edge Function actualizada.

## Publicación

1. Desde la raíz del repositorio, desplegar primero la Edge Function actualizada: `supabase functions deploy letters-api --project-ref tiqbmuubpbmxqvtkcdhq`. El paquete incluye `letters-api/index.ts` y `_shared/core.ts`.
2. Publicar después el frontend de GitHub Pages para que solicite la acción `notifications:realtime`.
3. No requiere migración SQL, activar Postgres Changes, habilitar Supabase Auth ni añadir secretos: usa la clave privada de Edge Functions ya inyectada por Supabase y la clave publicable que el frontend ya utiliza.
4. Si el frontend se publicó antes que la función, recarga la pestaña una vez que el despliegue de `letters-api` haya terminado: el cliente deja de reintentar deliberadamente una acción no soportada y mantiene el polling de respaldo hasta esa recarga.
5. Comprobar con dos sesiones distintas: enviar una carta, editar una enviada, leerla y moverla a Papelera. La cuenta afectada debe actualizar su bandeja sin esperar al sondeo de respaldo.

Referencias oficiales: [Broadcast](https://supabase.com/docs/guides/realtime/broadcast) y [Realtime WebSocket Protocol](https://supabase.com/docs/guides/realtime/protocol).
