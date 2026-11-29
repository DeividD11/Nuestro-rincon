import { readPendingRecovery } from '../services/recovery-handoff.js';
import { AdaptivePoller } from '../services/adaptive-poller.js';
import { NotificationRealtime } from '../services/notification-realtime.js';

export class NotificationController {
    async refreshNotifications() {
      if (readPendingRecovery() || !this.session?.user) return;
      if (this._notificationRefreshInFlight) {
        this._notificationRefreshRequested = true;
        return this._notificationRefreshInFlight;
      }
      const request = (async () => {
        do {
          this._notificationRefreshRequested = false;
          const result = await this.repository.notifications();
          if (!this.session?.user || readPendingRecovery()) return;
          const currentPagination = this.state.notificationPagination || {};
          const existing = Array.isArray(this.state.notifications) ? this.state.notifications : [];
          const merged = new Map();
          for (const item of [...(result.items || []), ...existing]) {
            if (item?.id != null && !merged.has(String(item.id))) merged.set(String(item.id), item);
          }
          this.state.notifications = [...merged.values()].sort((a, b) => {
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
        } while (this._notificationRefreshRequested && this.session?.user && !readPendingRecovery());
      })();
      this._notificationRefreshInFlight = request;
      try { return await request; }
      finally {
        if (this._notificationRefreshInFlight === request) this._notificationRefreshInFlight = null;
      }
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
      this.notificationRealtime = new NotificationRealtime({
        repository: this.repository,
        isEnabled: () => Boolean(this.session?.user) && !readPendingRecovery(),
        onChange: () => this.refreshNotifications(),
        onUnauthorized: error => { if (error?.status === 401) this.forceLogout(); }
      });
      this.notificationRealtime.start();
      // Respaldo de reconciliación: los cambios llegan por Broadcast al instante;
      // esta consulta espaciada solo cubre pérdidas de conexión o eventos fallidos.
      this.notificationPoller = new AdaptivePoller({
        enabled: () => Boolean(this.session?.user) && !readPendingRecovery() && !document.hidden,
        // Ritmo anterior únicamente como respaldo si el canal no está disponible.
        activeIntervalMs: 30_000,
        idleIntervalMs: 2 * 60_000,
        idleAfterMs: 90_000,
        minRefreshGapMs: 15_000,
        maxBackoffMs: 15 * 60_000,
        task: async () => {
          if (!this.notificationRealtime?.isConnected) await this.refreshNotifications();
          return true;
        },
        onError: error => {
          if (error?.status === 401) this.forceLogout();
        }
      });
      this.notificationPoller.start();
    }

    stopNotificationPolling() {
      this.notificationPoller?.stop();
      this.notificationPoller = null;
      this.notificationRealtime?.stop();
      this.notificationRealtime = null;
      this._notificationRefreshRequested = false;
    }
}
