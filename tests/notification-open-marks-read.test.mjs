import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificationController } from '../assets/js/controllers/notification-controller.js';
import { readFile } from 'node:fs/promises';
import { openNotificationAndMarkRead } from '../assets/js/controllers/notification-actions.js';

const notificationId = '33333333-3333-4333-8333-333333333333';
const letterId = '11111111-1111-4111-8111-111111111111';

function createController({ markNotificationRead = async () => {}, render = () => {}, updateIndicator = () => {} } = {}) {
  const controller = Object.create(NotificationController.prototype);
  controller.session = { user: { id: 'user-1' } };
  controller.state = {
    route: 'notifications',
    notifications: [{ id: notificationId, letter_id: letterId, read_at: null, created_at: '2026-11-29T10:00:00.000Z' }]
  };
  controller.repository = { markNotificationRead };
  controller.renderCurrentRoute = render;
  controller.updateNotificationIndicator = updateIndicator;
  controller.invalidateRouteCache = () => { controller.invalidated = (controller.invalidated || 0) + 1; };
  return controller;
}

test('abrir una notificación marca primero su propio read_at y persiste notification:read', async () => {
  const calls = [];
  let resolveWrite;
  const controller = createController({
    markNotificationRead: id => {
      calls.push(id);
      return new Promise(resolve => { resolveWrite = resolve; });
    }
  });
  let renders = 0;
  controller.renderCurrentRoute = () => { renders += 1; };

  const request = controller.markNotificationRead(notificationId);
  assert.ok(controller.state.notifications[0].read_at, 'la interfaz cambia inmediatamente');
  assert.equal(renders, 1, 'la lista se renderiza sin esperar a la red');
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.equal(calls[0], notificationId);
  resolveWrite({ status: 'read' });
  assert.equal(await request, true);
  assert.equal(controller._pendingNotificationReads.size, 0);
  assert.equal(controller._notificationReadRequests.size, 0);
});

test('las solicitudes repetidas para la misma notificación se agrupan', async () => {
  let resolveWrite;
  let calls = 0;
  const controller = createController({
    markNotificationRead: () => {
      calls += 1;
      return new Promise(resolve => { resolveWrite = resolve; });
    }
  });
  const first = controller.markNotificationRead(notificationId);
  const second = controller.markNotificationRead(notificationId);
  assert.equal(calls, 0, 'la petición se inicia en la microtarea siguiente');
  await Promise.resolve();
  assert.equal(calls, 1);
  resolveWrite({ status: 'read' });
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(calls, 1);
});

test('si el servidor rechaza el recibo, el estado optimista se revierte', async () => {
  const controller = createController({
    markNotificationRead: async () => { throw new Error('No se pudo guardar la lectura.'); }
  });
  controller.state.route = 'home';
  controller.updateNotificationIndicator = () => { controller.indicatorUpdates = (controller.indicatorUpdates || 0) + 1; };
  await assert.rejects(controller.markNotificationRead(notificationId), /No se pudo guardar/);
  assert.equal(controller.state.notifications[0].read_at, null);
  assert.equal(controller._pendingNotificationReads.size, 0);
  assert.equal(controller.indicatorUpdates, 2, 'actualiza el indicador al marcar optimistamente y al revertir el fallo');
});

test('abrir una notificación abre su carta y persiste su lectura en paralelo', async () => {
  const calls = [];
  let resolveRead;
  const controller = {
    markNotificationRead: id => {
      calls.push(['read-start', id]);
      return new Promise(resolve => { resolveRead = () => { calls.push(['read-done', id]); resolve(true); }; });
    },
    openLetter: async id => { calls.push(['open', id]); }
  };

  const operation = openNotificationAndMarkRead(controller, notificationId, letterId);
  await Promise.resolve();
  assert.deepEqual(calls.slice(0, 2), [['read-start', notificationId], ['open', letterId]]);
  resolveRead();
  await operation;
  assert.deepEqual(calls.at(-1), ['read-done', notificationId]);

  const handler = await readFile(new URL('../assets/js/controllers/app-click-handler.js', import.meta.url), 'utf8');
  assert.match(handler, /case 'open-notification':\s*\{[\s\S]*?await openNotificationAndMarkRead\(this, notificationId, letterId\)/);
});

test('una notificación sin carta vinculada también se marca como leída', async () => {
  const calls = [];
  await openNotificationAndMarkRead({
    markNotificationRead: async id => { calls.push(['read', id]); },
    openLetter: async id => { calls.push(['open', id]); }
  }, notificationId, '');
  assert.deepEqual(calls, [['read', notificationId]]);
});

test('si falla la apertura, el flujo sigue observando y esperando el recibo de lectura', async () => {
  const calls = [];
  let resolveRead;
  const controller = {
    markNotificationRead: id => new Promise(resolve => { resolveRead = () => { calls.push(['read', id]); resolve(); }; }),
    openLetter: async () => { throw new Error('No se pudo abrir la carta.'); }
  };
  const operation = openNotificationAndMarkRead(controller, notificationId, letterId);
  await assert.rejects(operation, /No se pudo abrir la carta/);
  resolveRead();
  await Promise.resolve();
  assert.deepEqual(calls, [['read', notificationId]]);
});

test('la tarjeta de notificación tiene un control nativo para abrir y conserva el botón separado de marcar leída', async () => {
  const { AppView } = await import('../assets/js/views/app-view.js');
  const view = new AppView(null);
  const markup = view.renderNotifications({
    notifications: [{
      id: notificationId,
      letter_id: letterId,
      notification_type: 'letter_received',
      message: 'Te escribió una carta',
      created_at: '2026-11-29T12:00:00.000Z',
      read_at: null
    }],
    notificationPagination: { hasMore: false, loadedCount: 1 }
  });

  assert.match(markup, /<li class="notification-item unread"><button class="notification-open" type="button" data-action="open-notification"/);
  assert.match(markup, new RegExp(`data-notification-id="${notificationId}" data-letter-id="${letterId}"`));
  assert.match(markup, /<button class="btn btn-ghost" type="button" data-action="read-notification"/);
  assert.match(markup, /<\/button><button class="btn btn-ghost"/);
  assert.equal((markup.match(/<button\b/g) || []).length, 2, 'el botón de marcar leída es hermano, no hijo del botón de apertura');
});


test('una carga de ruta no restaura una notificación como no leída mientras su UPDATE sigue en vuelo', async () => {
  const controller = createController();
  const readAt = '2026-11-29T12:01:00.000Z';
  controller._pendingNotificationReads = new Map([[notificationId, readAt]]);
  const result = controller.applyPendingNotificationReadStates([{ id: notificationId, read_at: null }]);
  assert.equal(result[0].read_at, readAt);
  assert.notEqual(result[0], controller.state.notifications[0], 'no muta el objeto de respuesta del servidor');
});
