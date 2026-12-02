import { APP_CONFIG } from '../config/app-config.js';

const TOPIC_PATTERN = /^nr-notifications-v1-[a-f0-9]{64}$/;
const EVENT_NAME = 'notifications_changed';
const HEARTBEAT_MS = 20_000;
const MAX_RECONNECT_MS = 60_000;

export function isValidNotificationTopic(value) {
  return typeof value === 'string' && TOPIC_PATTERN.test(value);
}

export function createNotificationJoinMessage(topic) {
  if (!isValidNotificationTopic(topic)) throw new TypeError('Tema Realtime de notificaciones no válido.');
  return {
    topic: `realtime:${topic}`,
    event: 'phx_join',
    payload: {
      config: {
        broadcast: { ack: false, self: false },
        presence: { enabled: false },
        postgres_changes: [],
        private: false
      }
    },
    ref: '1',
    join_ref: '1'
  };
}

export function isNotificationChangedMessage(message) {
  if (!message || message.event !== 'broadcast' || !message.payload || typeof message.payload !== 'object') return false;
  return message.payload.event === EVENT_NAME && message.payload.payload?.version === 1;
}

/**
 * Realtime público con tópico HMAC entregado por letters-api tras validar la
 * sesión opaca de Nuestro Rincón. Solo se reciben señales de invalidación;
 * el contenido privado siempre se vuelve a leer por la Edge Function.
 */
export class NotificationRealtime {
  constructor({ repository, onChange, onUnauthorized = () => {}, WebSocketCtor, windowRef, documentRef, isEnabled = () => true } = {}) {
    this.repository = repository;
    this.onChange = onChange || (() => {});
    this.onUnauthorized = onUnauthorized;
    this.WebSocketCtor = WebSocketCtor || globalThis.WebSocket;
    this.windowRef = windowRef || (typeof window !== 'undefined' ? window : null);
    this.documentRef = documentRef || (typeof document !== 'undefined' ? document : null);
    this.isEnabled = isEnabled;
    this.topic = null;
    this.socket = null;
    this.running = false;
    this.isConnected = false;
    this.unsupported = false;
    this.reconnectAttempts = 0;
    this.ref = 1;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.changeTimer = null;
    this.topicPromise = null;
    this.generation = 0;
    this.joinTimer = null;
    this.lastResumeAt = 0;
    this.lastChangeAt = 0;
    this.handleOnline = () => this.resume();
    this.handleFocus = () => this.resume();
    this.handleVisibility = () => {
      if (this.documentRef?.hidden) this.closeSocket(false);
      else this.resume();
    };
  }

  start() {
    if (this.running) this.stop();
    this.running = true;
    this.generation++;
    this.windowRef?.addEventListener?.('online', this.handleOnline);
    this.windowRef?.addEventListener?.('focus', this.handleFocus);
    this.documentRef?.addEventListener?.('visibilitychange', this.handleVisibility);
    void this.loadTopicAndConnect();
    return this;
  }

  stop() {
    this.running = false;
    this.generation++;
    this.windowRef?.removeEventListener?.('online', this.handleOnline);
    this.windowRef?.removeEventListener?.('focus', this.handleFocus);
    this.documentRef?.removeEventListener?.('visibilitychange', this.handleVisibility);
    this.clearTimer('reconnectTimer');
    this.clearTimer('heartbeatTimer');
    this.clearTimer('changeTimer');
    this.clearTimer('joinTimer');
    this.closeSocket(false);
    this.topic = null;
    this.topicPromise = null;
    this.reconnectAttempts = 0;
  }

  clearTimer(name) {
    if (this[name] !== null) clearTimeout(this[name]);
    this[name] = null;
  }

  canConnect() {
    return this.running && this.isEnabled() && !this.documentRef?.hidden
      && !(typeof navigator !== 'undefined' && navigator.onLine === false)
      && typeof this.WebSocketCtor === 'function';
  }

  async loadTopicAndConnect() {
    if (!this.running || !this.isEnabled() || this.unsupported) return;
    if (this.topic && isValidNotificationTopic(this.topic)) return this.connect();
    if (this.topicPromise) return this.topicPromise;
    const generation = this.generation;
    let request;
    request = Promise.resolve().then(() => this.repository.notificationRealtime()).then(result => {
      if (!this.running || generation !== this.generation) return;
      const topic = String(result?.topic || '');
      if (!isValidNotificationTopic(topic)) throw new Error('NOTIFICATION_REALTIME_TOPIC_INVALID');
      this.topic = topic;
      this.connect();
    }).catch(error => {
      if (!this.running || generation !== this.generation) return;
      if (error?.status === 401) this.onUnauthorized(error);
      // Un Edge Function antiguo puede no reconocer aún la acción nueva.
      if (error?.code === 'UNKNOWN_ACTION' || error?.code === 'NOT_FOUND') {
        this.unsupported = true;
        return;
      }
      this.scheduleReconnect();
    }).finally(() => {
      if (this.topicPromise === request) this.topicPromise = null;
    });
    this.topicPromise = request;
    return request;
  }

