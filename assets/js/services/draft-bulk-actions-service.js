const UUID_PATTERN = /^[0-9a-f-]{36}$/i;

function operationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * Mueve borradores propios en lotes, sin modificar AppState ni el DOM.
 * La validación de propiedad final permanece en letters-api.
 * @param {{trashDrafts:(ids:string[], options?:{signal?:AbortSignal})=>Promise<object>}} repository
 * @param {string[]} rawIds Identificadores UUID de borradores ya verificados por el controlador.
 * @param {{signal?:AbortSignal,isCurrent?:()=>boolean,onProgress?:(value:{processed:number,total:number,batch:number})=>void,batchSize?:number}} options
 * @returns {Promise<{movedIds:Set<string>,failedIds:Set<string>}>}
 * @throws {Error} Si la operación fue cancelada o cambió la sesión propietaria.
 */
export async function moveDraftsToTrashInBatches(repository, rawIds, options = {}) {
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).map(value => String(value || '')))];
  if (ids.some(id => !UUID_PATTERN.test(id))) throw operationError('DRAFT_BULK_IDS_INVALID', 'La lista contiene identificadores de borrador no válidos.');
  const batchSize = Math.min(100, Math.max(1, Math.floor(Number(options.batchSize) || 100)));
  const movedIds = new Set();
  const failedIds = new Set();
  const isCurrent = () => !options.signal?.aborted && (typeof options.isCurrent !== 'function' || options.isCurrent());
  const assertCurrent = () => {
    if (options.signal?.aborted) throw operationError('REQUEST_ABORTED', 'La operación masiva fue cancelada.');
    if (typeof options.isCurrent === 'function' && !options.isCurrent()) {
      throw operationError('SESSION_CONTEXT_CHANGED', 'La sesión cambió durante el descarte de borradores.');
    }
  };

  const batches = [];
  for (let index = 0; index < ids.length; index += batchSize) batches.push(ids.slice(index, index + batchSize));
  for (let index = 0; index < batches.length; index++) {
    assertCurrent();
    const batch = batches[index];
    options.onProgress?.({ processed: Math.min(index * batchSize + batch.length, ids.length), total: ids.length, batch: index + 1 });
    try {
      const response = await repository.trashDrafts(batch, { signal: options.signal });
      assertCurrent();
      const outcomes = Array.isArray(response?.items) ? response.items : [];
      const outcomeById = new Map(outcomes.map(item => [String(item?.letterId || ''), item]));
      for (const id of batch) {
        const status = String(outcomeById.get(id)?.status || '');
        if (['trashed', 'already_trashed'].includes(status)) movedIds.add(id);
        else failedIds.add(id);
      }
    } catch (error) {
      if (!isCurrent() || ['SESSION_CONTEXT_CHANGED', 'REQUEST_ABORTED', 'OPERATION_SUPERSEDED'].includes(error?.code)) throw error;
      for (const id of batch) failedIds.add(id);
      for (let rest = index + 1; rest < batches.length; rest++) {
        for (const id of batches[rest]) failedIds.add(id);
      }
      break;
    }
  }
  assertCurrent();
  return { movedIds, failedIds };
}
