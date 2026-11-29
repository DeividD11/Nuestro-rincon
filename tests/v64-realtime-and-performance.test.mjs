import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  NotificationRealtime,
  createNotificationJoinMessage,
  isNotificationChangedMessage,
  isValidNotificationTopic
} from '../assets/js/services/notification-realtime.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const TOPIC = `nr-notifications-v1-${'a'.repeat(64)}`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class FakeWebSocket {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type, callback) {
    const list = this.listeners.get(type) || [];
    list.push(callback);
    this.listeners.set(type, list);
  }
  emit(type, event = {}) {
    for (const callback of this.listeners.get(type) || []) callback(event);
  }
  send(value) { this.sent.push(JSON.parse(value)); }
  open() { this.readyState = 1; this.emit('open'); }
  message(value) { this.emit('message', { data: JSON.stringify(value) }); }
  close() {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.emit('close');
  }
}

function makeBrowser() {
  const listeners = new Map();
  const documentListeners = new Map();
  return {
    windowRef: {
      addEventListener(type, callback) { listeners.set(type, callback); },
      removeEventListener(type) { listeners.delete(type); },
      fire(type) { listeners.get(type)?.(); }
    },
    documentRef: {
      hidden: false,
      addEventListener(type, callback) { documentListeners.set(type, callback); },
      removeEventListener(type) { documentListeners.delete(type); },
      fire(type) { documentListeners.get(type)?.(); }
    }
  };
}

async function connect(service) {
  await new Promise(resolve => setImmediate(resolve));
  const socket = FakeWebSocket.instances.at(-1);
  assert.ok(socket, 'el cliente debe crear un WebSocket');
  socket.open();
  socket.message({ event: 'phx_reply', payload: { status: 'ok', response: {} } });
  await delay(210);
  return socket;
}

test('el tópico Realtime solo admite capacidades HMAC y crea un join público sin presencia ni postgres_changes', () => {
  assert.equal(isValidNotificationTopic(TOPIC), true);
  assert.equal(isValidNotificationTopic('nr-notifications-v1-short'), false);
  assert.equal(isValidNotificationTopic(`nr-notifications-v1-${'g'.repeat(64)}`), false);
  assert.throws(() => createNotificationJoinMessage('not-a-topic'), TypeError);
  const join = createNotificationJoinMessage(TOPIC);
  assert.equal(join.topic, `realtime:${TOPIC}`);
  assert.equal(join.event, 'phx_join');
  assert.equal(join.payload.config.private, false);
  assert.deepEqual(join.payload.config.broadcast, { ack: false, self: false });
  assert.deepEqual(join.payload.config.presence, { enabled: false });
  assert.deepEqual(join.payload.config.postgres_changes, []);
});

test('solo señales de invalidación versionadas provocan una actualización', () => {
  assert.equal(isNotificationChangedMessage({
    event: 'broadcast', payload: { event: 'notifications_changed', payload: { version: 1 } }
  }), true);
  assert.equal(isNotificationChangedMessage({
    event: 'broadcast', payload: { event: 'notifications_changed', payload: { version: 2 } }
  }), false);
  assert.equal(isNotificationChangedMessage({
    event: 'broadcast', payload: { event: 'private_letter', payload: { version: 1 } }
  }), false);
  assert.equal(isNotificationChangedMessage(null), false);
});

test('Realtime conecta, reconcilia al suscribirse y refresca al recibir un evento sin datos privados', async () => {
  FakeWebSocket.instances = [];
  const browser = makeBrowser();
  let refreshes = 0;
  const service = new NotificationRealtime({
    repository: { notificationRealtime: async () => ({ topic: TOPIC }) },
    onChange: async () => { refreshes++; },
    WebSocketCtor: FakeWebSocket,
    ...browser
  });
  service.start();
  const socket = await connect(service);
  assert.equal(service.isConnected, true);
  const url = new URL(socket.url);
  assert.equal(url.protocol, 'wss:');
  assert.equal(url.pathname, '/realtime/v1/websocket');
  assert.equal(url.searchParams.get('vsn'), '1.0.0');
  assert.ok(url.searchParams.has('apikey'));
  assert.equal(socket.sent[0].event, 'phx_join');
  assert.equal(refreshes, 1, 'al conectar debe reconciliar cualquier evento perdido');
  socket.message({
    event: 'broadcast',
    payload: { event: 'notifications_changed', payload: { version: 1, at: new Date().toISOString() } }
  });
  await delay(1250);
  assert.equal(refreshes, 2, 'una señal debe actualizar la lista sin transportar el contenido');
  service.stop();
  assert.equal(service.running, false);
  assert.equal(service.isConnected, false);
});

