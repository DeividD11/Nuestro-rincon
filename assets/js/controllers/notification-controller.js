import { readPendingRecovery } from '../services/recovery-handoff.js';
import { AdaptivePoller } from '../services/adaptive-poller.js';
import { captureSessionSnapshot, isCurrentSession } from '../utils/session-context.js';

export class NotificationController {
    async refreshNotifications() {
      if (readPendingRecovery() || !this.session?.user) return;
      const owner = captureSessionSnapshot(this.session);
      if (!owner) return;
      if (this._notificationRefreshInFlight && this._notificationRefreshOwner
        && isCurrentSession(this.session, this._notificationRefreshOwner)) {
        this._notificationRefreshRequested = true;
        return this._notificationRefreshInFlight;
      }
      const generation = (this._notificationRefreshGeneration || 0) + 1;
      this._notificationRefreshGeneration = generation;
      const operation = this.operationRegistry?.begin('notifications:list');
      const request = (async () => {
        do {
          this._notificationRefreshRequested = false;
          const result = await this.repository.notifications(null, 30, { signal: operation?.signal });
          if (generation !== this._notificationRefreshGeneration
            || operation && !operation.isCurrent()
            || !isCurrentSession(this.session, owner) || readPendingRecovery()) return;
          const currentPagination = this.state.notificationPagination || {};
          const existing = Array.isArray(this.state.notifications) ? this.state.notifications : [];
          const merged = new Map();
          for (const item of [...(result.items || []), ...existing]) {
            if (item?.id != null && !merged.has(String(item.id))) merged.set(String(item.id), item);
          }
          this.state.notifications = this.applyPendingNotificationReadStates([...merged.values()]).sort((a, b) => {
            const dateDelta = new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
            return dateDelta || String(b.id).localeCompare(String(a.id));
          });
          this.state.notificationPagination = {
            cursor: result.nextCursor || null,
            loadedCount: this.state.notifications.length,
            limit: result.limit || currentPagination.limit || 30,
            hasMore: Boolean(result.hasMore),
            loading: false
          };
          if (this.state.route === 'notifications') this.renderCurrentRoute();
          else this.updateNotificationIndicator();
        } while (this._notificationRefreshRequested && generation === this._notificationRefreshGeneration
          && isCurrentSession(this.session, owner) && !readPendingRecovery());
      })();
      this._notificationRefreshInFlight = request;
      this._notificationRefreshOwner = owner;
      try { return await request; }
      catch (error) {
        if (generation !== this._notificationRefreshGeneration || !isCurrentSession(this.session, owner)) return;
        throw error;
      } finally {
        operation?.finish();
        if (this._notificationRefreshInFlight === request) {
          this._notificationRefreshInFlight = null;
          this._notificationRefreshOwner = null;
        }
      }
    }

    applyPendingNotificationReadStates(items) {
      const pending = this._pendingNotificationReads;
      if (!pending?.size) return items;
      return items.map(item => {
        const readAt = pending.get(String(item?.id || ''));
        return readAt ? { ...item, read_at: readAt } : item;
      });
    }

    async markNotificationRead(notificationId) {
      const id = String(notificationId || '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !this.session?.user) throw new Error('La notificación no es válida.');
      const owner = captureSessionSnapshot(this.session);
      if (!owner) throw new Error('La notificación no es válida.');
      if (!this._notificationReadRequests) this._notificationReadRequests = new Map();
      if (this._notificationReadRequests.has(id)) return this._notificationReadRequests.get(id);

      const item = (this.state.notifications || []).find(entry => String(entry.id) === id);
      if (item?.read_at) return true;

      const previousReadAt = item?.read_at || null;
      const optimisticReadAt = new Date().toISOString();
      if (item) item.read_at = optimisticReadAt;
      if (!this._pendingNotificationReads) this._pendingNotificationReads = new Map();
      this._pendingNotificationReads.set(id, optimisticReadAt);
      this.invalidateRouteCache?.();
      if (this.state.route === 'notifications') this.renderCurrentRoute();
      else this.updateNotificationIndicator();

      const operation = this.operationRegistry?.begin(`notifications:read:${id}`);
      const request = Promise.resolve().then(() => this.repository.markNotificationRead(id, { signal: operation?.signal })).then(() => {
        return isCurrentSession(this.session, owner) && (!operation || operation.isCurrent());
      }).catch(error => {
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return false;
        if (isCurrentSession(this.session, owner)) {
          const current = (this.state.notifications || []).find(entry => String(entry.id) === id);
          if (current && current.read_at === optimisticReadAt) current.read_at = previousReadAt;
          this.invalidateRouteCache?.();
          if (this.state.route === 'notifications') this.renderCurrentRoute();
          else this.updateNotificationIndicator();
        }
        throw error;
      }).finally(() => {
        operation?.finish();
        if (isCurrentSession(this.session, owner) && this._pendingNotificationReads?.get(id) === optimisticReadAt) this._pendingNotificationReads.delete(id);
        if (this._notificationReadRequests?.get(id) === request) this._notificationReadRequests.delete(id);
      });
      this._notificationReadRequests.set(id, request);
      return request;
    }

    updateNotificationIndicator() {
      const button = this.root?.querySelector?.('[data-action="open-notifications"]');
      if (!button) return;
      const unreadCount = (this.state.notifications || []).filter(item => !item.read_at).length;
      let dot = button.querySelector('.notification-dot');
      if (unreadCount && !dot) {
        dot = document.createElement('span');
        dot.className = 'notification-dot';
        dot.setAttribute('aria-hidden', 'true');
        button.append(dot);
      } else if (!unreadCount && dot) {
        dot.remove();
      }
      button.setAttribute('aria-label', unreadCount ? `Notificaciones, ${unreadCount} sin leer` : 'Notificaciones');
    }

    startNotificationPolling() {
      this.stopNotificationPolling();
      if (readPendingRecovery() || !this.session?.user) return;
      const owner = captureSessionSnapshot(this.session);
      // Polling autenticado como transporte primario. No se usa Broadcast público:
      // el backend nunca expone tópicos de señalización a quien conozca su nombre.
      this.notificationPoller = new AdaptivePoller({
        enabled: () => isCurrentSession(this.session, owner) && !readPendingRecovery() && !document.hidden,
        // Frecuencia principal: evita que las señales de terceros controlen el refresco.
        activeIntervalMs: 30_000,
        idleIntervalMs: 2 * 60_000,
        idleAfterMs: 90_000,
        minRefreshGapMs: 15_000,
        maxBackoffMs: 15 * 60_000,
        task: async () => {
          await this.refreshNotifications();
          return true;
        },
        onError: error => {
          if (isCurrentSession(this.session, owner) && error?.status === 401) this.forceLogout();
        }
      });
      this.notificationPoller.start();
    }

    stopNotificationPolling() {
      this.notificationPoller?.stop();
      this.notificationPoller = null;
      this._notificationRefreshRequested = false;
      this.operationRegistry?.abort?.('notifications:list', 'notification-polling-stopped');
      for (const id of this._notificationReadRequests?.keys?.() || []) {
        this.operationRegistry?.abort?.(`notifications:read:${id}`, 'notification-polling-stopped');
      }
      this._notificationRefreshGeneration = (this._notificationRefreshGeneration || 0) + 1;
      this._notificationRefreshInFlight = null;
      this._notificationRefreshOwner = null;
      this._pendingNotificationReads?.clear();
      this._notificationReadRequests?.clear();
    }
}
