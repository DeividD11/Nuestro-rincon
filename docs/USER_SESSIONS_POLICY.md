# Política JWT heredada en `public.user_sessions`

La base remota tiene una política SELECT llamada `current JWT may see only its own active session`, dirigida a `authenticated`. Exige que `session_id` y `sub` coincidan con el registro de sesión y el usuario, que la sesión no esté revocada ni vencida y que el issuer sea exactamente `https://tiqbmuubpbmxqvtkcdhq.supabase.co/functions/v1/auth-issuer`.

El flujo vigente de Nuestro Rincón usa tokens opacos, valida su hash en `requireSession` y no emite JWT de usuario de Supabase. En el inventario remoto no aparece una Edge Function `auth-issuer`; además `anon` y `authenticated` no tienen grants directos sobre las tablas de aplicación. Por tanto, la política parece residual/inactiva.

**No se elimina en esta remediación.** Una política que hoy parece inactiva puede formar parte de una integración externa no incluida en el ZIP. Antes de retirarla, confirmar en Dashboard/logs, repositorios externos y clientes activos que nadie emite ese issuer ni consulta `user_sessions` como `authenticated`. Si se confirma que no hay consumidor, una migración independiente puede eliminar únicamente esa política; no debe conceder grants a roles de API ni alterar las sesiones.
