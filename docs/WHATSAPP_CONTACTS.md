# Avisos voluntarios por WhatsApp

## Experiencia

Cada cuenta puede guardar su propio número en formato internacional E.164 (por ejemplo, `+573001234567`). El número no se comparte por defecto. La casilla **Compartir mi número con la otra cuenta** registra el consentimiento explícito para que la segunda cuenta pueda leerlo.

Después de enviar una carta o una respuesta, la aplicación pregunta mediante el diálogo `nr-dialog` si se desea abrir WhatsApp. La URL `https://wa.me/` lleva un mensaje breve ya redactado, pero **no envía el mensaje automáticamente**: la persona debe confirmar el envío dentro de WhatsApp. El mensaje no incluye el título ni el contenido privado de la carta.

Si la otra cuenta no ha guardado y compartido su número, la aplicación explica qué falta y no intenta abrir WhatsApp.

## Activación necesaria

El backend de producción ya está preparado: la migración `20261211063843_whatsapp_contact_sharing.sql` está aplicada en el proyecto Supabase `tiqbmuubpbmxqvtkcdhq` y `letters-api` v20 está activa. El despliegue conservó la autenticación personalizada con `verify_jwt=false`; la función valida la sesión opaca dentro de la propia Edge Function.

Para habilitar la experiencia a las dos personas: 

1. Publicar este frontend en GitHub Pages.
2. Cada persona registra su propio número en formato E.164.
3. Cada persona decide por separado si comparte el número con la otra cuenta.
4. Después de enviar una carta o respuesta, cualquiera podrá abrir WhatsApp con un aviso genérico si la pareja ha compartido su número. El mensaje se confirma manualmente dentro de WhatsApp.

No se usa el número como método de inicio de sesión ni como dato de recuperación de cuenta.

## Datos y privacidad

- Los números son opcionales y se guardan en `user_profiles`.
- El permiso por defecto es `false`.
- El backend solo devuelve el número de la otra cuenta si la cuenta titular activó el permiso y está activa.
- Desactivar el permiso o borrar el número revoca la disponibilidad para futuros avisos.
- No se almacenan mensajes de WhatsApp ni se confirma su entrega desde Nuestro Rincón.
