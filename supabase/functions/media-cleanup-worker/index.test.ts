import {
  constantTimeEqual,
  isAllowedCleanupObjectPath,
  isAuthorizedCleanupRequest,
  isValidCleanupJobId,
  isValidCleanupToken
} from './index.ts';

Deno.test('acepta tokens aleatorios URL-safe de 40 a 256 caracteres', () => {
  if (!isValidCleanupToken('a'.repeat(40))) throw new Error('Debe aceptar longitud mínima.');
  if (!isValidCleanupToken('AZaz09_-'.repeat(32))) throw new Error('Debe aceptar longitud máxima.');
  if (isValidCleanupToken('a'.repeat(39))) throw new Error('No debe aceptar tokens cortos.');
  if (isValidCleanupToken('a'.repeat(257))) throw new Error('No debe aceptar tokens demasiado largos.');
  if (isValidCleanupToken('a'.repeat(39) + ' ')) throw new Error('No debe aceptar espacios.');
});

Deno.test('compara tokens sin cortar por el primer carácter distinto', () => {
  if (!constantTimeEqual('token-seguro', 'token-seguro')) throw new Error('Los tokens iguales deben coincidir.');
  if (constantTimeEqual('token-seguro', 'token-segura')) throw new Error('Los tokens distintos no deben coincidir.');
  if (constantTimeEqual('token', 'token-largo')) throw new Error('Las longitudes distintas no deben coincidir.');
});

Deno.test('acepta solo rutas canónicas de adjuntos privados y avatares', () => {
  const letter = 'letters/123e4567-e89b-12d3-a456-426614174000/123e4567-e89b-12d3-a456-426614174001/123e4567-e89b-12d3-a456-426614174002.webp';
  const avatar = '123e4567-e89b-12d3-a456-426614174000/avatars/123e4567-e89b-12d3-a456-426614174003.png';
  if (!isAllowedCleanupObjectPath(letter)) throw new Error('Debe aceptar ruta de adjunto válida.');
  if (!isAllowedCleanupObjectPath(avatar)) throw new Error('Debe aceptar ruta de avatar válida.');
  for (const invalid of [
    '../private/key',
    'other-bucket/file.png',
    'letters/not-a-uuid/user/image.webp',
    '123e4567-e89b-12d3-a456-426614174000/profile.png',
    '123e4567-e89b-12d3-a456-426614174000/avatars/123e4567-e89b-12d3-a456-426614174003.svg',
    42,
    null
  ]) {
    if (isAllowedCleanupObjectPath(invalid)) throw new Error(`No debe aceptar ruta inválida: ${String(invalid)}`);
  }
});

Deno.test('valida UUID del trabajo antes de completar o reintentar', () => {
  if (!isValidCleanupJobId('123e4567-e89b-12d3-a456-426614174000')) throw new Error('Debe aceptar UUID.');
  if (isValidCleanupJobId('not-a-uuid')) throw new Error('No debe aceptar ID arbitrario.');
});

Deno.test('solo autoriza el Bearer exacto cuando ambos tokens tienen forma válida', () => {
  const token = 'safe-token_'.repeat(5);
  const valid = new Request('https://unit.test/worker', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  const wrong = new Request('https://unit.test/worker', { method: 'POST', headers: { Authorization: `Bearer ${'x'.repeat(token.length)}` } });
  const malformed = new Request('https://unit.test/worker', { method: 'POST', headers: { Authorization: `Bearer ${'x'.repeat(39)}` } });
  const missing = new Request('https://unit.test/worker', { method: 'POST' });
  if (!isAuthorizedCleanupRequest(valid, token)) throw new Error('Debe autorizar token correcto.');
  if (isAuthorizedCleanupRequest(wrong, token)) throw new Error('No debe autorizar token incorrecto.');
  if (isAuthorizedCleanupRequest(malformed, token)) throw new Error('No debe autorizar token con forma inválida.');
  if (isAuthorizedCleanupRequest(missing, token)) throw new Error('No debe autorizar sin Bearer.');
  if (isAuthorizedCleanupRequest(valid, '')) throw new Error('No debe autorizar si falta el secreto esperado.');
});
