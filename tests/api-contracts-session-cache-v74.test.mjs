import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLetterPageResponse, assertMediaUploadResponse, assertSessionPayload, assertSessionsResponse, assertSettingsResponse
} from '../assets/js/utils/api-contracts.js';
import { SessionService } from '../assets/js/services/session-service.js';
import { LetterRepository } from '../assets/js/repositories/letter-repository.js';
import { SessionTokenStorage } from '../assets/js/services/session-token-storage.js';
import { LruTtlCache } from '../assets/js/utils/lru-ttl-cache.js';
import { formatDate, resolveTimeZone } from '../assets/js/utils/format.js';
import { startBlobDownload } from '../assets/js/utils/blob-download.js';
import { APP_CONFIG } from '../assets/js/config/app-config.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
}

function validSession(userId = 'user-a', sessionId = 'session-a', refreshToken = 'refresh-a') {
  return {
    ok: true, accessToken: `access-${userId}`, refreshToken, sessionId,
    user: { id: userId, username: userId, displayName: userId }
  };
}

test('los contratos de sesión rechazan payloads incompletos antes de mutar', () => {
  assert.throws(() => assertSessionPayload({ accessToken: 'token', user: { id: 'u' } }), error => error.code === 'SESSION_RESPONSE_INVALID');
  assert.doesNotThrow(() => assertSessionPayload(validSession()));
});

test('settings, páginas, sesiones y permiso de upload validan su shape mínimo', () => {
  assert.throws(() => assertSettingsResponse({ settings: [] }), error => error.code === 'SETTINGS_RESPONSE_INVALID');
  assert.doesNotThrow(() => assertSettingsResponse({ settings: { theme: 'dark', time_zone: 'UTC', in_app_notifications_enabled: true }, profile: {} }));
  assert.throws(() => assertLetterPageResponse({ items: [], hasMore: true, limit: 40 }), error => error.code === 'LETTER_PAGE_RESPONSE_INVALID');
  assert.doesNotThrow(() => assertLetterPageResponse({ items: [{ id: 'letter-1', status: 'draft' }], hasMore: false, limit: 40, nextCursor: null }));
  assert.throws(() => assertSessionsResponse({ sessions: [{ id: 's' }] }), error => error.code === 'SESSIONS_RESPONSE_INVALID');
  assert.doesNotThrow(() => assertSessionsResponse({ sessions: [{ id: 's', isCurrent: true }] }));
  const path = '11111111-1111-4111-8111-111111111111/avatars/22222222-2222-4222-8222-222222222222.webp';
  const uploadUrl = `${APP_CONFIG.supabaseUrl}/storage/v1/object/upload/sign/private-media/${path}?token=one-use`;
  assert.doesNotThrow(() => assertMediaUploadResponse({ path, uploadUrl, bucket: 'private-media' }, 'avatar'));
  assert.throws(() => assertMediaUploadResponse({ path, uploadUrl: 'https://attacker.test/x', bucket: 'private-media' }, 'avatar'), error => error.code === 'MEDIA_UPLOAD_RESPONSE_INVALID');
  assert.throws(() => assertMediaUploadResponse({
    path,
    uploadUrl: `${APP_CONFIG.supabaseUrl}/storage/v1/object/upload/sign/private-media/11111111-1111-4111-8111-111111111111/avatars/33333333-3333-4333-8333-333333333333.webp?token=one-use`,
    bucket: 'private-media'
  }, 'avatar'), error => error.code === 'MEDIA_UPLOAD_RESPONSE_INVALID');
});

test('LetterRepository aplica contratos en settings, pages, sessions y uploads', async () => {
  const validPage = { items: [{ id: 'l1', status: 'sent' }], hasMore: false, limit: 40, nextCursor: null };
  const calls = [];
  const api = { letters: async (action, payload) => {
    calls.push(action);
    if (action === 'list') return validPage;
    if (action === 'settings:get') return { settings: { theme: 'system' }, profile: {} };
    if (action === 'sessions') return { sessions: [] };
    if (action === 'media:prepare-upload') return {
      path: '11111111-1111-4111-8111-111111111111/avatars/22222222-2222-4222-8222-222222222222.jpg',
      uploadUrl: `${APP_CONFIG.supabaseUrl}/storage/v1/object/upload/sign/private-media/11111111-1111-4111-8111-111111111111/avatars/22222222-2222-4222-8222-222222222222.jpg?token=mock`, bucket: 'private-media'
    };
    return {};
  } };
  const repository = new LetterRepository(api);
  assert.equal((await repository.list()).items.length, 1);
  assert.equal((await repository.settings()).settings.theme, 'system');
  assert.equal((await repository.sessions()).sessions.length, 0);
  assert.equal((await repository.prepareMediaUpload({ kind: 'avatar' })).bucket, 'private-media');
  assert.deepEqual(calls, ['list', 'settings:get', 'sessions', 'media:prepare-upload']);
});

