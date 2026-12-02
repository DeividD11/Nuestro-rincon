import { APP_CONFIG } from '../config/app-config.js';
import { captureSessionSnapshot, hasSameSessionIdentity } from '../utils/session-context.js';

export class ApiError extends Error {
  constructor(message, status = 0, code = 'API_ERROR', details = null, retryAfterSeconds = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    const retry = Number(retryAfterSeconds);
    this.retryAfterSeconds = Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : null;
  }
}

const RETRYABLE_READ_ACTIONS = new Set(['dashboard', 'list', 'get', 'notifications', 'settings:get', 'sessions', 'media:sign-letter-thumbnails']);
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const MAX_AUTOMATIC_RETRY_DELAY_MS = 5000;

function abortError() {
  return new ApiError('La operación fue cancelada.', 0, 'REQUEST_ABORTED');
}

function wait(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(done, Math.max(0, ms));
    function cleanup() {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
    function done() { cleanup(); resolve(); }
    function onAbort() { cleanup(); reject(abortError()); }
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function parseRetryAfter(response, data, now = Date.now()) {
  const rawHeader = response?.headers?.get?.('Retry-After');
  let headerSeconds = null;
  if (rawHeader) {
    const numeric = Number(rawHeader);
    if (Number.isFinite(numeric) && numeric >= 0) headerSeconds = numeric;
    else {
      const date = Date.parse(rawHeader);
      if (Number.isFinite(date)) headerSeconds = Math.max(0, (date - now) / 1000);
    }
  }
  const bodySeconds = Number(data?.retryAfterSeconds);
  const validBody = Number.isFinite(bodySeconds) && bodySeconds > 0 ? bodySeconds : null;
  const candidates = [headerSeconds, validBody].filter(value => value !== null);
  return candidates.length ? Math.ceil(Math.max(...candidates)) : null;
}

async function readResponseText(response, signal) {
  if (signal?.aborted) throw abortError();
  let onAbort;
  const abortPromise = new Promise((_, reject) => {
    onAbort = () => reject(abortError());
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([Promise.resolve().then(() => response.text()), abortPromise]);
  } finally {
    signal?.removeEventListener?.('abort', onAbort);
  }
}

function parseResponse(raw) {
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { message: 'Respuesta no válida del servidor.' }; }
}

function retryDelayMs(retryAfterSeconds, attempt) {
  if (retryAfterSeconds !== null) return retryAfterSeconds * 1000;
  // Jitter pequeño evita que varias pestañas reintenten exactamente a la vez.
  const base = 300 * (attempt + 1);
  return Math.round(base + Math.random() * 100);
}

/**
 * Cliente HTTP de las Edge Functions. El timeout cubre fetch + lectura completa
 * del body. `signal` permite cancelar operaciones de dominio sin cambiar sus
 * payloads ni los contratos de retorno.
 */
export class ApiClient {
  constructor(sessionService) {
    this.sessionService = sessionService;
    this.requestTimeoutMs = 12000;
  }

  async call(functionName, payload, options = {}) {
    const sessionOwner = options.sessionOwner || (options.public ? null : captureSessionSnapshot(this.sessionService));
    const assertSessionIdentity = () => {
      if (sessionOwner && !hasSameSessionIdentity(this.sessionService, sessionOwner)) {
        throw new ApiError('La sesión cambió mientras se procesaba la solicitud. Vuelve a intentarlo desde tu cuenta actual.', 0, 'SESSION_CONTEXT_CHANGED');
      }
    };
    assertSessionIdentity();
    const headers = {
      'Content-Type': 'application/json',
      apikey: APP_CONFIG.publishableKey
    };
    const token = options.public ? null : this.sessionService?.accessToken;
    if (token) headers.Authorization = `Bearer ${token}`;
    const maxAttempts = options.safeToRetry ? 2 : 1;
    const timeoutMs = Math.max(1, Number(options.timeoutMs) || this.requestTimeoutMs);
    const retryBudgetMs = Math.max(0, Number(options.retryBudgetMs ?? MAX_AUTOMATIC_RETRY_DELAY_MS));
    let response = null;
    let data = {};
    let lastTransportError = null;
    let lastRetryAfter = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (options.signal?.aborted) throw abortError();
      const controller = new AbortController();
      let timedOut = false;
      let externalAbort = false;
      const forwardAbort = () => {
        externalAbort = true;
        controller.abort(options.signal?.reason);
      };
      options.signal?.addEventListener?.('abort', forwardAbort, { once: true });
      const timeout = globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort('timeout');
      }, timeoutMs);

      try {
        const requestBody = JSON.stringify(payload);
        const keepalive = options.keepalive === true && requestBody.length <= 60000;
        response = await fetch(`${APP_CONFIG.supabaseUrl}/functions/v1/${functionName}`, {
          method: 'POST', headers, body: requestBody, credentials: 'omit',
          cache: 'no-store', signal: controller.signal, keepalive
        });
        // La lectura puede quedarse pendiente aunque fetch ya haya entregado
        // las cabeceras. La misma señal/timeout gobierna el ciclo completo.
        const raw = await readResponseText(response, controller.signal);
        data = parseResponse(raw);
        lastTransportError = null;
      } catch (error) {
        lastTransportError = error;
        if (externalAbort || options.signal?.aborted) throw abortError();
        if (timedOut || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
          if (options.safeToRetry && attempt + 1 < maxAttempts) {
            await wait(Math.min(500, retryBudgetMs), options.signal);
            continue;
          }
          throw new ApiError('La solicitud tardó demasiado en responder. La sección no se quedó bloqueada; puedes volver a intentarlo.', 0, 'REQUEST_TIMEOUT', { functionName });
        }
        const retryable = options.safeToRetry && attempt + 1 < maxAttempts
          && !(typeof navigator !== 'undefined' && navigator.onLine === false);
        if (retryable) {
          await wait(Math.min(350 * (attempt + 1), retryBudgetMs), options.signal);
          continue;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new ApiError('Tu dispositivo parece estar sin conexión a Internet. Comprueba la conexión y vuelve a intentarlo.', 0, 'NETWORK_OFFLINE');
        }
        const message = error instanceof TypeError
          ? 'El navegador no pudo completar la solicitud a Supabase. Puede tratarse de un bloqueo CORS, un problema de DNS o una interrupción temporal del servicio.'
          : 'No se recibió respuesta de Supabase. Vuelve a intentarlo.';
        throw new ApiError(message, 0, 'NETWORK_ERROR', {
          functionName,
          cause: error instanceof Error ? error.name : 'UnknownError'
        });
      } finally {
        globalThis.clearTimeout(timeout);
        options.signal?.removeEventListener?.('abort', forwardAbort);
      }

      lastRetryAfter = parseRetryAfter(response, data);
      if (options.safeToRetry && attempt + 1 < maxAttempts && RETRYABLE_STATUS.has(response.status)) {
        const delayMs = retryDelayMs(lastRetryAfter, attempt);
        // No repetir antes de Retry-After. Si el servidor pide más tiempo del
        // presupuesto interactivo, devolver el 429/5xx con su retryAfter.
        if (delayMs <= retryBudgetMs) {
          await wait(delayMs, options.signal);
          continue;
        }
      }
      break;
    }

    if (!response) {
      throw new ApiError('No se recibió respuesta de Supabase. Vuelve a intentarlo.', 0, 'NETWORK_ERROR', { cause: lastTransportError?.name || 'UnknownError' });
    }

    assertSessionIdentity();
    if (!response.ok || data.ok === false) {
      if (response.status === 401 && functionName === APP_CONFIG.lettersFunction && !options.retried) {
        if (options.signal?.aborted) throw abortError();
        if (token && this.sessionService?.accessToken && token !== this.sessionService.accessToken) {
          assertSessionIdentity();
          return this.call(functionName, payload, { ...options, sessionOwner, retried: true });
        }
        if (this.sessionService?.refreshToken && this.sessionService?.refreshSession) {
          try {
            assertSessionIdentity();
            await this.sessionService.refreshSession();
            if (options.signal?.aborted) throw abortError();
            assertSessionIdentity();
            return this.call(functionName, payload, { ...options, sessionOwner, retried: true });
          } catch (refreshError) {
            // Una identidad distinta no debe heredar la respuesta 401 de la cuenta anterior.
            assertSessionIdentity();
            if (refreshError?.code === 'SESSION_CONTEXT_CHANGED') throw refreshError;
            // Si la misma sesión no pudo renovarse, se conserva el 401 original.
          }
        }
      }
      throw new ApiError(
        data.message || 'La operación no se pudo completar.',
        response.status,
        data.code || 'REQUEST_FAILED',
        data.details || null,
        lastRetryAfter
      );
    }
    return data;
  }

  auth(action, payload = {}, options = {}) {
    const publicActions = new Set(['login', 'register', 'recover-with-code', 'refresh']);
    const idempotentActions = new Set(['register', 'recovery-code:rotate', 'recovery-codes:rotate']);
    return this.call(APP_CONFIG.authFunction, { action, ...payload }, {
      public: publicActions.has(action),
      safeToRetry: idempotentActions.has(action),
      ...options
    });
  }

  letters(action, payload = {}, options = {}) {
    return this.call(APP_CONFIG.lettersFunction, { action, ...payload }, { safeToRetry: RETRYABLE_READ_ACTIONS.has(action), ...options });
  }
}
