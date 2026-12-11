# Notificaciones: candidato local de sondeo adaptativo

## Estado del transporte

**Este documento describe el candidato incluido en el ZIP, no el transporte activo en producción.** El baseline remoto vigente indica que `letters-api` desplegada continúa usando Broadcast público. La implementación local reemplaza ese canal por sondeo autenticado y necesita desplegarse en conjunto con el frontend; no se debe describir como una capacidad ya activa en el proyecto remoto.

El sondeo periódico (polling) es una consulta repetida del frontend a `letters-api` a intervalos definidos. En el paquete local, `AdaptivePoller` usa la sesión opaca propia de Nuestro Rincón:

- 30 segundos mientras la pestaña tiene actividad reciente.
- 2 minutos después de 90 segundos sin actividad.
- La consulta se detiene cuando la pestaña está oculta, no hay conexión o la sesión deja de ser válida.
- Al recuperar foco/conectividad se despierta el poller, sujeto a un intervalo mínimo de 15 segundos.
- El refresco inicial se ejecuta inmediatamente al iniciar el ciclo.

La lectura de notificaciones pasa por `requireSession` y el filtro por usuario se realiza en `letters-api`. Estas reglas describen el código candidato local y solo serán efectivas en producción después del release coordinado.

## Por qué no se cambió a canales privados directamente

El producto usa sesiones opacas propias, no JWT de Supabase Auth. La autorización de canales privados de Realtime se evalúa con el JWT del proyecto y políticas RLS sobre `realtime.messages`. Cambiar solo la propiedad del cliente a `private: true` no crea identidad ni autorización: rechazaría las conexiones actuales o dejaría una política sin identidad confiable.

La migración a Realtime privado queda como evolución separada: requiere configurar un firmante JWT/JWKS válido para el proyecto, emitir tokens de muy corta duración ligados a una sesión activa y definir políticas de `realtime.messages` para lectura/escritura. No se debe reutilizar ni exponer la clave `service_role` como JWT del navegador.

## Pruebas funcionales requeridas

Con dos sesiones reales:

1. Enviar una carta y verificar que la bandeja de la otra cuenta se actualiza dentro del intervalo activo.
2. Marcar una notificación como leída y verificar el estado optimista y la reconciliación del servidor.
3. Ocultar la pestaña durante más de dos minutos y confirmar que no hay peticiones periódicas mientras está oculta.
4. Volver a la pestaña y confirmar una actualización inmediata, sin duplicados ni cierre de sesión espurio.
5. Revocar una sesión y verificar que el poller de esa sesión termina al recibir 401.

Una vez publicado en conjunto, el candidato dejará de depender del Broadcast público y actualizará la bandeja mediante sondeo autenticado. Hasta ese release, no atribuyas ese comportamiento a producción.
