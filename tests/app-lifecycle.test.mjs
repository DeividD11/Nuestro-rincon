import test from 'node:test';
import assert from 'node:assert/strict';
import { AppInitializationController } from '../assets/js/controllers/app-initialization-controller.js';

test('init es idempotente y comparte la promesa mientras restaura la sesión', async () => {
  let releaseRestore;
  let binds = 0;
  let restores = 0;
  const context = {
    _initialized: false,
    _initializationPromise: null,
    sessionChannel: {},
    applyTheme() {},
    readLastTheme: () => 'system',
    view: { renderBoot() {} },
    bindEvents() { binds++; },
    restoreInitialSession() {
      restores++;
      return new Promise(resolve => { releaseRestore = resolve; });
    },
    unbindEvents() {},
    stopNotificationPolling() {},
    stopSessionRefreshPolling() {},
    closeSessionLifecycle() {}
  };
  const first = AppInitializationController.prototype.init.call(context);
  const concurrent = AppInitializationController.prototype.init.call(context);
  assert.equal(first, concurrent);
  assert.equal(binds, 1);
  assert.equal(restores, 1);
  releaseRestore();
  assert.equal(await first, true);
  assert.equal(context._initialized, true);
  assert.equal(await AppInitializationController.prototype.init.call(context), false);
  assert.equal(binds, 1);
});

test('destroy desmonta listeners/operaciones y permite un nuevo ciclo de init', () => {
  let unbinds = 0;
  let invalidations = 0;
  let closes = 0;
  const context = {
    _initialized: true,
    _initializationPromise: Promise.resolve(true),
    unbindEvents() { unbinds++; },
    invalidateSessionOperations() { invalidations++; },
    stopNotificationPolling() {},
    stopSessionRefreshPolling() {},
    closeSessionLifecycle() { closes++; },
    autosaveTimer: null,
    localPersistTimer: null,
    draftSyncRetryTimer: null,
    searchTimer: null
  };
  assert.equal(AppInitializationController.prototype.destroy.call(context), true);
  assert.equal(context._initialized, false);
  assert.equal(context._initializationPromise, null);
  assert.equal(unbinds, 1);
  assert.equal(invalidations, 1);
  assert.equal(closes, 1);
});
