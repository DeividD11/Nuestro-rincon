import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DraftController } from '../assets/js/controllers/draft-controller.js';
import { persistEmergencyDraft, readEmergencyDraft, flushDraftOnExit, persistLocalDraft } from '../assets/js/services/draft-persistence-service.js';
import { syncDraftSnapshot } from '../assets/js/services/draft-sync-service.js';

const SENT_LETTER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function installLocalStorage() {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key)
    }
  });
  return {
    values,
    restore() {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
      else delete globalThis.localStorage;
    }
  };
}

function makeController() {
  return {
    session: { user: { id: 'user-1' } },
    state: { editor: { letterId: SENT_LETTER_ID, editingSent: true, title: 'Edición', body: 'Texto editado' } },
    localDraftKey: `user-1:edit-sent:${SENT_LETTER_ID}`,
    emergencyDraftStorageKey: () => 'nr-emergency:user-1',
    localDraftKeyFor: suffix => `user-1:${suffix}`,
    hasDraftBody: body => Boolean(String(body || '').trim()),
    readEditorFromDom: () => ({ title: 'Edición', body: 'Texto editado' })
  };
}

function installIndexedDB() {
  const records = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const db = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = {
        objectStore: () => ({ put: value => records.set(value.key, structuredClone(value)) }),
        error: null
      };
      Object.defineProperty(tx, 'oncomplete', { set(callback) { queueMicrotask(() => callback?.()); } });
      Object.defineProperty(tx, 'onerror', { set() {} });
      Object.defineProperty(tx, 'onabort', { set() {} });
      return tx;
    },
    close() {}
  };
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open() {
        const request = {};
        queueMicrotask(() => { request.result = db; request.onsuccess?.(); });
        return request;
      }
    }
  });
  return {
    records,
    restore() {
      if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
      else delete globalThis.indexedDB;
    }
  };
}

function installNavigator(onLine = true) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine } });
  return () => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  };
}

function makePersistenceController(editingSent) {
  const controller = makeController();
  controller.state.editor = {
    letterId: SENT_LETTER_ID,
    editingSent,
    title: editingSent ? 'Edición temporal' : 'Borrador normal',
    body: 'Contenido persistido',
    savedAt: new Date().toISOString()
  };
  controller.readEditorFromDom = () => ({ title: controller.state.editor.title, body: controller.state.editor.body });
  controller.hasDraftBody = body => Boolean(String(body || '').trim());
  controller.persistEmergencyDraft = snapshot => persistEmergencyDraft(controller, snapshot);
  controller.enqueueDraftSync = async () => { controller.remoteSyncCount = (controller.remoteSyncCount || 0) + 1; };
  return controller;
}

test('una edición de carta enviada no se escribe como borrador de emergencia', () => {
  const storage = installLocalStorage();
  try {
    const controller = makeController();
    persistEmergencyDraft(controller, controller.state.editor);
    assert.equal(storage.values.has(controller.emergencyDraftStorageKey()), false);
  } finally {
    storage.restore();
  }
});

test('una emergencia antigua de edición enviada se elimina y no se restaura', () => {
  const storage = installLocalStorage();
  try {
    const controller = makeController();
    storage.values.set(controller.emergencyDraftStorageKey(), JSON.stringify({
      userId: 'user-1',
      key: controller.localDraftKey,
      letterId: SENT_LETTER_ID,
      editingSent: true,
      body: 'Texto editado'
    }));
    assert.equal(readEmergencyDraft(controller), null);
    assert.equal(storage.values.has(controller.emergencyDraftStorageKey()), false);
  } finally {
    storage.restore();
  }
});

test('la cola de borradores rechaza buffers de edición de cartas enviadas', async () => {
  const controller = Object.create(DraftController.prototype);
  let enqueued = 0;
  let emergency = 0;
  controller.persistEmergencyDraft = () => { emergency++; };
  controller.enqueueDraftSync = async () => { enqueued++; };
  controller.queueDraftSync({ letterId: SENT_LETTER_ID, editingSent: true, body: 'Texto editado' }, `user-1:edit-sent:${SENT_LETTER_ID}`);
  const result = await DraftController.prototype.enqueueDraftSync.call(controller,
    { letterId: SENT_LETTER_ID, editingSent: true, body: 'Texto editado' },
    `user-1:edit-sent:${SENT_LETTER_ID}`);
  assert.deepEqual(result, { status: 'local', localOnly: true });
  assert.equal(enqueued, 0);
  assert.equal(emergency, 0);
});

