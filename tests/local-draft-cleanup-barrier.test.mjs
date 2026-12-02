import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteLocalDraftsForUserStrict, putLocalDraft } from '../assets/js/services/local-drafts.js';

function createIndexedDB(records) {
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    close() {},
    transaction(_storeName, mode) {
      const deletes = [];
      const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
      const store = {
        getAll() {
          const request = { result: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            request.result = [...records.values()];
            request.onsuccess?.();
            tx.oncomplete?.();
          }, 0);
          return request;
        },
        put(record) {
          setTimeout(() => {
            records.set(record.key, record);
            tx.oncomplete?.();
          }, 0);
        },
        delete(key) { deletes.push(key); }
      };
      if (mode === 'readwrite') {
        setTimeout(() => {
          for (const key of deletes) records.delete(key);
          tx.oncomplete?.();
        }, 0);
      }
      tx.objectStore = () => store;
      return tx;
    }
  };
  return {
    open() {
      const request = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    }
  };
}

test('la limpieza estricta bloquea nuevas escrituras del usuario hasta que confirma el borrado', async t => {
  const previous = globalThis.indexedDB;
  const records = new Map([
    ['user-cleanup:letter:one', { key: 'user-cleanup:letter:one', title: 'Borrador' }],
    ['another-user:letter:two', { key: 'another-user:letter:two', title: 'Otro' }]
  ]);
  globalThis.indexedDB = createIndexedDB(records);
  t.after(() => { globalThis.indexedDB = previous; });

  const cleanup = deleteLocalDraftsForUserStrict('user-cleanup');
  await assert.rejects(
    putLocalDraft({ key: 'user-cleanup:late-write', title: 'No debe resucitar' }),
    error => error.code === 'LOCAL_DRAFT_WRITES_BLOCKED'
  );
  const result = await cleanup;
  assert.equal(result.status, 'deleted');
  assert.equal(result.deleted, 1);
  assert.equal(records.has('user-cleanup:letter:one'), false);
  assert.equal(records.has('user-cleanup:late-write'), false);
  assert.equal(records.has('another-user:letter:two'), true);
});