test('pausa el socket en segundo plano y lo recupera al volver a la aplicación', async () => {
  FakeWebSocket.instances = [];
  const browser = makeBrowser();
  const service = new NotificationRealtime({
    repository: { notificationRealtime: async () => ({ topic: TOPIC }) },
    onChange: async () => {},
    WebSocketCtor: FakeWebSocket,
    ...browser
  });
  service.start();
  const first = await connect(service);
  browser.documentRef.hidden = true;
  browser.documentRef.fire('visibilitychange');
  assert.equal(first.readyState, 3);
  assert.equal(service.isConnected, false);
  browser.documentRef.hidden = false;
  browser.documentRef.fire('visibilitychange');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(FakeWebSocket.instances.length >= 2, 'debe abrir un socket nuevo al recuperar visibilidad');
  service.stop();
});

test('una sesión vencida al solicitar el tópico notifica el cierre de sesión y no mantiene recursos', async () => {
  const browser = makeBrowser();
  let unauthorized = 0;
  const service = new NotificationRealtime({
    repository: { notificationRealtime: async () => { throw Object.assign(new Error('expired'), { status: 401 }); } },
    onChange: async () => {},
    onUnauthorized: () => { unauthorized++; },
    WebSocketCtor: FakeWebSocket,
    ...browser
  });
  service.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(unauthorized, 1);
  service.stop();
  assert.equal(service.running, false);
});

test('las mutaciones notificables publican un HMAC por participante y solo datos de invalidación', async () => {
  const api = await read('../supabase/functions/letters-api/index.ts');
  const core = await read('../supabase/functions/_shared/core.ts');
  assert.match(api, /case 'notifications:realtime':[\s\S]*hmacSha256Hex\(`nuestro-rincon:notifications:v1:\$\{userId\}:\$\{session\.sessionId\}`\)/);
  assert.match(api, /selectRows<Record<string, unknown>>\('user_sessions',[\s\S]*idle_expires_at: `gt\.\$\{now\}`[\s\S]*absolute_expires_at: `gt\.\$\{now\}`/);
  assert.match(api, /hmacSha256Hex\(`nuestro-rincon:notifications:v1:\$\{userId\}:\$\{sessionId\}`\)/);
  assert.match(api, /broadcastPublicRealtime\(topic, 'notifications_changed', \{ version: 1, at: nowIso\(\) \}\)/);
  assert.match(core, /\/realtime\/v1\/api\/broadcast\/\$\{encodeURIComponent\(topic\)\}\/events\/\$\{encodeURIComponent\(event\)\}/);
  assert.match(api, /addNotificationRefreshTargets\(notificationTargets, userId, letter\.recipient_id\)/);
  assert.match(api, /addNotificationRefreshTargets\(notificationTargets, userId, parent\.sender_id\)/);
  assert.match(api, /addNotificationRefreshTargets\(notificationTargets, otherParticipant\)/);
  assert.match(api, /publishNotificationChanges\(notificationTargets\)/);
  assert.match(api, /edgeRuntime\?\.waitUntil === 'function'\) edgeRuntime\.waitUntil\(task\)/);
  assert.doesNotMatch(api.slice(api.indexOf('async function publishNotificationChanges'), api.indexOf('async function dispatchPushForLetter')), /title:|body:|letterId|recipientName/);
});

test('el polling es solo reconciliación de respaldo y el WebSocket se pausa al ocultar la pestaña', async () => {
  const controller = await read('../assets/js/controllers/notification-controller.js');
  const realtime = await read('../assets/js/services/notification-realtime.js');
  assert.match(controller, /activeIntervalMs:\s*30_000/);
  assert.match(controller, /idleIntervalMs:\s*2\s*\*\s*60_000/);
  assert.match(controller, /if \(!this\.notificationRealtime\?\.isConnected\) await this\.refreshNotifications\(\)/);
  assert.match(realtime, /if \(this\.documentRef\?\.hidden\) this\.closeSocket\(false\)/);
  assert.match(realtime, /HEARTBEAT_MS\s*=\s*20_000/);
  assert.match(realtime, /const minimumGap = 1200/);
});

