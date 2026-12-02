import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionService } from '../assets/js/services/session-service.js';
import { ApiClient } from '../assets/js/services/api-client.js';
import { APP_CONFIG } from '../assets/js/config/app-config.js';

function createStorage() {
  const values = new Map();
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
}

test('las renovaciones simultáneas comparten una sola rotación del refresh token', async t => {
  const previousStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = createStorage();
  t.after(() => { globalThis.sessionStorage = previousStorage; });

  let refreshCalls = 0;
  let releaseRefresh;
  const api = {
    auth: async (action, payload) => {
      assert.equal(action, 'refresh');
      assert.equal(payload.refreshToken, 'refresh-old');
      refreshCalls++;
      await new Promise(resolve => { releaseRefresh = resolve; });
      return {
        accessToken: 'access-new', refreshToken: 'refresh-new', sessionId: 'session-1',
        user: { id: 'user-1', username: 'persona', displayName: 'Persona' }
      };
    }
  };
  const session = new SessionService(api);
  session.refreshToken = 'refresh-old';

  const first = session.refreshSession();
  const concurrent = Array.from({ length: 7 }, () => session.refreshSession());
  assert.equal(refreshCalls, 1);
  releaseRefresh();
  await Promise.all([first, ...concurrent]);

  assert.equal(refreshCalls, 1);
  assert.equal(session.accessToken, 'access-new');
  assert.equal(session.refreshToken, 'refresh-new');
  assert.equal(session.sessionId, 'session-1');
});

test('una respuesta 401 de una petición antigua reutiliza el token nuevo sin rotar otra vez', async t => {
  const previousWindow = globalThis.window;
  const previousFetch = globalThis.fetch;
  globalThis.window = { setTimeout, clearTimeout };
  let requests = 0;
  let refreshCalls = 0;
  const session = {
    accessToken: 'access-old',
    refreshToken: 'refresh-current',
    refreshSession: async () => { refreshCalls++; }
  };
  globalThis.fetch = async (_url, options) => {
    requests++;
    if (requests === 1) {
      assert.equal(options.headers.Authorization, 'Bearer access-old');
      session.accessToken = 'access-new';
      return new Response(JSON.stringify({ ok: false, code: 'SESSION_EXPIRED' }), { status: 401 });
    }
    assert.equal(options.headers.Authorization, 'Bearer access-new');
    return new Response(JSON.stringify({ ok: true, result: 'ok' }), { status: 200 });
  };
  t.after(() => {
    globalThis.window = previousWindow;
    globalThis.fetch = previousFetch;
  });

  const client = new ApiClient(session);
  const result = await client.call(APP_CONFIG.lettersFunction, { action: 'list' });
  assert.equal(result.result, 'ok');
  assert.equal(requests, 2);
  assert.equal(refreshCalls, 0);
});

test('una renovación pendiente no puede resucitar una sesión cerrada', async t => {
  const previousStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = createStorage();
  t.after(() => { globalThis.sessionStorage = previousStorage; });

  let releaseRefresh;
  const session = new SessionService({
    auth: async () => new Promise(resolve => {
      releaseRefresh = () => resolve({
        accessToken: 'late-access', refreshToken: 'late-refresh', sessionId: 'late-session',
        user: { id: 'user-1', username: 'persona', displayName: 'Persona' }
      });
    })
  });
  session.refreshToken = 'refresh-old';
  const refreshing = session.refreshSession();
  session.clearSession();
  releaseRefresh();
  await refreshing;

  assert.equal(session.accessToken, null);
  assert.equal(session.refreshToken, null);
  assert.equal(session.user, null);
});


test('ApiClient conserva el tiempo de espera Retry-After al informar límites de escritura', async t => {
  const previousWindow = globalThis.window;
  const previousFetch = globalThis.fetch;
  globalThis.window = { setTimeout, clearTimeout };
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: false, code: 'RATE_LIMITED', retryAfterSeconds: 9,
    message: 'Demasiadas solicitudes.'
  }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '14' } });
  t.after(() => {
    globalThis.window = previousWindow;
    globalThis.fetch = previousFetch;
  });

  const client = new ApiClient({ accessToken: 'opaque-session-token' });
  await assert.rejects(client.call(APP_CONFIG.lettersFunction, { action: 'draft:save' }), error => {
    assert.equal(error.status, 429);
    assert.equal(error.code, 'RATE_LIMITED');
    assert.equal(error.retryAfterSeconds, 14);
    return true;
  });
});

test('una renovación normal mantiene el sessionEpoch de la misma identidad', t => {
  const previousStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = createStorage();
  t.after(() => { globalThis.sessionStorage = previousStorage; });
  const session = new SessionService({ auth: async () => ({
    accessToken: 'access-new', refreshToken: 'refresh-new', sessionId: 'session-a',
    user: { id: 'user-a', username: 'persona', displayName: 'Persona' }
  }) });
  session.setSession({
    accessToken: 'access-old', refreshToken: 'refresh-old', sessionId: 'session-a',
    user: { id: 'user-a', username: 'persona', displayName: 'Persona' }
  });
  const epoch = session.sessionEpoch;
  return session.refreshSession().then(() => assert.equal(session.sessionEpoch, epoch));
});

