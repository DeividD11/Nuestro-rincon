/**
 * Instantánea inmutable que identifica la sesión propietaria de una operación.
 * Captúrala antes del primer await y compruébala antes de cualquier efecto
 * observable (estado, DOM, persistencia o notificación de error).
 * @param {{user?:{id?:string},sessionId?:string,sessionEpoch?:number}|null} session
 * @returns {{userId:string,sessionId:string,sessionEpoch:number}|null}
 */
export function captureSessionSnapshot(session) {
  const userId = String(session?.user?.id || '');
  if (!userId) return null;
  return Object.freeze({
    userId,
    sessionId: String(session?.sessionId || ''),
    sessionEpoch: Number.isSafeInteger(Number(session?.sessionEpoch)) ? Number(session.sessionEpoch) : 0
  });
}

/**
 * Devuelve true solo si la operación sigue perteneciendo a la misma sesión.
 * @param {object|null} session
 * @param {{userId:string,sessionId:string,sessionEpoch:number}|null} snapshot
 */
export function isCurrentSession(session, snapshot) {
  if (!snapshot) return false;
  return String(session?.user?.id || '') === snapshot.userId
    && String(session?.sessionId || '') === snapshot.sessionId
    && (Number.isSafeInteger(Number(session?.sessionEpoch)) ? Number(session.sessionEpoch) : 0) === snapshot.sessionEpoch;
}

/** Igualdad de identidad que ignora solo la rotación del access/refresh token. */
export function hasSameSessionIdentity(session, snapshot) {
  if (!snapshot) return false;
  return String(session?.user?.id || '') === snapshot.userId
    && String(session?.sessionId || '') === snapshot.sessionId;
}