test('las miniaturas se firman en lotes pequeños y el backend valida sesión, participantes y ruta', async () => {
  const events = await read('../assets/js/controllers/app-event-coordinator-controller.js');
  const repo = await read('../assets/js/repositories/letter-repository.js');
  const apiClient = await read('../assets/js/services/api-client.js');
  const edge = await read('../supabase/functions/letters-api/index.ts');
  const storage = await read('../supabase/functions/_shared/storage.ts');
  assert.match(events, /splice\(0, 12\)/);
  assert.match(events, /repository\.signLetterThumbnails\(requests\.map/);
  assert.match(events, /this\.repository\.signLetterThumbnail\(payload\)/);
  assert.match(repo, /signLetterThumbnails\(items\) \{ return this\.api\.letters\('media:sign-letter-thumbnails', \{ items \}\); \}/);
  assert.match(apiClient, /'media:sign-letter-thumbnails'/);
  assert.match(edge, /case 'media:sign-letter-thumbnails':[\s\S]*rawItems\.length > 16/);
  assert.match(edge, /or:\s*`\(sender_id\.eq\.\$\{userId\},recipient_id\.eq\.\$\{userId\}\)`/);
  assert.match(edge, /createPrivateThumbnailUrl\(item\.path, 86400\)/);
  assert.match(storage, /width: 96, height: 96, resize: 'cover', quality: 72/);
  assert.match(storage, /width: 256, height: 256, resize: 'cover', quality: 78/);
  assert.match(storage, /width: 1200, height: 1200, resize: 'contain', quality: 76/);
});

test('la conexión se prepara antes del primer recurso y CSP permite Realtime seguro', async () => {
  const index = await read('../index.html');
  assert.match(index, /rel="preconnect" href="https:\/\/tiqbmuubpbmxqvtkcdhq\.supabase\.co" crossorigin/);
  assert.match(index, /connect-src[^\"]*wss:\/\/\*\.supabase\.co/);
  assert.match(index, /assets\/css\/ux-performance\.css/);
});

test('los select tienen una flecha propia con espacio real respecto al borde', async () => {
  const css = await read('../assets/css/ux-performance.css');
  assert.match(css, /appearance:\s*none/);
  assert.match(css, /padding-inline-end:\s*50px/);
  assert.match(css, /background-position:\s*right 16px center/);
  assert.match(css, /background-size:\s*14px 14px/);
  assert.match(css, /html\[data-theme="dark"\][\s\S]*background-image:[\s\S]*%23d1c1b5/);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]*padding-inline-end:\s*48px[\s\S]*background-position:\s*right 14px center/);
});

test('las operaciones largas actualizan el texto sin retirar el indicador de carga', async () => {
  const draft = await read('../assets/js/controllers/draft-controller.js');
  const settings = await read('../assets/js/controllers/settings-controller.js');
  const letter = await read('../assets/js/controllers/letter-controller.js');
  const submit = await read('../assets/js/controllers/app-submit-handler.js');
  assert.match(draft, /feedback\.update\('Comprimiendo y optimizando la imagen…'\)/);
  assert.match(draft, /feedback\.update\('Subiendo la imagen a tu espacio privado…'\)/);
  assert.match(draft, /feedback\.update\('Casi listo: cargando y verificando la imagen…'\)/);
  assert.match(settings, /feedback\.update\('Comprimiendo la foto para que cargue más rápido…'\)/);
  assert.match(settings, /feedback\.update\('Guardando tu nueva foto de perfil…'\)/);
  assert.match(letter, /feedback\.update\('Sincronizando el borrador con el servidor…'\)/);
  assert.match(letter, /feedback\.update\('Verificando la versión guardada y entregando tu carta…'\)/);
  assert.match(letter, /feedback\.update\('Enviando los cambios al servidor y comprobando la versión…'\)/);
  assert.match(submit, /actionFeedback\?\.update\('Acceso verificado\. Preparando tu espacio privado…'\)/);
  assert.match(letter, /await this\.openLetter\(editor\.letterId, true, null, \{ skipHistory: true \}\);\s*feedback\.success/);
});
