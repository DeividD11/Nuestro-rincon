import { readPendingRecovery } from '../services/recovery-handoff.js';
import { AdaptivePoller } from '../services/adaptive-poller.js';
import { beginActionToast, showConfirmDialog } from '../utils/dom.js';
import { saveProfileAvatar, removeProfileAvatar as removeAvatarUseCase } from '../services/profile-avatar-service.js';
import { readPushSubscriptionState, enablePushSubscription, disablePushSubscription } from '../services/push-subscription-service.js';
import { captureSessionSnapshot, hasSameSessionIdentity, isCurrentSession } from '../utils/session-context.js';

export class SettingsController {
    themeStorageKey() {
      return `nuestro-rincon:theme:${this.session?.user?.id || 'guest'}`;
    }

    readCachedTheme() {
      try {
        const value = localStorage.getItem(this.themeStorageKey());
        return ['light','dark','system'].includes(value) ? value : null;
      } catch { return null; }
    }

    readLastTheme() {
      try {
        const value = localStorage.getItem('nuestro-rincon:theme:last');
        return ['light','dark','system'].includes(value) ? value : null;
      } catch { return null; }
    }

    cacheTheme(theme) {
      if (!['light','dark','system'].includes(theme)) return;
      try {
        localStorage.setItem(this.themeStorageKey(), theme);
        localStorage.setItem('nuestro-rincon:theme:last', theme);
      } catch { /* La preferencia remota sigue siendo la fuente persistente. */ }
    }

    applyTheme(theme = 'system', options = {}) {
      const preference = ['light','dark','system'].includes(theme) ? theme : 'system';
      const resolved = preference === 'system'
        ? (this.systemThemeMedia?.matches ? 'dark' : 'light')
        : preference;
      const root = document.documentElement;
      const currentResolved = root.dataset.theme || resolved;
      const apply = () => {
        this.state.settings.theme = preference;
        root.dataset.theme = resolved;
        root.dataset.themePreference = preference;
        root.style.colorScheme = resolved;
        const metaThemeColor = document.querySelector?.('meta[name="theme-color"]');
        if (metaThemeColor) metaThemeColor.content = resolved === 'dark' ? '#171615' : '#f4eee5';
        if (options.cache !== false) this.cacheTheme(preference);
      };

      if (currentResolved === resolved) {
        apply();
        return null;
      }

      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
      if (options.animate === true && !reducedMotion && typeof document.startViewTransition === 'function') {
        const origin = options.origin || this._themePointerOrigin || null;
        const element = options.element || this.root?.querySelector?.('#settings-theme');
        const rect = element?.getBoundingClientRect?.();
        const x = Number.isFinite(origin?.x) ? origin.x : rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
        const y = Number.isFinite(origin?.y) ? origin.y : rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
        root.style.setProperty('--theme-reveal-x', `${Math.round(x)}px`);
        root.style.setProperty('--theme-reveal-y', `${Math.round(y)}px`);
        root.classList.add('theme-circular-transition');
        const transitionId = (this._themeTransitionId || 0) + 1;
        this._themeTransitionId = transitionId;
        try {
          const transition = document.startViewTransition(apply);
          Promise.resolve(transition.finished).catch(() => {}).finally(() => {
            if (this._themeTransitionId !== transitionId) return;
            root.classList.remove('theme-circular-transition');
            root.style.removeProperty('--theme-reveal-x');
            root.style.removeProperty('--theme-reveal-y');
          });
          return transition;
        } catch {
          root.classList.remove('theme-circular-transition');
          root.style.removeProperty('--theme-reveal-x');
          root.style.removeProperty('--theme-reveal-y');
        }
      }

      apply();
      return null;
    }

