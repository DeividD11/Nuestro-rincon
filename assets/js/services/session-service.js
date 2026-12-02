import { APP_CONFIG } from '../config/app-config.js';
import { captureSessionSnapshot, isCurrentSession, hasSameSessionIdentity } from '../utils/session-context.js';
import { assertSessionPayload } from '../utils/api-contracts.js';
import { SessionTokenStorage } from './session-token-storage.js';

export class SessionService {
  constructor(api) {
    this.api = api;
    this.accessToken = null;
    this.user = null;
    this.sessionId = null;
    this.tokenStorage = new SessionTokenStorage(APP_CONFIG.refreshStorageKey);
    this._refreshToken = this.tokenStorage.read();
    this.listeners = new Set();
    this.refreshPromise = null;
    this.refreshOperation = null;
    this.sessionEpoch = 0;
    this.authRequestEpoch = 0;
    this.storageAvailable = this.tokenStorage.available;
  }

  get refreshToken() { return this._refreshToken; }
  set refreshToken(value) {
    this._refreshToken = value ? String(value) : null;
    this.storageAvailable = this.tokenStorage.write(this._refreshToken);
  }

  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }

  notify() {
    for (const listener of this.listeners) {
      try { listener(this.user); }
      catch (error) { console.error('No se pudo notificar un cambio de sesión:', error?.name || 'ListenerError'); }
    }
  }

  captureSnapshot() { return captureSessionSnapshot(this); }
  isCurrentSession(snapshot) { return isCurrentSession(this, snapshot); }

  setSession(payload) {
    assertSessionPayload(payload);
    const nextUserId = String(payload?.user?.id || '');
    const nextSessionId = String(payload?.sessionId || '');
    const sameLogicalSession = Boolean(nextUserId && nextSessionId
      && nextUserId === String(this.user?.id || '')
      && nextSessionId === String(this.sessionId || ''));
    if (!sameLogicalSession) this.sessionEpoch++;
    this.authRequestEpoch++;
    // Una promesa perteneciente al contexto anterior nunca debe bloquear un
    // refresh de la cuenta recién autenticada. Su finally solo limpia por ID.
    this.refreshPromise = null;
    this.refreshOperation = null;
    this.accessToken = payload.accessToken;
    this.user = payload.user;
    this.sessionId = String(payload.sessionId);
    // Nunca heredar el refresh token de una cuenta anterior cuando una
    // respuesta válida no incluye token de renovación.
    this.refreshToken = payload.refreshToken;
    this.notify();
  }

  refreshSession() {
    const refreshToken = this.refreshToken;
    if (!refreshToken) return Promise.reject(new Error('SESSION_REFRESH_UNAVAILABLE'));
    const epoch = this.sessionEpoch;
    const owner = this.captureSnapshot();
    const sessionId = String(this.sessionId || '');
    const existing = this.refreshOperation;
    if (existing && existing.epoch === epoch && existing.sessionId === sessionId
      && existing.refreshToken === refreshToken) return existing.promise;

    const operation = { epoch, sessionId, refreshToken, promise: null };
    const request = this.api.auth('refresh', { refreshToken }).then(payload => {
      if (this.sessionEpoch !== epoch || this.refreshToken !== refreshToken
        || (owner && !hasSameSessionIdentity(this, owner))) {
        // La respuesta pertenece a una identidad o ciclo anterior: no puede
        // rehidratar credenciales ni desplazar la sesión actual.
        return null;
      }
      this.setSession(payload);
      return payload;
    }).finally(() => {
      // Una finalización antigua no borra la promesa creada por la identidad nueva.
      if (this.refreshOperation === operation) {
        this.refreshOperation = null;
        this.refreshPromise = null;
      }
    });
    operation.promise = request;
    this.refreshOperation = operation;
    this.refreshPromise = request;
    return request;
  }

  async restore() {
    if (!this.refreshToken) return false;
    const epoch = this.sessionEpoch;
    try {
      await this.refreshSession();
      return Boolean(this.accessToken && this.user);
    } catch {
      // No borrar una sesión nueva porque haya fallado la restauración antigua.
      if (this.sessionEpoch === epoch) this.clearSession();
      return false;
    }
  }

  async login(identifier, password) {
    const requestEpoch = ++this.authRequestEpoch;
    const payload = await this.api.auth('login', { identifier, password });
    if (requestEpoch !== this.authRequestEpoch) throw new Error('SESSION_CONTEXT_CHANGED');
    this.setSession(payload);
    return payload;
  }

  async register(account) {
    const requestEpoch = ++this.authRequestEpoch;
    const payload = await this.api.auth('register', account);
    if (requestEpoch !== this.authRequestEpoch) throw new Error('SESSION_CONTEXT_CHANGED');
    if (payload.authenticated === true && payload.accessToken && payload.refreshToken) this.setSession(payload);
    return payload;
  }

  async logout() {
    const owner = this.captureSnapshot();
    const epoch = this.sessionEpoch;
    const accessToken = this.accessToken;
    try { await this.api.auth('logout'); }
    finally {
      const sameOwner = owner ? hasSameSessionIdentity(this, owner)
        : this.sessionEpoch === epoch && this.accessToken === accessToken;
      if (sameOwner) this.clearSession();
    }
  }

  clearSession() {
    this.sessionEpoch++;
    this.authRequestEpoch++;
    this.refreshPromise = null;
    this.refreshOperation = null;
    this.accessToken = null;
    this.user = null;
    this.sessionId = null;
    this.refreshToken = null;
    this.storageAvailable = this.tokenStorage.clear();
    this.notify();
  }
}
