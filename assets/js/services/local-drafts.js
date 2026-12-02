const DB_NAME = 'nuestro-rincon-local';
const STORE = 'drafts';
const pendingWritesByUser = new Map();
const blockedDraftUsers = new Set();

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('LOCAL_DRAFT_STORAGE_UNAVAILABLE'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('LOCAL_DRAFT_DATABASE_OPEN_FAILED'));
    request.onblocked = () => reject(new Error('LOCAL_DRAFT_DATABASE_BLOCKED'));
  });
}

function trackWrite(key, operation) {
  const userId = typeof key === 'string' ? key.split(':', 1)[0] : '';
  if (!userId) return operation();
  if (blockedDraftUsers.has(userId)) {
    return Promise.reject(Object.assign(new Error('La cuenta está cerrando sus datos locales; no se aceptan nuevas escrituras de borradores.'), { code: 'LOCAL_DRAFT_WRITES_BLOCKED' }));
  }
  let writes = pendingWritesByUser.get(userId);
  if (!writes) pendingWritesByUser.set(userId, writes = new Set());
  const promise = Promise.resolve().then(operation);
  writes.add(promise);
  promise.finally(() => {
    writes.delete(promise);
    if (!writes.size && pendingWritesByUser.get(userId) === writes) pendingWritesByUser.delete(userId);
  }).catch(() => {});
  return promise;
}

/** Espera todas las transacciones IndexedDB ya iniciadas por una cuenta. */
export async function waitForLocalDraftWrites(userId) {
  const owner = String(userId || '');
  if (!owner) throw new Error('LOCAL_DRAFT_OWNER_REQUIRED');
  while (true) {
    const writes = pendingWritesByUser.get(owner);
    if (!writes?.size) return;
    const settled = await Promise.allSettled([...writes]);
    const rejected = settled.find(result => result.status === 'rejected');
    if (rejected) {
      const error = new Error('No se pudieron completar todas las escrituras locales pendientes. No se iniciará una limpieza masiva.');
      error.code = 'LOCAL_DRAFT_PENDING_WRITE_FAILED';
      error.cause = rejected.reason;
      throw error;
    }
  }
}

/** @returns {Promise<void>} Confirma la transacción completa antes de resolver. */
export async function putLocalDraft(draft) {
  if (!draft || typeof draft.key !== 'string' || !draft.key) throw new TypeError('LOCAL_DRAFT_KEY_REQUIRED');
  return trackWrite(draft.key, async () => {
    const db = await openDatabase();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ ...draft, savedAt: draft.savedAt || new Date().toISOString() });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Falló la transacción del borrador.'));
        tx.onabort = () => reject(tx.error || new Error('Se canceló la transacción del borrador.'));
      });
    } finally {
      db.close();
    }
  });
}

/** Lectura estricta: distingue ausencia de datos de un fallo de IndexedDB. */
export async function getLocalDraftStrict(key) {
  if (!key) return null;
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('LOCAL_DRAFT_READ_FAILED'));
      tx.onabort = () => reject(tx.error || new Error('LOCAL_DRAFT_READ_ABORTED'));
    });
  } finally {
    db.close();
  }
}

export async function deleteLocalDraftStrict(key) {
  if (!key) return { status: 'skipped', deleted: 0 };
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('No se pudo eliminar la copia local del borrador.'));
      tx.onabort = () => reject(tx.error || new Error('Se canceló la eliminación de la copia local.'));
    });
    return { status: 'deleted', deleted: 1 };
  } finally {
    db.close();
  }
}

export async function deleteLocalDraftsStrict(keys = []) {
  const uniqueKeys = [...new Set((Array.isArray(keys) ? keys : []).filter(key => typeof key === 'string' && key))];
  if (!uniqueKeys.length) return { status: 'empty', deleted: 0 };
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const key of uniqueKeys) store.delete(key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('No se pudieron eliminar las copias locales de los borradores.'));
      tx.onabort = () => reject(tx.error || new Error('Se canceló la eliminación de las copias locales.'));
    });
    return { status: 'deleted', deleted: uniqueKeys.length };
  } finally {
    db.close();
  }
}

export async function getLocalDraft(key) {
  try { return await getLocalDraftStrict(key); }
  catch (error) {
    // Solo la ausencia esperable devuelve null. Un fallo de almacenamiento se
    // propaga para que la interfaz no lo presente como «borrador inexistente».
    if (error?.name === 'NotFoundError') return null;
    throw error;
  }
}

export async function deleteLocalDraft(key) {
  try { return await deleteLocalDraftStrict(key); }
  catch (error) {
    // Compatibilidad para limpiezas accesorias no críticas. Los flujos de
    // privacidad/borrrado deben llamar siempre a la variante Strict.
    return { status: 'failed', deleted: 0, error };
  }
}

export async function getLocalDraftsForUserStrict(userId) {
  if (!userId) return [];
  const db = await openDatabase();
  try {
    const values = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('No se pudieron leer los borradores locales.'));
      tx.onabort = () => reject(tx.error || new Error('Se canceló la lectura de los borradores locales.'));
    });
    const prefix = `${userId}:`;
    return values.filter(item => typeof item?.key === 'string' && item.key.startsWith(prefix))
      .sort((a, b) => new Date(a.savedAt || 0).getTime() - new Date(b.savedAt || 0).getTime());
  } finally {
    db.close();
  }
}

export async function getLocalDraftsForUser(userId) {
  try { return await getLocalDraftsForUserStrict(userId); }
  catch { return []; }
}

/**
 * Ruta estricta para privacidad. Bloquea nuevas escrituras de esta identidad,
 * espera las transacciones ya aceptadas y solo resuelve tras confirmar lectura
 * y borrado. Una escritura tardía no puede volver a crear los registros.
 * @param {string} userId Identidad propietaria de las claves locales.
 * @returns {Promise<{status:string,deleted:number}>}
 * @throws {Error} Si el almacenamiento falla o ya existe una limpieza activa.
 */
export async function deleteLocalDraftsForUserStrict(userId) {
  const owner = String(userId || '');
  if (!owner) throw new Error('LOCAL_DRAFT_OWNER_REQUIRED');
  if (blockedDraftUsers.has(owner)) throw new Error('LOCAL_DRAFT_CLEANUP_ALREADY_RUNNING');
  blockedDraftUsers.add(owner);
  try {
    await waitForLocalDraftWrites(owner);
    const drafts = await getLocalDraftsForUserStrict(owner);
    return await deleteLocalDraftsStrict(drafts.map(item => item.key));
  } finally {
    blockedDraftUsers.delete(owner);
  }
}

/** Compatibilidad legacy: el estado de limpieza queda disponible al llamador. */
export async function deleteLocalDraftsForUser(userId) {
  try { return await deleteLocalDraftsForUserStrict(userId); }
  catch (error) { return { status: 'failed', deleted: 0, error }; }
}
