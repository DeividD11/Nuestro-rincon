function throwIfAborted(signal) {
  if (signal?.aborted) {
    const error = new Error('La operación fue cancelada.');
    error.name = 'AbortError';
    error.code = 'REQUEST_ABORTED';
    throw error;
  }
}

function isPushSupported() {
  return Boolean(globalThis.isSecureContext && 'serviceWorker' in navigator
    && 'PushManager' in globalThis && 'Notification' in globalThis);
}

function publicKeyToBytes(publicKey) {
  const padding = '='.repeat((4 - publicKey.length % 4) % 4);
  const binary = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + padding);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export async function readPushSubscriptionState(repository, { signal } = {}) {
  const supported = isPushSupported();
  const state = {
    supported,
    configured: false,
    subscribed: false,
    permission: supported ? Notification.permission : 'unsupported',
    busy: false
  };
  if (!supported) return state;
  const backend = await repository.pushConfig({ signal });
  throwIfAborted(signal);
  state.configured = backend.enabled === true && typeof backend.publicKey === 'string';
  const scope = new URL('./', document.baseURI).pathname;
  const registration = await navigator.serviceWorker.getRegistration(scope);
  throwIfAborted(signal);
  const subscription = await registration?.pushManager.getSubscription();
  throwIfAborted(signal);
  state.subscribed = Boolean(subscription && backend.subscribed === true);
  state.browserSubscription = Boolean(subscription);
  return state;
}

/** Registra suscripción Push en navegador y backend, sin mutar UI del controlador. */
export async function enablePushSubscription(repository, { signal } = {}) {
  if (!isPushSupported()) throw new Error('Este navegador o dispositivo no admite notificaciones push en esta instalación.');
  const backend = await repository.pushConfig({ signal });
  if (backend.enabled !== true || !backend.publicKey) throw new Error('Las notificaciones externas todavía no están configuradas en el servidor.');
  throwIfAborted(signal);
  let permission = Notification.permission;
  if (permission === 'default') permission = await Notification.requestPermission();
  throwIfAborted(signal);
  if (permission !== 'granted') throw new Error('No se concedió permiso para mostrar notificaciones. Puedes activarlo en los ajustes del navegador.');

  const scopeUrl = new URL('./', document.baseURI);
  const workerUrl = new URL('./service-worker.js', document.baseURI);
  const registration = await navigator.serviceWorker.register(workerUrl.href, { scope: scopeUrl.pathname, updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  throwIfAborted(signal);
  let subscription = await registration.pushManager.getSubscription();
  let createdLocally = false;
  try {
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKeyToBytes(backend.publicKey) });
      createdLocally = true;
    }
    throwIfAborted(signal);
    await repository.subscribePush(subscription.toJSON(), { signal });
    throwIfAborted(signal);
  } catch (error) {
    // Si se canceló antes de registrar el endpoint en servidor, no dejar una
    // suscripción local huérfana creada por esta operación.
    if (createdLocally && subscription) await subscription.unsubscribe().catch(() => false);
    throw error;
  }
  return {
    supported: true, configured: true, subscribed: true, browserSubscription: true,
    permission: Notification.permission, busy: false
  };
}

/** Retira primero la suscripción del backend; si falla, conserva la del navegador. */
export async function disablePushSubscription(repository, { signal } = {}) {
  const scope = new URL('./', document.baseURI).pathname;
  const registration = await navigator.serviceWorker.getRegistration(scope);
  const subscription = await registration?.pushManager.getSubscription();
  throwIfAborted(signal);
  if (subscription) {
    await repository.unsubscribePush(subscription.endpoint, { signal });
    throwIfAborted(signal);
    const removed = await subscription.unsubscribe();
    if (removed === false) throw new Error('El navegador no pudo retirar la suscripción Push local.');
  }
  return {
    subscribed: false,
    browserSubscription: false,
    permission: typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  };
}