test('SessionTokenStorage encapsula el refresh token y detecta storage bloqueado', () => {
  const storage = memoryStorage();
  const tokenStorage = new SessionTokenStorage('refresh-key', () => storage);
  assert.equal(tokenStorage.read(), null);
  assert.equal(tokenStorage.write('refresh-a'), true);
  assert.equal(tokenStorage.read(), 'refresh-a');
  assert.equal(tokenStorage.clear(), true);
  assert.equal(tokenStorage.read(), null);
  const blocked = new SessionTokenStorage('refresh-key', () => { throw new DOMException('blocked', 'SecurityError'); });
  assert.equal(blocked.read(), null);
  assert.equal(blocked.available, false);
  assert.equal(blocked.write('refresh'), false);
});

test('un finally de refresh antiguo no limpia la operación de la identidad nueva', async t => {
  const previousStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = memoryStorage();
  t.after(() => { globalThis.sessionStorage = previousStorage; });
  const first = deferred();
  const second = deferred();
  let calls = 0;
  const session = new SessionService({ auth: () => (++calls === 1 ? first.promise : second.promise) });
  session.setSession(validSession('user-a', 'session-a', 'refresh-a'));
  const oldOperation = session.refreshSession();
  session.setSession(validSession('user-b', 'session-b', 'refresh-b'));
  const newOperation = session.refreshSession();
  assert.notEqual(session.refreshOperation.promise, oldOperation);
  first.resolve(validSession('user-a', 'session-a', 'refresh-a-rotated'));
  await oldOperation;
  assert.equal(session.refreshOperation.promise, newOperation);
  assert.equal(session.user.id, 'user-b');
  second.resolve(validSession('user-b', 'session-b', 'refresh-b-rotated'));
  await newOperation;
  assert.equal(session.refreshToken, 'refresh-b-rotated');
  assert.equal(session.refreshOperation, null);
});

test('LruTtlCache impone tamaño máximo, renueva uso y expira valores vencidos', () => {
  let now = 1000;
  const cache = new LruTtlCache({ maxEntries: 2, now: () => now });
  cache.set('a', { expiresAt: 5000, value: 1 });
  cache.set('b', { expiresAt: 5000, value: 2 });
  assert.equal(cache.get('a').value, 1); // a pasa a ser el más reciente
  cache.set('c', { expiresAt: 5000, value: 3 });
  assert.equal(cache.has('b'), false);
  assert.equal(cache.size, 2);
  now = 6000;
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.size, 0);
});

test('formatDate usa timeZone explícita y cae a America/Bogota ante una zona inválida', () => {
  const value = '2026-12-01T12:00:00.000Z';
  const utc = formatDate(value, { timeZone: 'UTC' });
  const bogota = formatDate(value, { timeZone: 'America/Bogota' });
  const invalid = formatDate(value, { timeZone: 'Invalid/Timezone' });
  assert.notEqual(utc, bogota);
  assert.equal(invalid, bogota);
  assert.equal(resolveTimeZone('Invalid/Timezone'), 'America/Bogota');
  assert.equal(resolveTimeZone('UTC'), 'UTC');
});

test('startBlobDownload hace click antes de programar la revocación', t => {
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  const previousDoc = globalThis.document;
  const previousWindow = globalThis.window;
  const events = [];
  const timers = [];
  URL.createObjectURL = () => 'blob:test-download';
  URL.revokeObjectURL = url => events.push(`revoke:${url}`);
  const anchor = {
    href: '', download: '', hidden: false,
    click() { events.push('click'); },
    remove() { events.push('remove'); }
  };
  globalThis.document = { body: { append: () => events.push('append') }, createElement: () => anchor };
  globalThis.window = { setTimeout: (callback, delay) => { timers.push({ callback, delay }); return 1; } };
  t.after(() => {
    URL.createObjectURL = previousCreate;
    URL.revokeObjectURL = previousRevoke;
    if (previousDoc === undefined) delete globalThis.document; else globalThis.document = previousDoc;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  });
  const result = startBlobDownload(new Blob(['hello'], { type: 'text/plain' }), 'hello.txt');
  assert.equal(result.status, 'started');
  assert.deepEqual(events, ['append', 'click', 'remove']);
  assert.equal(timers[0].delay, 15_000);
  timers[0].callback();
  assert.deepEqual(events, ['append', 'click', 'remove', 'revoke:blob:test-download']);
});


test('startBlobDownload conserva el contexto del timer y revoca el URL si append falla', t => {
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  const previousDoc = globalThis.document;
  const events = [];
  URL.createObjectURL = () => 'blob:test-failure';
  URL.revokeObjectURL = url => events.push(`revoke:${url}`);
  globalThis.document = {
    createElement: () => ({ href: '', download: '', remove() { events.push('remove'); }, click() {} }),
    body: { append() { throw new Error('append failed'); } }
  };
  t.after(() => {
    URL.createObjectURL = previousCreate;
    URL.revokeObjectURL = previousRevoke;
    if (previousDoc === undefined) delete globalThis.document; else globalThis.document = previousDoc;
  });
  assert.throws(() => startBlobDownload(new Blob(['x']), 'x.txt'), /append failed/);
  assert.deepEqual(events, ['revoke:blob:test-failure', 'remove']);
});
