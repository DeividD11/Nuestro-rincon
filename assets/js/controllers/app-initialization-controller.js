export class AppInitializationController {
  /** Inicialización idempotente: los llamados concurrentes comparten una promesa. */
  init() {
    if (this._initialized) return Promise.resolve(false);
    if (this._initializationPromise) return this._initializationPromise;

    const request = (async () => {
      if (!this.sessionChannel) this.setupSessionLifecycle?.();
      this.applyTheme(this.readLastTheme() || 'system');
      this.view.renderBoot();
      this.bindEvents();
      await this.restoreInitialSession();
      this._initialized = true;
      return true;
    })();
    this._initializationPromise = request;
    request.catch(() => {
      if (this._initializationPromise === request) this._initializationPromise = null;
      this._initialized = false;
      this.unbindEvents?.();
      this.stopNotificationPolling?.();
      this.stopSessionRefreshPolling?.();
      this.closeSessionLifecycle?.();
    });
    return request;
  }

  /** Cierra listeners, observers, canales y operaciones sin borrar credenciales. */
  destroy() {
    this.unbindEvents?.();
    this.invalidateSessionOperations?.('app-destroyed');
    this.stopNotificationPolling?.();
    this.stopSessionRefreshPolling?.();
    this.closeSessionLifecycle?.();
    this.view?.destroy?.();
    for (const timer of ['autosaveTimer', 'localPersistTimer', 'draftSyncRetryTimer', 'searchTimer']) {
      if (this[timer] != null) globalThis.clearTimeout(this[timer]);
      this[timer] = null;
    }
    this._initializationPromise = null;
    this._initialized = false;
    return true;
  }
}