  resume() {
    if (!this.running || !this.isEnabled() || this.unsupported || this.documentRef?.hidden) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    if (now - this.lastResumeAt > 900) {
      this.lastResumeAt = now;
      this.queueChange();
    }
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) return;
    if (this.topic) this.connect();
    else void this.loadTopicAndConnect();
  }

  connect() {
    if (this.unsupported || !this.canConnect() || !isValidNotificationTopic(this.topic)) return;
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) return;
    this.clearTimer('reconnectTimer');
    const url = new URL(APP_CONFIG.supabaseUrl);
    url.protocol = 'wss:';
    url.pathname = '/realtime/v1/websocket';
    url.search = '';
    url.searchParams.set('apikey', APP_CONFIG.publishableKey);
    url.searchParams.set('vsn', '1.0.0');
    let socket;
    try { socket = new this.WebSocketCtor(url.toString()); }
    catch { this.scheduleReconnect(); return; }
    this.socket = socket;
    const generation = this.generation;
    socket.addEventListener('open', () => {
      if (!this.running || generation !== this.generation || this.socket !== socket) return;
      try { socket.send(JSON.stringify(createNotificationJoinMessage(this.topic))); }
      catch { socket.close(); return; }
      this.joinTimer = setTimeout(() => {
        if (this.socket === socket && !this.isConnected) socket.close();
      }, 10_000);
    });
    socket.addEventListener('message', event => {
      if (!this.running || generation !== this.generation || this.socket !== socket) return;
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message?.event === 'phx_reply' && message?.payload?.status === 'ok') {
        this.clearTimer('joinTimer');
        this.isConnected = true;
        this.reconnectAttempts = 0;
        this.startHeartbeat(socket);
        this.queueChange();
        return;
      }
      if (message?.event === 'phx_error' || message?.event === 'phx_close') {
        socket.close();
        return;
      }
      if (isNotificationChangedMessage(message)) this.queueChange();
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.clearTimer('heartbeatTimer');
      this.clearTimer('joinTimer');
      this.socket = null;
      this.isConnected = false;
      this.scheduleReconnect();
    });
    socket.addEventListener('error', () => {
      if (this.socket === socket) socket.close();
    });
  }

  startHeartbeat(socket) {
    this.clearTimer('heartbeatTimer');
    this.heartbeatTimer = setInterval(() => {
      if (!this.running || this.socket !== socket || socket.readyState !== 1) return;
      try {
        const ref = String(++this.ref);
        socket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref }));
      } catch { socket.close(); }
    }, HEARTBEAT_MS);
  }

  queueChange() {
    if (!this.running) return;
    if (this.changeTimer !== null) clearTimeout(this.changeTimer);
    // Agrupa ráfagas normales y limita el efecto de señales repetidas: un
    // cliente no puede forzar una lectura en cada frame enviando broadcasts.
    const minimumGap = 1200;
    const remaining = Math.max(0, minimumGap - (Date.now() - this.lastChangeAt));
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      if (!this.running || !this.isEnabled()) return;
      this.lastChangeAt = Date.now();
      Promise.resolve(this.onChange()).catch(() => {});
    }, Math.max(180, remaining));
  }

  scheduleReconnect() {
    if (!this.running || this.documentRef?.hidden || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    if (this.reconnectTimer !== null) return;
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 8);
    const delay = Math.min(2000 * (2 ** (this.reconnectAttempts - 1)), MAX_RECONNECT_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.topic) this.connect();
      else void this.loadTopicAndConnect();
    }, delay);
  }

  closeSocket(scheduleReconnect = false) {
    this.clearTimer('heartbeatTimer');
    this.clearTimer('joinTimer');
    const socket = this.socket;
    this.socket = null;
    this.isConnected = false;
    if (socket && socket.readyState < 2) {
      try { socket.close(1000, 'notification channel paused'); } catch { /* No afecta a la sesión de la app. */ }
    }
    if (scheduleReconnect) this.scheduleReconnect();
    else this.clearTimer('reconnectTimer');
  }
}
