import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('los servicios locales/push/avatar no escriben directamente AppState', async () => {
  const paths = [
    'assets/js/services/local-drafts.js',
    'assets/js/services/draft-bulk-actions-service.js',
    'assets/js/services/profile-avatar-service.js',
    'assets/js/services/push-subscription-service.js',
  ];
  for (const path of paths) {
    const source = await read(path);
    assert.doesNotMatch(source, /this\.state\s*\.|controller\.state\s*\./, path);
  }
});

test('la composición de controladores sigue manteniendo AppController como fachada', async () => {
  const source = await read('assets/js/controllers/app-controller.js');
  assert.match(source, /export class AppController/);
  assert.match(source, /Object\.getOwnPropertyDescriptors\(modulePrototype\)/);
  assert.match(source, /Object\.defineProperties\(AppController\.prototype, descriptors\)/);
});

test('el ciclo DOM hidrata inicialmente y procesa MutationRecord.addedNodes coalescidos', async () => {
  const source = await read('assets/js/controllers/app-event-coordinator-controller.js');
  assert.match(source, /new MutationObserver\(records\s*=>/);
  assert.match(source, /record\.addedNodes/);
  assert.match(source, /_letterStampAddedNodes\s*\|\|=\s*new Set/);
  assert.match(source, /_letterStampMutationQueued/);
  assert.match(source, /queueMicrotask\(/);
  assert.match(source, /hydrateLetterStampPreviews\(nodes\)/);
  assert.match(source, /hydrateLetterStampPreviews\(\)/);
});

test('listeners se registran con AbortController y el desmontaje invalida observers', async () => {
  const source = await read('assets/js/controllers/app-event-coordinator-controller.js');
  assert.match(source, /this\._eventAbortController = new AbortController\(\)/);
  assert.match(source, /target\.addEventListener\(type, handler, \{ \.\.\.normalized, signal \}\)/);
  assert.match(source, /unbindEvents\(\)/);
  assert.match(source, /this\._eventAbortController\?\.abort\('app-events-unbound'\)/);
  assert.match(source, /disconnect\(\)/);
});

test('la identidad de sesión y el registro de operaciones tienen utilidades comunes', async () => {
  const session = await read('assets/js/utils/session-context.js');
  const registry = await read('assets/js/utils/operation-registry.js');
  const lifecycle = await read('assets/js/controllers/session-lifecycle-controller.js');
  assert.match(session, /captureSessionSnapshot/);
  assert.match(session, /isCurrentSession/);
  assert.match(session, /sessionEpoch/);
  assert.match(registry, /begin\(resource/);
  assert.match(registry, /abortAll\(/);
  assert.match(lifecycle, /invalidateSessionOperations\(/);
});


test('el caso de uso de descarte masivo devuelve resultados y no modifica estado de presentación', async () => {
  const service = await read('assets/js/services/draft-bulk-actions-service.js');
  assert.match(service, /export async function moveDraftsToTrashInBatches/);
  assert.match(service, /return \{ movedIds, failedIds \}/);
  assert.doesNotMatch(service, /\b(?:controller|this)\.state|innerHTML|renderCurrentRoute/);
});
