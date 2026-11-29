import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LetterController } from '../assets/js/controllers/letter-controller.js';
import { formatDate } from '../assets/js/utils/format.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('marcar una carta como leída actualiza solo el estado de entrega y no reconstruye el papel', async () => {
  const readStatus = { textContent: 'Recibida · pendiente de lectura' };
  const letter = {
    id: 'letter-1', thread_id: 'thread-1', status: 'sent',
    recipient_id: 'recipient-1', read_at: null
  };
  const threadReply = {
    id: 'letter-1', recipient_id: 'recipient-1', read_at: null
  };
  const bundle = { letter, thread: [threadReply] };
  const calls = [];
  const controller = Object.create(LetterController.prototype);
  controller.session = { user: { id: 'recipient-1' } };
  controller.state = { route: 'letter', selectedLetter: bundle };
  controller.root = {
    querySelector(selector) {
      calls.push(['querySelector', selector]);
      return selector === '.letter-paper .delivery-status' ? readStatus : null;
    }
  };
  controller.repository = {
    markRead: async threadId => calls.push(['markRead', threadId]),
    dashboard: async () => ({ unread: 0 })
  };
  controller.invalidateRouteCache = () => calls.push(['invalidateRouteCache']);
  controller.renderCurrentRoute = () => { throw new Error('No se debe reconstruir el papel durante la lectura.'); };
  controller.render = () => { throw new Error('No se debe reconstruir la aplicación durante la lectura.'); };

  controller.markThreadReadInBackground(bundle);
  assert.ok(letter.read_at, 'actualiza el recibo de lectura en memoria');
  assert.ok(threadReply.read_at, 'actualiza también el estado del hilo en memoria');
  assert.match(readStatus.textContent, /^Leída el /);
  assert.equal(readStatus.textContent, `Leída el ${formatDate(letter.read_at)}`);
  assert.ok(calls.some(([name, value]) => name === 'markRead' && value === 'thread-1'));
  await new Promise(resolve => setImmediate(resolve));
});

test('las imágenes del papel no se descargan ni cambian de marco al salir del viewport', async () => {
  const source = await read('../assets/js/controllers/app-event-coordinator-controller.js');
  const start = source.indexOf('  observeLetterBodyImages() {');
  const end = source.indexOf('\n  async drainLetterStampPreviewQueue()', start);
  assert.ok(start >= 0 && end > start, 'encuentra el observador del cuerpo de carta');
  const observer = source.slice(start, end);

  assert.match(observer, /if \(!entry\.isIntersecting\) continue/);
  assert.match(observer, /if \(!image\.complete && image\.loading === 'lazy'\) image\.loading = 'eager'/);
  assert.match(observer, /this\.letterBodyImageObserver\.unobserve\(image\)/);
  assert.doesNotMatch(observer, /removeAttribute\(['"]src['"]\)/);
  assert.doesNotMatch(observer, /suspendedSrc|classList\.add\(['"]is-loading['"]\)/);
});