    async changeThemePreference(theme, event = null) {
      const preference = ['light', 'dark', 'system'].includes(theme) ? theme : 'system';
      const pointerOrigin = this._themePointerOrigin;
      const freshPointerOrigin = pointerOrigin && Date.now() - pointerOrigin.at < 2500
        ? { x: pointerOrigin.x, y: pointerOrigin.y }
        : null;
      this._themePointerOrigin = null;
      // El selector solo cambia la vista previa. La preferencia persistida no
      // se escribe en la caché ni en el servidor hasta pulsar Guardar.
      if (!this._savedThemePreference) {
        this._savedThemePreference = this.readCachedTheme() || 'system';
      }
      this.applyTheme(preference, {
        animate: true, cache: false,
        origin: freshPointerOrigin, element: event?.target
      });
      this._themePreferenceDirty = preference !== this._savedThemePreference;
      this._themePreferenceVersion = (this._themePreferenceVersion || 0) + 1;
      this._themePreferenceFeedback?.dismiss?.();
      this._themePreferenceFeedback = beginActionToast(
        this._themePreferenceDirty
          ? 'Vista previa del tema. Pulsa «Guardar preferencias» para conservarlo.'
          : 'Se restauró el último tema guardado.',
        { duration: 4800 }
      );
      this._themePreferenceFeedback.info?.(
        this._themePreferenceDirty
          ? 'Este cambio aún no está guardado.'
          : 'La preferencia guardada sigue siendo la misma.'
      );
      return Promise.resolve({ preview: true, saved: !this._themePreferenceDirty });
    }

    discardThemePreview() {
      if (!this._themePreferenceDirty) return false;
      const saved = ['light', 'dark', 'system'].includes(this._savedThemePreference)
        ? this._savedThemePreference
        : (this.readCachedTheme() || 'system');
      this._themePreferenceVersion = (this._themePreferenceVersion || 0) + 1;
      this._themePreferenceDirty = false;
      this._themePreferenceFeedback?.dismiss?.();
      this.applyTheme(saved, { cache: false, animate: false });
      const control = this.root?.querySelector?.('#settings-theme');
      if (control) control.value = saved;
      return true;
    }

    async waitForAvatarImage(image) {
      if (!image) return;
      if (image.complete) {
        if (image.naturalWidth === 0) throw new Error('No se pudo mostrar la imagen del avatar.');
        if (typeof image.decode === 'function') await image.decode().catch(() => {});
        return;
      }
      await new Promise((resolve, reject) => {
        image.addEventListener('load', resolve, { once: true });
        image.addEventListener('error', () => reject(new Error('No se pudo mostrar la imagen del avatar.')), { once: true });
      });
      if (typeof image.decode === 'function') await image.decode().catch(() => {});
    }