test('flush y persistencia local mantienen la edición enviada solo en IndexedDB', async () => {
  const service = await readFile(new URL('../assets/js/services/draft-persistence-service.js', import.meta.url), 'utf8');
  const controller = await readFile(new URL('../assets/js/controllers/draft-controller.js', import.meta.url), 'utf8');
  assert.match(service, /if \(editingSent\) \{[\s\S]*?editingSent: true, pendingSync: false, localOnly: true[\s\S]*?return;/);
  assert.match(service, /if \(editingSent\) \{[\s\S]*?editingSent: true, localOnly: true, pendingSync: false[\s\S]*?return;/);
  assert.match(controller, /if \(snapshot\?\.editingSent === true\) return;/);
});

test('el servicio de sincronización también protege las ediciones de cartas enviadas', async () => {
  const result = await syncDraftSnapshot({}, { letterId: SENT_LETTER_ID, editingSent: true, body: 'Texto editado' }, `user-1:edit-sent:${SENT_LETTER_ID}`);
  assert.deepEqual(result, { status: 'local', localOnly: true });
});

test('los borradores normales siguen pudiendo usar la recuperación de emergencia', () => {
  const storage = installLocalStorage();
  try {
    const controller = makeController();
    const draft = { letterId: SENT_LETTER_ID, editingSent: false, title: 'Borrador normal', body: 'Contenido pendiente' };
    persistEmergencyDraft(controller, draft);
    const stored = JSON.parse(storage.values.get(controller.emergencyDraftStorageKey()));
    assert.equal(stored.body, 'Contenido pendiente');
    assert.equal(stored.editingSent, false);
  } finally {
    storage.restore();
  }
});

test('el servicio mantiene su flujo de espera sin conexión para un borrador normal', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  try {
    const result = await syncDraftSnapshot({}, { letterId: SENT_LETTER_ID, editingSent: false, body: 'Contenido' }, `user-1:letter:${SENT_LETTER_ID}`);
    assert.deepEqual(result, { status: 'local' });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  }
});

test('un borrador normal de emergencia se puede recuperar para la misma clave', () => {
  const storage = installLocalStorage();
  try {
    const controller = makeController();
    const draft = {
      userId: 'user-1', key: 'user-1:letter:normal', letterId: SENT_LETTER_ID,
      editingSent: false, title: 'Borrador recuperable', body: 'Texto conservado'
    };
    storage.values.set(controller.emergencyDraftStorageKey(), JSON.stringify(draft));
    assert.equal(readEmergencyDraft(controller, draft.key).body, 'Texto conservado');
    assert.equal(readEmergencyDraft(controller, 'user-1:letter:otra'), null);
  } finally {
    storage.restore();
  }
});


test('flushDraftOnExit conserva una edición enviada localmente y no la sincroniza', async () => {
  const storage = installLocalStorage();
  const indexed = installIndexedDB();
  const restoreNavigator = installNavigator(true);
  try {
    const controller = makePersistenceController(true);
    flushDraftOnExit(controller);
    await new Promise(resolve => setTimeout(resolve, 0));
    const saved = indexed.records.get(controller.localDraftKey);
    assert.equal(saved.editingSent, true);
    assert.equal(saved.pendingSync, false);
    assert.equal(controller.remoteSyncCount || 0, 0);
    assert.equal(storage.values.has(controller.emergencyDraftStorageKey()), false);
  } finally {
    restoreNavigator();
    indexed.restore();
    storage.restore();
  }
});

test('flushDraftOnExit conserva el flujo de sincronización de un borrador normal', async () => {
  const storage = installLocalStorage();
  const indexed = installIndexedDB();
  const restoreNavigator = installNavigator(true);
  try {
    const controller = makePersistenceController(false);
    flushDraftOnExit(controller);
    await new Promise(resolve => setTimeout(resolve, 0));
    const saved = indexed.records.get(controller.localDraftKey);
    assert.equal(saved.editingSent, false);
    assert.equal(saved.pendingSync, true);
    assert.equal(controller.remoteSyncCount, 1);
    assert.equal(storage.values.has(controller.emergencyDraftStorageKey()), true);
  } finally {
    restoreNavigator();
    indexed.restore();
    storage.restore();
  }
});

test('persistLocalDraft mantiene la edición enviada en IndexedDB sin marca de sincronización', async () => {
  const storage = installLocalStorage();
  const indexed = installIndexedDB();
  try {
    const controller = makePersistenceController(true);
    await persistLocalDraft(controller);
    const saved = indexed.records.get(controller.localDraftKey);
    assert.equal(saved.editingSent, true);
    assert.equal(saved.pendingSync, false);
    assert.equal(saved.localOnly, true);
    assert.equal(storage.values.has(controller.emergencyDraftStorageKey()), false);
  } finally {
    indexed.restore();
    storage.restore();
  }
});

test('persistLocalDraft conserva la ruta de emergencia para un borrador normal', async () => {
  const storage = installLocalStorage();
  const indexed = installIndexedDB();
  try {
    const controller = makePersistenceController(false);
    await persistLocalDraft(controller);
    const saved = indexed.records.get(controller.localDraftKey);
    assert.equal(saved.editingSent, false);
    assert.equal(saved.pendingSync, true);
    assert.equal(storage.values.has(controller.emergencyDraftStorageKey()), true);
  } finally {
    indexed.restore();
    storage.restore();
  }
});

test('la recuperación de emergencia devuelve null cuando no hay usuario o no existe el registro', () => {
  const storage = installLocalStorage();
  try {
    assert.equal(readEmergencyDraft({ session: null, emergencyDraftStorageKey: () => 'missing' }), null);
    assert.equal(readEmergencyDraft(makeController()), null);
  } finally {
    storage.restore();
  }
});
