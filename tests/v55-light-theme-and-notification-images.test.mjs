import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AppView } from '../assets/js/views/app-view.js';

const view = new AppView(null);
const letterId = '11111111-1111-4111-8111-111111111111';
const senderId = '22222222-2222-4222-8222-222222222222';
const notificationId = '33333333-3333-4333-8333-333333333333';
const fileId = '44444444-4444-4444-8444-444444444444';
const imagePath = `letters/${letterId}/${senderId}/${fileId}.webp`;

const readSource = file => readFile(new URL(file, import.meta.url), 'utf8');

test('notification-type-icon usa el ID de carta real y no el ID de la notificación', () => {
  const markup = view.renderNotifications({
    notifications: [{
      id: notificationId,
      letter_id: letterId,
      notification_type: 'letter_received',
      sender_id: senderId,
      reply_to_letter_id: null,
      firstImagePath: imagePath,
      message: 'Te escribió una carta',
      created_at: '2026-11-29T12:00:00.000Z',
      read_at: null
    }],
    notificationPagination: { hasMore: false, loadedCount: 1 }
  });

  assert.match(markup, new RegExp(`data-letter-id="${letterId}"`));
  assert.match(markup, new RegExp(`data-sender-id="${senderId}"`));
  assert.match(markup, new RegExp(`data-image-path="${imagePath.replaceAll('/', '\\/')}"`));
  assert.doesNotMatch(markup, new RegExp(`data-letter-id="${notificationId}"`));
  assert.match(markup, /class="letter-stamp notification-type-icon has-image is-loading is-pending-source"/);
});

test('la miniatura de una notificación con remitente incorrecto no se representa como imagen válida', () => {
  const otherSenderId = '55555555-5555-4555-8555-555555555555';
  const markup = view.renderNotifications({
    notifications: [{
      id: notificationId,
      letter_id: letterId,
      notification_type: 'letter_received',
      sender_id: otherSenderId,
      firstImagePath: imagePath,
      message: 'Te escribió una carta',
      created_at: '2026-11-29T12:00:00.000Z',
      read_at: null
    }],
    notificationPagination: { hasMore: false, loadedCount: 1 }
  });

  assert.match(markup, /class="letter-stamp notification-type-icon" aria-hidden="true">✉<\/span>/);
  assert.doesNotMatch(markup, /data-image-path=/);
});

test('el hidratador valida también el remitente antes de firmar la miniatura privada', async () => {
  const source = await readSource('../assets/js/controllers/app-event-coordinator-controller.js');
  const start = source.indexOf('async hydrateLetterStampPreviews(addedNodes = null)');
  const end = source.indexOf('observeLetterBodyImages()', start);
  const body = source.slice(start, end);
  const batchStart = source.indexOf('async drainLetterStampPreviewQueue()');
  const batchBody = source.slice(batchStart, source.indexOf('observeLetterBodyImages()', batchStart));
  assert.match(batchBody, /const senderId = String\(stamp\.dataset\.senderId \|\| ''\)/);
  assert.match(batchBody, /match\[2\] !== senderId/);
  assert.match(body, /\.letter-stamp\[data-letter-id\]\[data-image-path\]/);
});

test('el tema claro usa superficies cálidas, sin fondos blancos puros, y conserva tokens de estructura comunes', async () => {
  const themeCss = await readSource('../assets/css/theme-light-polish.css');
  const appCss = await readSource('../assets/css/app.css');
  const componentCss = await readSource('../assets/css/app-components.css');
  assert.match(themeCss, /--paper:\s*#e9e0d7/i);
  assert.match(themeCss, /--surface:\s*#f0e7de/i);
  assert.match(themeCss, /--line:\s*#d1c1b5/i);
  assert.match(themeCss, /border:\s*1px solid var\(--line\)/);
  assert.match(themeCss, /border-radius/);
  assert.doesNotMatch(themeCss, /background(?:-color)?\s*:[^;]*(?:#fff(?:fff)?\b|\bwhite\b)/i);
  assert.match(appCss, /--paper:#e9e0d7/);
  assert.match(componentCss, /--surface: #f0e7de/);
});

test('el tema claro mantiene diferenciación tonal sin alterar las dimensiones de las tarjetas y los sellos', async () => {
  const themeCss = await readSource('../assets/css/theme-light-polish.css');
  assert.match(themeCss, /\.notification-item \.notification-type-icon\s*\{[\s\S]*?width:\s*42px/);
  assert.match(themeCss, /\.letter-stamp:not\(\.has-image\)/);
  assert.match(themeCss, /border:\s*1px solid var\(--line\)/);
  assert.match(themeCss, /--shadow-card:/);
  assert.match(themeCss, /--shadow-float:/);
});