    async loadPreferencesInBackground() {
      if (!this.session.user) return;
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('settings:preferences');
      const themeVersionAtRequest = this._themePreferenceVersion || 0;
      try {
        const result = await this.repository.settings({ signal: operation?.signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        const previousProfile = this.state.profile || { avatarUrl: null, avatarPath: null };
        const incomingProfile = result.profile || previousProfile;
        const sameAvatarPath = Boolean(previousProfile.avatarPath)
          && String(previousProfile.avatarPath) === String(incomingProfile.avatarPath || '');
        const previousAvatarExpiry = Date.parse(previousProfile.avatarUrlExpiresAt || '');
        const previousAvatarUrlFresh = Number.isFinite(previousAvatarExpiry) && previousAvatarExpiry > Date.now() + 60_000;
        const canReuseAvatarImage = sameAvatarPath
          && (Boolean(previousProfile.previewUrl) || (previousAvatarUrlFresh && this.view?.avatarNodeCache?.hasSidebarImage?.(previousProfile)));
        this.state.profile = sameAvatarPath
          ? {
              ...incomingProfile,
              // Mantener el objeto/URL actual solo si el nodo sigue cargando o
              // ya tiene píxeles. Si falló o nunca se creó, usar la firma nueva.
              avatarUrl: canReuseAvatarImage
                ? (previousProfile.avatarUrl || incomingProfile.avatarUrl || null)
                : (incomingProfile.avatarUrl || null),
              avatarUrlExpiresAt: canReuseAvatarImage
                ? (previousProfile.avatarUrlExpiresAt || incomingProfile.avatarUrlExpiresAt || null)
                : (incomingProfile.avatarUrlExpiresAt || null),
              previewUrl: previousProfile.previewUrl || null
            }
          : { ...incomingProfile, previewUrl: incomingProfile.previewUrl || null };
        this.syncAvatarFromProfile(previousProfile, this.state.profile);

        const localTheme = this.state.settings.theme;
        const incomingSettings = result.settings || {};
        const themeChangedWhileLoading = themeVersionAtRequest !== (this._themePreferenceVersion || 0);
        const savedTheme = ['light', 'dark', 'system'].includes(incomingSettings.theme)
          ? incomingSettings.theme : (this.readCachedTheme() || 'system');
        this._savedThemePreference = savedTheme;
        this.state.settings = {
          ...this.state.settings, ...incomingSettings,
          ...(this._themePreferenceDirty || themeChangedWhileLoading ? { theme: localTheme } : { theme: savedTheme })
        };
        this.cacheTheme(savedTheme);
        this.applyTheme(this.state.settings.theme, { cache: !this._themePreferenceDirty && !themeChangedWhileLoading });
        // Actualizar los controles sin reconstruir el árbol: así conservamos
        // los nodos de imagen ya descargados y decodificados.
        const themeControl = this.root.querySelector('#settings-theme');
        const timezoneControl = this.root.querySelector('#settings-timezone');
        const notificationsControl = this.root.querySelector('#settings-notifications');
        if (themeControl) themeControl.value = this.state.settings.theme || 'system';
        if (timezoneControl) timezoneControl.value = this.state.settings.time_zone || 'America/Bogota';
        if (notificationsControl) notificationsControl.checked = this.state.settings.in_app_notifications_enabled !== false;
        this.loadPushStatus().catch(() => {});
        this.promptWhatsAppSetupIfNeeded(owner).catch(() => {});
      } catch { /* Un fallo de preferencias no debe bloquear el resto de la aplicación. */ }
      finally { operation?.finish(); }
    }

    async promptWhatsAppSetupIfNeeded(owner) {
      const sessionId = String(owner?.sessionId || '');
      if (!sessionId || !isCurrentSession(this.session, owner)) return false;
      if (this._whatsappSetupPromptedSessionId === sessionId) return false;
      if (String(this.state.profile?.whatsappPhone || '').trim()) return false;
      // Una sola invitación por sesión evita interrumpir cada render o refresh.
      this._whatsappSetupPromptedSessionId = sessionId;
      const approved = await showConfirmDialog({
        title: 'Configura tus avisos por WhatsApp',
        message: 'Agrega tu número para que la otra persona pueda avisarte cuando te escriba una carta o respuesta.',
        detail: 'Es opcional. Tu número no se compartirá hasta que actives expresamente el permiso correspondiente en Configuración.',
        confirmLabel: 'Agregar mi número',
        cancelLabel: 'Ahora en otro momento',
        tone: 'neutral',
        icon: '☏'
      });
      if (!approved || !isCurrentSession(this.session, owner)) return false;
      if (this.state.route !== 'settings') {
        await this.openRoute('settings', true, { focus: false });
      }
      if (!isCurrentSession(this.session, owner)) return false;
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      const card = this.root?.querySelector?.('.whatsapp-contact-card');
      if (!card) return false;
      card.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      card.querySelector('#whatsapp-phone')?.focus?.({ preventScroll: true });
      return true;
    }

    async loadPushStatus() {
      if (!this.session?.user) return;
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('push:status');
      try {
        const state = await readPushSubscriptionState(this.repository, { signal: operation?.signal });
        if (!state || !isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        this.state.pushNotifications = state;
        if (this.state.route === 'settings') this.render();
      } catch {
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        this.state.pushNotifications = {
          supported: Boolean(globalThis.isSecureContext && 'serviceWorker' in navigator
            && 'PushManager' in globalThis && 'Notification' in globalThis),
          configured: false, subscribed: false, permission: 'default', busy: false, error: true
        };
        if (this.state.route === 'settings') this.render();
      } finally { operation?.finish(); }
    }

    async enablePushNotifications() {
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('push:subscription');
      const feedback = beginActionToast('Activando los avisos externos en este dispositivo…');
      try {
        const state = await enablePushSubscription(this.repository, { signal: operation?.signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        this.state.pushNotifications = state;
        this.render();
        feedback.success('Notificaciones externas activadas y registradas en este dispositivo.');
      } catch (error) {
        if (!isCurrentSession(this.session, owner)) return;
        feedback.error(error.message || 'No se pudieron activar las notificaciones externas.');
        error.actionFeedbackShown = true;
        throw error;
      } finally { operation?.finish(); }
    }

    async disablePushNotifications() {
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('push:subscription');
      const feedback = beginActionToast('Desactivando los avisos externos…');
      try {
        const result = await disablePushSubscription(this.repository, { signal: operation?.signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        this.state.pushNotifications = { ...(this.state.pushNotifications || {}), ...result };
        this.render();
        feedback.success('Notificaciones externas desactivadas en este dispositivo.');
      } catch (error) {
        if (!isCurrentSession(this.session, owner)) return;
        feedback.error(error.message || 'No se pudieron desactivar las notificaciones externas.');
        error.actionFeedbackShown = true;
        throw error;
      } finally { operation?.finish(); }
    }

    syncAvatarFromProfile(previousProfile = {}, nextProfile = {}) {
      const cache = this.view?.avatarNodeCache;
      const previousIdentity = cache?.avatarIdentity?.(previousProfile) || '';
      const nextIdentity = cache?.avatarIdentity?.(nextProfile) || '';
      const nextUrl = nextProfile.previewUrl || nextProfile.avatarUrl || null;
      const previousUrl = previousProfile.previewUrl || previousProfile.avatarUrl || null;
      const sidebarNode = this.root.querySelector('.user-mini .avatar');
      const sidebarImage = sidebarNode?.querySelector('img');
      const sidebarImageMissing = Boolean(nextUrl && (!sidebarImage
        || (sidebarImage.complete && sidebarImage.naturalWidth === 0)));
      const needsRefresh = previousIdentity !== nextIdentity
        || (!previousUrl && Boolean(nextUrl))
        || (Boolean(nextUrl) && previousUrl !== nextUrl)
        || sidebarImageMissing;

      if (needsRefresh) {
        this.updateAvatarPreview(nextUrl, {
          persisted: Boolean(nextProfile.avatarPath || nextProfile.avatarUrl),
          updateSidebar: true
        });
      } else {
        cache?.adopt?.(nextProfile);
      }
    }

    updateAvatarPreview(url, { persisted = Boolean(this.state.profile?.avatarUrl), updateSidebar = false } = {}) {
      const displayName = String(this.session.user?.displayName || this.session.user?.username || 'NR');
      const avatarInitials = displayName.split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
      const updateContainer = (container, placeholderClass) => {
        if (!container) return;
        let placeholder = container.querySelector(`.${placeholderClass}`);
        if (!placeholder) {
          placeholder = document.createElement('span');
          placeholder.className = placeholderClass;
          placeholder.setAttribute('aria-hidden', 'true');
        }
        placeholder.textContent = avatarInitials;
        const currentImage = container.querySelector('img');
        const sameSource = Boolean(url && currentImage
          && (currentImage.getAttribute('src') === url || currentImage.src === url));
        if (!url) {
          currentImage?.remove();
          container.classList.remove('has-image', 'is-loading');
          container.setAttribute('aria-hidden', 'true');
          container.replaceChildren(placeholder);
          return null;
        }
        container.classList.add('has-image');
        container.classList.toggle('is-loading', !sameSource || !currentImage?.complete || currentImage?.naturalWidth === 0);
        container.setAttribute('aria-hidden', 'true');
        if (sameSource) {
          if (placeholder.parentNode !== container) container.prepend(placeholder);
          return currentImage;
        }
        const image = document.createElement('img');
        image.alt = '';
        image.width = 256;
        image.height = 256;
        image.loading = 'eager';
        image.decoding = 'async';
        image.fetchPriority = 'high';
        image.referrerPolicy = 'no-referrer';
        container.replaceChildren(placeholder, image);
        image.src = url;
        return image;
      };

      const previewImage = updateContainer(this.root.querySelector('.profile-avatar-preview'), 'avatar-preview-placeholder');

      const pickerLabel = this.root.querySelector('label[for="profile-avatar-input"]');
      if (pickerLabel) pickerLabel.textContent = url || persisted ? 'Cambiar avatar' : 'Agregar avatar';
      const controls = this.root.querySelector('.profile-avatar-controls');
      if (controls) {
        let removeButton = controls.querySelector('[data-action="remove-profile-avatar"]');
        if (persisted && !removeButton) {
          removeButton = document.createElement('button');
          removeButton.type = 'button';
          removeButton.className = 'btn btn-ghost btn-small';
          removeButton.dataset.action = 'remove-profile-avatar';
          removeButton.textContent = 'Quitar avatar';
          controls.insertBefore(removeButton, controls.querySelector('small'));
        } else if (!persisted) {
          removeButton?.remove();
        }
      }

      const sidebarImage = updateSidebar
        ? updateContainer(this.root.querySelector('.user-mini .avatar'), 'avatar-image-placeholder')
        : null;
      this.view?.avatarNodeCache?.adopt?.(this.state.profile);
      return { previewImage, sidebarImage };
    }

    async uploadProfileAvatar(file) {
      if (!file) return;
      if (!navigator.onLine) throw new Error('Necesitas conexión para actualizar tu avatar.');
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('profile:avatar');
      const signal = operation?.signal;
      const previousProfile = { ...(this.state.profile || { avatarUrl: null, avatarPath: null }) };
      const previewUrl = URL.createObjectURL(file);
      const feedback = beginActionToast('Preparando y subiendo tu avatar…');
      this.state.profile = { ...previousProfile, previewUrl };
      // El aviso de proceso aparece a la vez que la vista previa local. Así la
      // persona sabe que lo que ve aún está sincronizándose con su cuenta.
      const initialImages = this.updateAvatarPreview(previewUrl, {
        persisted: Boolean(previousProfile.avatarUrl), updateSidebar: true
      });

      try {
        feedback.update('Comprimiendo la foto para que cargue más rápido…');
        feedback.update('Preparando la subida privada del avatar…');
        const result = await saveProfileAvatar(this.repository, file, { signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        feedback.update('Guardando tu nueva foto de perfil…');
        const savedProfile = result.profile;
        const remoteUrl = savedProfile.avatarUrl || null;
        this.state.profile = { ...previousProfile, ...savedProfile, previewUrl };
        this.view?.avatarNodeCache?.adopt?.(this.state.profile);

        if (remoteUrl) {
          try {
            // Precargar y decodificar la URL firmada antes de sustituir la vista
            // previa. El mensaje final llega junto con la imagen ya decodificada.
            feedback.update('Sincronizado. Cargando la imagen privada en tus dispositivos…');
            const warmedImage = new Image();
            warmedImage.decoding = 'async';
            warmedImage.referrerPolicy = 'no-referrer';
            warmedImage.src = remoteUrl;
            await this.waitForAvatarImage(warmedImage);
            if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
            this.state.profile = { ...this.state.profile, previewUrl: null };
            const renderedImages = this.updateAvatarPreview(remoteUrl, { persisted: true, updateSidebar: true });
            await Promise.all([renderedImages?.previewImage, renderedImages?.sidebarImage]
              .filter(Boolean).map(imageNode => this.waitForAvatarImage(imageNode)));
            URL.revokeObjectURL(previewUrl);
            feedback.success('Tu avatar se actualizó y ya está sincronizado.');
          } catch {
            // El endpoint ya confirmó el cambio: un fallo de la URL firmada no
            // debe revertir el perfil guardado ni hacer creer que la subida falló.
            this.state.profile = { ...this.state.profile, avatarUrl: remoteUrl, previewUrl };
            const localImages = this.updateAvatarPreview(previewUrl, { persisted: true, updateSidebar: true });
            await Promise.all([localImages?.previewImage, localImages?.sidebarImage]
              .filter(Boolean).map(imageNode => this.waitForAvatarImage(imageNode).catch(() => {})));
            feedback.success('Tu avatar se guardó. La vista previa local permanece visible mientras se renueva la imagen privada.');
          }
        } else {
          await Promise.all([initialImages?.previewImage, initialImages?.sidebarImage]
            .filter(Boolean).map(imageNode => this.waitForAvatarImage(imageNode)));
          this.updateAvatarPreview(previewUrl, { persisted: Boolean(savedProfile.avatarPath), updateSidebar: true });
          feedback.success('Tu avatar se guardó y ya está visible.');
        }
        this._avatarRefreshAttemptedPath = null;
      } catch (error) {
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) { URL.revokeObjectURL(previewUrl); return; }
        this.state.profile = previousProfile;
        const restored = this.updateAvatarPreview(previousProfile.previewUrl || previousProfile.avatarUrl || null, {
          persisted: Boolean(previousProfile.avatarUrl), updateSidebar: Boolean(previousProfile.avatarUrl)
        });
        await Promise.all([restored?.previewImage, restored?.sidebarImage]
          .filter(Boolean).map(imageNode => this.waitForAvatarImage(imageNode).catch(() => {})));
        URL.revokeObjectURL(previewUrl);
        feedback.error(error.message || 'No se pudo actualizar tu avatar.');
        error.actionFeedbackShown = true;
        throw error;
      } finally {
        operation?.finish();
        if (!isCurrentSession(this.session, owner)) URL.revokeObjectURL(previewUrl);
      }
    }

    async removeProfileAvatar() {
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('profile:avatar');
      const feedback = beginActionToast('Quitando tu avatar…');
      try {
        const result = await removeAvatarUseCase(this.repository, { signal: operation?.signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        this.state.profile = result.profile || { avatarPath: null, avatarUrl: null, previewUrl: null };
        this.updateAvatarPreview(null, { persisted: false, updateSidebar: true });
        this.render();
        feedback.success('Tu avatar se quitó del perfil.');
      } catch (error) {
        if (!isCurrentSession(this.session, owner)) return;
        feedback.error(error.message || 'No se pudo quitar el avatar.');
        error.actionFeedbackShown = true;
        throw error;
      } finally { operation?.finish(); }
    }

    async refreshSessions() {
      // La pantalla de entrega del código debe permanecer visible incluso si la
      // persona cambia de pestaña para copiarlo o guardarlo en otro lugar.
      if (readPendingRecovery() || !this.session?.user || this.state.route !== 'settings' || !navigator.onLine) return;
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin('settings:sessions');
      try {
        const result = await this.repository.sessions({ signal: operation?.signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        const sessions = result.sessions || [];
        this.state.sessions = sessions;
        if (!sessions.some(item => item.isCurrent)) {
          this.forceLogout();
          return;
        }
        if (this.state.route === 'settings') this.render();
      } catch (error) {
        if (!isCurrentSession(this.session, owner)) return;
        if (error.status === 401) this.forceLogout();
        throw error;
      } finally { operation?.finish(); }
    }

    async checkCurrentSession() {
      if (readPendingRecovery() || !this.session?.user || !navigator.onLine) return false;
      const owner = captureSessionSnapshot(this.session);
      if (!owner) return false;
      try {
        const result = await this.session.api.auth('session');
        if (!isCurrentSession(this.session, owner)) return false;
        if (result?.sessionId && this.session.sessionId && this.session.sessionId !== result.sessionId) {
          this.forceLogout();
          return false;
        }
        if (result?.sessionId) this.session.sessionId = result.sessionId;
        if (result?.user) {
          this.session.user = { ...this.session.user, ...result.user };
          this.state.user = this.session.user;
        }
        return true;
      } catch (error) {
        if (!isCurrentSession(this.session, owner)) return false;
        if (error.status !== 401) return false;
        try {
          await this.session.refreshSession();
          if (!hasSameSessionIdentity(this.session, owner)) return false;
          const refreshedOwner = captureSessionSnapshot(this.session);
          const verified = await this.session.api.auth('session');
          if (!isCurrentSession(this.session, refreshedOwner)) return false;
          if (verified?.sessionId) {
            if (this.session.sessionId && this.session.sessionId !== verified.sessionId) {
              this.forceLogout();
              return false;
            }
            this.session.sessionId = verified.sessionId;
          }
          if (verified?.user) {
            this.session.user = { ...this.session.user, ...verified.user };
            this.state.user = this.session.user;
          }
          return true;
        } catch (refreshError) {
          if (hasSameSessionIdentity(this.session, owner)) this.forceLogout();
          return false;
        }
      }
    }

    startSessionRefreshPolling() {
      this.stopSessionRefreshPolling();
      if (readPendingRecovery() || !this.session?.user) return;
      this.sessionPoller = new AdaptivePoller({
        enabled: () => Boolean(this.session?.user) && !readPendingRecovery(),
        activeIntervalMs: 5 * 60_000,
        idleIntervalMs: 15 * 60_000,
        idleAfterMs: 2 * 60_000,
        minRefreshGapMs: 60_000,
        maxBackoffMs: 30 * 60_000,
        task: async () => {
          const valid = await this.checkCurrentSession();
          if (!valid && this.session?.user) throw new Error('SESSION_CHECK_FAILED');
          if (valid && this.state.route === 'settings') await this.refreshSessions();
          return valid;
        },
        onError: error => {
          if (error?.status === 401) this.forceLogout();
        }
      });
      this.sessionPoller.start();
    }

    stopSessionRefreshPolling() {
      this.sessionPoller?.stop();
      this.sessionPoller = null;
    }
}