test('un login tardío de otra solicitud no puede sobrescribir el login más reciente', async () => {
  let resolveFirst;
  let resolveSecond;
  let calls = 0;
  const session = new SessionService({ auth: async () => {
    calls++;
    return new Promise(resolve => {
      if (calls === 1) resolveFirst = resolve;
      else resolveSecond = resolve;
    });
  } });
  const first = session.login('user-a', 'pass-a');
  const second = session.login('user-b', 'pass-b');
  resolveSecond({ accessToken: 'token-b', refreshToken: 'refresh-b', sessionId: 'session-b', user: { id: 'user-b' } });
  await second;
  resolveFirst({ accessToken: 'token-a', refreshToken: 'refresh-a', sessionId: 'session-a', user: { id: 'user-a' } });
  await assert.rejects(first, error => error.message === 'SESSION_CONTEXT_CHANGED');
  assert.equal(session.user.id, 'user-b');
  assert.equal(session.sessionId, 'session-b');
});

test('ApiClient no reintenta un 401 con la identidad de otra cuenta', async t => {
  const previousFetch = globalThis.fetch;
  let requests = 0;
  const session = {
    accessToken: 'token-a', refreshToken: 'refresh-a', sessionId: 'session-a', sessionEpoch: 1,
    user: { id: 'user-a' }, refreshSession: async () => { throw new Error('No debe renovar la cuenta B'); }
  };
  globalThis.fetch = async () => {
    requests++;
    session.accessToken = 'token-b';
    session.refreshToken = 'refresh-b';
    session.sessionId = 'session-b';
    session.user = { id: 'user-b' };
    session.sessionEpoch++;
    return new Response(JSON.stringify({ ok: false, code: 'SESSION_EXPIRED' }), { status: 401 });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
  });
  const client = new ApiClient(session);
  await assert.rejects(client.call(APP_CONFIG.lettersFunction, { action: 'list' }), error => error.code === 'SESSION_CONTEXT_CHANGED');
  assert.equal(requests, 1);
});

test('el timeout incluye la lectura completa del body, no solo las cabeceras', async t => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    headers: { get: () => null },
    text: () => new Promise(() => {})
  });
  t.after(() => { globalThis.fetch = previousFetch; });
  const client = new ApiClient(null);
  await assert.rejects(client.call(APP_CONFIG.lettersFunction, { action: 'dashboard' }, { public: true, timeoutMs: 35 }), error => error.code === 'REQUEST_TIMEOUT');
});

test('Retry-After se respeta y no se repite antes del plazo indicado', async t => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ ok: false, code: 'RATE_LIMITED', retryAfterSeconds: 30 }), {
      status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }
    });
  };
  t.after(() => { globalThis.fetch = previousFetch; });
  const client = new ApiClient(null);
  await assert.rejects(client.call(APP_CONFIG.lettersFunction, { action: 'list' }, { public: true, safeToRetry: true }), error => {
    assert.equal(error.code, 'RATE_LIMITED');
    assert.equal(error.retryAfterSeconds, 30);
    return true;
  });
  assert.equal(calls, 1);
});

test('SessionService sigue funcionando cuando sessionStorage está bloqueado', t => {
  const previousStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = {
    getItem() { throw new DOMException('blocked', 'SecurityError'); },
    setItem() { throw new DOMException('blocked', 'SecurityError'); },
    removeItem() { throw new DOMException('blocked', 'SecurityError'); }
  };
  t.after(() => { globalThis.sessionStorage = previousStorage; });
  const session = new SessionService({});
  assert.doesNotThrow(() => session.setSession({ accessToken: 'token', refreshToken: 'refresh', sessionId: 'session', user: { id: 'user' } }));
  assert.equal(session.user.id, 'user');
  assert.doesNotThrow(() => session.clearSession());
  assert.equal(session.user, null);
});

test('un 401 con token rotado conserva el snapshot original al repetir dentro de la misma sesión', async t => {
  const previousFetch = globalThis.fetch;
  let requests = 0;
  const session = {
    accessToken: 'token-old', refreshToken: 'refresh', sessionId: 'session-same', sessionEpoch: 3,
    user: { id: 'user-same' },
    refreshSession: async () => { session.accessToken = 'token-new'; }
  };
  globalThis.fetch = async (_url, options) => {
    requests++;
    if (requests === 1) return new Response(JSON.stringify({ ok: false, code: 'SESSION_EXPIRED' }), { status: 401 });
    assert.equal(options.headers.Authorization, 'Bearer token-new');
    return new Response(JSON.stringify({ ok: true, result: 'refreshed' }), { status: 200 });
  };
  t.after(() => { globalThis.fetch = previousFetch; });
  const result = await new ApiClient(session).call(APP_CONFIG.lettersFunction, { action: 'list' });
  assert.equal(result.result, 'refreshed');
  assert.equal(requests, 2);
});
