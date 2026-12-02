import test from 'node:test';
import assert from 'node:assert/strict';
import { moveDraftsToTrashInBatches } from '../assets/js/services/draft-bulk-actions-service.js';

const ids = count => Array.from({ length: count }, (_, index) => `${String(index + 1).padStart(8, '0')}-1111-4111-8111-111111111111`);

test('el caso de uso de lotes respeta el máximo de 100 y devuelve resultados por ID', async () => {
  const requested = [];
  const progress = [];
  const result = await moveDraftsToTrashInBatches({
    async trashDrafts(batch, options) {
      requested.push({ batch, options });
      return { items: batch.map((letterId, index) => ({ letterId, status: index === 0 ? 'trashed' : 'failed' })) };
    }
  }, ids(101), { onProgress: value => progress.push(value), signal: new AbortController().signal });
  assert.deepEqual(requested.map(item => item.batch.length), [100, 1]);
  assert.equal(requested[0].options.signal instanceof AbortSignal, true);
  assert.equal(result.movedIds.size, 2);
  assert.equal(result.failedIds.size, 99);
  assert.deepEqual(progress.map(item => item.processed), [100, 101]);
});

test('el caso de uso propaga el fallo de sesión y no inicia otro lote', async () => {
  let current = true;
  let calls = 0;
  await assert.rejects(moveDraftsToTrashInBatches({
    async trashDrafts(batch) {
      calls++;
      current = false;
      return { items: batch.map(letterId => ({ letterId, status: 'trashed' })) };
    }
  }, ids(101), { isCurrent: () => current }), error => error.code === 'SESSION_CONTEXT_CHANGED');
  assert.equal(calls, 1);
});

test('el fallo HTTP de un lote marca ese lote y los siguientes como fallidos sin repetir escrituras', async () => {
  let calls = 0;
  const result = await moveDraftsToTrashInBatches({
    async trashDrafts() { calls++; throw Object.assign(new Error('rate limit'), { code: 'RATE_LIMITED' }); }
  }, ids(201));
  assert.equal(calls, 1);
  assert.equal(result.movedIds.size, 0);
  assert.equal(result.failedIds.size, 201);
});

test('un recurso cancelado antes de comenzar no llama al repositorio', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(moveDraftsToTrashInBatches({ trashDrafts: async () => { calls++; } }, ids(1), { signal: controller.signal }), error => error.code === 'REQUEST_ABORTED');
  assert.equal(calls, 0);
});
