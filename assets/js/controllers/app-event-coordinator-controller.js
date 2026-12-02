import { showToast, getPrivateMediaReadUrl, getPrivateMediaOriginalReadUrl, isPrivateMediaTransformUrl } from '../utils/dom.js';
import { readPendingRecovery } from '../services/recovery-handoff.js';
import { handleSubmit } from './app-submit-handler.js';
import { handleClick } from './app-click-handler.js';
import { captureSessionSnapshot, isCurrentSession } from '../utils/session-context.js';

export class AppEventCoordinatorController {
  bindEvents() {
    if (!this.root) return false;
    if (this._eventAbortController && !this._eventAbortController.signal.aborted) return false;
    this._eventAbortController = new AbortController();
    const signal = this._eventAbortController.signal;
    const listen = (target, type, handler, options = {}) => {
      if (!target?.addEventListener) return;
      const normalized = typeof options === 'boolean' ? { capture: options } : options;
      target.addEventListener(type, handler, { ...normalized, signal });
    };
    listen(this.root, 'click', event => { void this.onClick(event); });
    listen(this.root, 'submit', event => this.onSubmit(event));
    listen(this.root, 'input', event => this.onInput(event));
    listen(this.root, 'load', event => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement)) return;
      const avatarContainer = image.closest('.profile-avatar-preview.has-image.is-loading, .user-mini .avatar.has-image.is-loading');
      if (avatarContainer) {
        const revealAvatar = () => {
          if (image.isConnected && avatarContainer.isConnected && image.naturalWidth > 0) {
            avatarContainer.classList.remove('is-loading');
          }
        };
        if (typeof image.decode === 'function') image.decode().then(revealAvatar).catch(() => {
          if (image.complete && image.naturalWidth > 0) revealAvatar();
        });
        else revealAvatar();
      }
      const stamp = image.closest('.letter-stamp.has-image.is-loading');
      if (stamp) {
        const revealStampImage = () => {
          if (image.isConnected && stamp.isConnected && image.naturalWidth > 0) {
            stamp.classList.remove('is-loading', 'is-pending-source');
          }
        };
        if (typeof image.decode === 'function') image.decode().then(revealStampImage).catch(() => {
          if (image.complete && image.naturalWidth > 0) revealStampImage();
        });
        else revealStampImage();
      }
      const loadedFrame = image.closest('.letter-image-frame.is-loading');
      loadedFrame?.classList.remove('is-loading', 'is-pending-source');
      if (image.classList.contains('letter-editor-image')) image.classList.remove('is-loading', 'is-error');
    }, true);
    // Si una URL privada caduca o una imagen deja de estar disponible, retirar
    // el <img> deja visible el placeholder/icono en vez del icono roto del navegador.
    listen(this.root, 'error', event => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement)) return;
      if (image.classList.contains('letter-editor-image')) {
        image.classList.remove('is-loading');
        image.classList.add('is-error');
        return;
      }
      const letterImageFrame = image.closest('.letter-image-frame');
      if (letterImageFrame) {
        image.remove();
        letterImageFrame.classList.remove('is-loading');
        letterImageFrame.classList.add('is-error');
        const label = letterImageFrame.querySelector('.letter-image-placeholder-label');
        if (label) label.textContent = 'Imagen no disponible';
        return;
      }
      const stamp = image.closest('.letter-stamp.has-image');
      if (stamp) {
        void this.fallbackLetterStampImage(image, stamp);
        return;
      }
      const avatarContainer = image.closest('.profile-avatar-preview.has-image, .user-mini .avatar.has-image');
      if (avatarContainer) {
        image.remove();
        avatarContainer.classList.remove('has-image', 'is-loading');
        const placeholder = avatarContainer.querySelector('.avatar-preview-placeholder, .avatar-image-placeholder');
        if (placeholder) placeholder.style.opacity = '1';
        // Una URL firmada puede caducar o haber fallado al generarse. Solicitar
        // una firma nueva una sola vez por ruta privada, sin dejar el avatar
        // permanentemente reducido a las iniciales.
        const failedPath = String(this.state.profile?.avatarPath || '');
        const failedUrl = String(image.currentSrc || image.src || '');
        if (failedPath && failedUrl && this._avatarRefreshAttemptedUrl !== failedUrl) {
          this._avatarRefreshAttemptedUrl = failedUrl;
          this.loadPreferencesInBackground?.().catch(() => {});
        }
      }
    }, true);
    void this.hydrateLetterStampPreviews();
    this.observeLetterBodyImages();
    listen(this.root, 'pointerdown', event => {
      if (!event.target?.closest?.('#settings-theme')) return;
      this._themePointerOrigin = { x: event.clientX, y: event.clientY, at: Date.now() };
    }, true);
    listen(this.root, 'change', event => {
      if (event.target?.id === 'settings-theme') this.changeThemePreference(event.target.value, event).catch(() => {});
      if (event.target?.id === 'recovery-vault-code-select') {
        const input = this.root.querySelector('#recovery-code');
        if (input) input.value = event.target.value;
      }
      if (event.target?.id === 'letter-image-input') {
        const files = [...(event.target.files || [])];
        event.target.value = '';
        files.slice(0, 6).reduce((chain, file) => chain.then(() => this.addLetterImage(file)), Promise.resolve())
          .catch(error => { if (!error?.actionFeedbackShown) showToast(error.message || 'No se pudo adjuntar la imagen.', 'error'); });
      }
      if (event.target?.id === 'profile-avatar-input' && event.target.files?.[0]) {
        const file = event.target.files[0]; event.target.value = '';
        this.uploadProfileAvatar(file).catch(error => {
          if (!error?.actionFeedbackShown) showToast(error.message || 'No se pudo actualizar el avatar.', 'error');
        });
      }
    });
    listen(document, 'keydown', event => {
      if (event.key !== 'Escape' || !this.state.mobileNavOpen) return;
      this.state.mobileNavOpen = false;
      this.render();
      this.root.querySelector('.mobile-menu')?.focus?.({ preventScroll: true });
    });
    listen(window, 'resize', () => this.syncResponsiveAccessibility());
    // Calienta la sección mientras el usuario apunta o enfoca un enlace del menú.
    listen(this.root, 'pointerover', event => {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      const target = event.target.closest?.('[data-route]');
      if (target) this.prefetchRoute(target.dataset.route);
    });
    listen(this.root, 'pointerdown', event => {
      const target = event.target.closest?.('[data-route]');
      if (target) this.prefetchRoute(target.dataset.route);
    });
    listen(this.root, 'focusin', event => {
      const target = event.target.closest?.('[data-route]');
      if (target) this.prefetchRoute(target.dataset.route);
    });
    listen(this.systemThemeMedia, 'change', () => {
      if (this.state.settings.theme === 'system') this.applyTheme('system', { cache: !this._themePreferenceDirty });
    });
    listen(window, 'hashchange', () => {
      if (readPendingRecovery()) return;
      const route = this.routeFromHash();
      if (route && this.session.user) this.openRoute(route, false, { focus: true });
    });
    listen(window, 'online', () => {
      if (readPendingRecovery()) return;
      this.sessionPoller?.wake();
      this.notificationPoller?.wake();
      this.retryQueuedDraftSync?.().catch(() => {});
      if (this.state.editor) this.saveDraft(true).catch(() => {});
      this.syncPendingLocalDrafts().catch(() => {});
      showToast('Conexión restablecida. Se intentará sincronizar el borrador.', 'success');
    });
    listen(window, 'pagehide', () => this.flushDraftOnExit());
    listen(window, 'beforeunload', () => this.flushDraftOnExit());
    listen(document, 'click', event => {
      if (event.target instanceof Element && event.target.closest('#confirm-modal')) void this.onClick(event);
    });
    listen(document, 'visibilitychange', () => {
      if (document.hidden) { this.flushDraftOnExit(); return; }
      if (readPendingRecovery() || !this.session.user) return;
      this.sessionPoller?.wake();
      this.notificationPoller?.wake();
      this.syncPendingLocalDrafts().catch(() => {});
    });
    listen(window, 'focus', () => {
      if (readPendingRecovery() || !this.session.user || !navigator.onLine) return;
      this.sessionPoller?.wake();
      this.notificationPoller?.wake();
    });
    return true;
  }

  unbindEvents() {
    this._eventAbortController?.abort('app-events-unbound');
    this._eventAbortController = null;
    this.letterStampMutationObserver?.disconnect();
    this.letterStampMutationObserver = null;
    this.letterBodyImageMutationObserver?.disconnect();
    this.letterBodyImageMutationObserver = null;
    this.letterStampPreviewObserver?.disconnect();
    this.letterStampPreviewObserver = null;
    this._letterStampPreviewGeneration = (this._letterStampPreviewGeneration || 0) + 1;
    this.letterStampPreviewQueue = [];
    this.root?.querySelectorAll?.('.letter-stamp')?.forEach(node => {
      delete node.dataset.previewObserved;
      if (node.dataset.previewQueued === 'true') node.dataset.previewQueued = 'false';
      if (node.dataset.previewRequested === 'true' && !node.querySelector('img')) node.dataset.previewRequested = 'false';
    });
    this.root?.querySelectorAll?.('.letter-image-frame img[data-viewport-observed]')?.forEach(node => { delete node.dataset.viewportObserved; });
    this.letterBodyImageObserver?.disconnect();
    this.letterBodyImageObserver = null;
    this._letterStampAddedNodes?.clear();
    this._letterBodyAddedNodes?.clear();
    this._letterStampMutationQueued = false;
    this._letterBodyMutationQueued = false;
    return true;
  }

  syncResponsiveAccessibility() {
    const narrow = window.matchMedia?.('(max-width: 1024px)')?.matches ?? window.innerWidth <= 1024;
    const sidebar = this.root.querySelector('.sidebar');
    const main = this.root.querySelector('#main-content');
    const trigger = this.root.querySelector('.mobile-menu');
    const closeButton = this.root.querySelector('.mobile-nav-close');
    const hideSidebar = Boolean(narrow && !this.state.mobileNavOpen);
    const hideMain = Boolean(narrow && this.state.mobileNavOpen);

    // Si el tamaño de ventana cambia mientras el foco está en el panel que
    // pasará a inert, desplázalo antes a un control que seguirá disponible.
    const active = document.activeElement;
    if (hideSidebar && sidebar?.contains?.(active)) {
      trigger?.focus?.({ preventScroll: true });
    } else if (hideMain && main?.contains?.(active)) {
      closeButton?.focus?.({ preventScroll: true });
    } else if (!narrow && (active === trigger || active === closeButton)) {
      // Los controles del drawer dejan de mostrarse en escritorio: no dejes
      // el foco retenido en un botón que pasó a display:none.
      const activeNav = sidebar?.querySelector?.('.nav-link.active');
      if (activeNav) activeNav.focus?.({ preventScroll: true });
      else this.root.querySelector('#page-heading')?.focus?.({ preventScroll: true });
    }

    if (sidebar) {
      sidebar.toggleAttribute('inert', hideSidebar);
      if (narrow) sidebar.setAttribute('aria-hidden', String(hideSidebar));
      else sidebar.removeAttribute('aria-hidden');
    }
    if (main) {
      main.toggleAttribute('inert', hideMain);
      if (narrow) main.setAttribute('aria-hidden', String(hideMain));
      else main.removeAttribute('aria-hidden');
    }
    if (trigger) trigger.setAttribute('aria-expanded', String(Boolean(narrow && this.state.mobileNavOpen)));
  }

  async onSubmit(event) { return handleSubmit.call(this, event); }

  async onClick(event) { return handleClick.call(this, event); }

  async fallbackLetterStampImage(image, stamp) {
    let currentUrl;
    try { currentUrl = new URL(getPrivateMediaReadUrl(image.currentSrc || image.src)); } catch { currentUrl = null; }
    const isTransformed = isPrivateMediaTransformUrl(currentUrl?.href || '');
    const letterId = String(stamp.dataset.letterId || '');
    const path = String(stamp.dataset.imagePath || '');
    const validPath = /^letters\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i.test(path);

    if (isTransformed && stamp.dataset.originalFallbackTried !== 'true'
      && validPath && /^[0-9a-f-]{36}$/i.test(letterId)
      && typeof this.repository?.signLetterThumbnail === 'function') {
      stamp.dataset.originalFallbackTried = 'true';
      stamp.classList.add('is-loading');
      const owner = captureSessionSnapshot(this.session);
      const operation = this.operationRegistry?.begin(`media:stamp-fallback:${letterId}:${path}`);
      try {
        const result = await this.repository.signLetterThumbnail({ letterId, path, optimized: false }, { signal: operation?.signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        const safeSource = getPrivateMediaOriginalReadUrl(String(result?.signedUrl || ''));
        const url = safeSource ? new URL(safeSource) : null;
        if (url && image.isConnected && stamp.isConnected) {
          const key = `${letterId}:${path}`;
          this.letterStampPreviewCache ||= new Map();
          this.letterStampPreviewCache.set(key, { expiresAt: Date.now() + 50 * 60 * 1000, promise: Promise.resolve(url.href) });
          image.src = url.href;
          return;
        }
      } catch {
        // Una cancelación o cambio de identidad no debe tocar el DOM de la cuenta anterior.
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
      }
      finally { operation?.finish(); }
    }

    image.remove();
    stamp.classList.remove('has-image', 'is-loading', 'is-pending-source');
  }

  async hydrateLetterStampPreviews(addedNodes = null) {
    const selector = '.letter-stamp[data-letter-id][data-image-path]';
    const stampSet = new Set();
    if (Array.isArray(addedNodes)) {
      for (const node of addedNodes) {
        if (!node || node.nodeType !== 1) continue;
        if (node.matches?.(selector)) stampSet.add(node);
        for (const stamp of node.querySelectorAll?.(selector) || []) stampSet.add(stamp);
      }
    } else {
      for (const stamp of this.root?.querySelectorAll?.(selector) || []) stampSet.add(stamp);
    }
    const stamps = [...stampSet];
    if (!stamps.length || typeof this.repository?.signLetterImage !== 'function') return;
    const previewGeneration = this._letterStampPreviewGeneration || 0;
    this.letterStampPreviewCache ||= new Map();
    const pattern = /^letters\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i;

    const hydrateOne = async stamp => {
      if (!stamp.isConnected || stamp.dataset.previewRequested === 'true') return;
      if (stamp.querySelector('img')) return;
      const letterId = String(stamp.dataset.letterId || '');
      const path = String(stamp.dataset.imagePath || '');
      const match = path.match(pattern);
      const allowedBaseIds = [letterId, String(stamp.dataset.replyToLetterId || '')].filter(Boolean);
      const senderId = String(stamp.dataset.senderId || '');
      if (!match || !allowedBaseIds.includes(match[1]) || !/^[0-9a-f-]{36}$/i.test(letterId)
        || (senderId && match[2] !== senderId)) {
        stamp.classList.remove('has-image', 'is-loading', 'is-pending-source');
        stamp.querySelector('img')?.remove();
        return;
      }
      stamp.dataset.previewRequested = 'true';
      const key = `${letterId}:${path}`;
      let entry = this.letterStampPreviewCache.get(key);
      if (!entry || entry.expiresAt <= Date.now()) {
        const owner = captureSessionSnapshot(this.session);
        const operation = this.operationRegistry?.begin(`media:stamp:${key}`);
        entry = { expiresAt: Date.now() + 30_000, promise: null, operation };
        entry.promise = Promise.resolve().then(async () => {
          const payload = { letterId, path };
          const options = { signal: operation?.signal };
          let result;
          if (typeof this.repository.signLetterThumbnail === 'function') {
            try { result = await this.repository.signLetterThumbnail(payload, options); }
            catch (error) {
              if (operation?.signal.aborted) throw error;
              try { result = await this.repository.signLetterThumbnail({ ...payload, optimized: false }, options); }
              catch (fallbackError) {
                if (operation?.signal.aborted) throw fallbackError;
                result = await this.repository.signLetterImage(payload, options);
              }
            }
          } else result = await this.repository.signLetterImage(payload, options);
          if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return '';
          const safeSource = getPrivateMediaReadUrl(String(result?.signedUrl || ''));
          if (!safeSource) return '';
          entry.expiresAt = Date.now() + 50 * 60 * 1000;
          return safeSource;
        }).catch(() => '').finally(() => operation?.finish());
        this.letterStampPreviewCache.set(key, entry);
      }
      const source = await entry.promise;
      if (previewGeneration !== this._letterStampPreviewGeneration || !stamp.isConnected) return;
      if (!source) {
        stamp.dataset.previewRequested = 'false';
        stamp.classList.add('is-pending-source', 'is-loading');
        return;
      }
      const image = document.createElement('img');
      image.alt = '';
      image.width = 96;
      image.height = 96;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.fetchPriority = stamp.dataset.previewVisible === 'true' ? 'auto' : 'low';
      image.referrerPolicy = 'no-referrer';
      stamp.append(image);
      image.src = source;
    };

    // Los sellos se observan durante toda su vida: al salir del viewport se
    // libera el bitmap; al volver a entrar se consulta la caché con TTL y, si
    // la firma venció, se solicita una URL nueva en lugar de restaurar una URL antigua.
    if (typeof IntersectionObserver === 'function') {
      if (!this.letterStampPreviewObserver) {
        this.letterStampPreviewObserver = new IntersectionObserver(entries => {
          for (const entry of entries) {
            const stamp = entry.target;
            if (entry.isIntersecting) {
              stamp.dataset.previewVisible = 'true';
              if (stamp.dataset.previewQueued === 'true' || stamp.dataset.previewRequested === 'true') continue;
              stamp.dataset.previewQueued = 'true';
              this.letterStampPreviewQueue ||= [];
              this.letterStampPreviewQueue.push({ stamp, hydrate: hydrateOne });
              continue;
            }
            if (stamp.dataset.previewVisible !== 'true') continue;
            const image = stamp.querySelector('img');
            if (image) {
              image.remove();
            }
            stamp.dataset.previewRequested = 'false';
            stamp.dataset.previewQueued = 'false';
            stamp.classList.add('has-image', 'is-loading', 'is-pending-source');
          }
          void this.drainLetterStampPreviewQueue();
        }, { root: null, rootMargin: '420px 0px', threshold: 0.01 });
      }
      for (const stamp of stamps) {
        if (stamp.dataset.previewObserved === 'true') continue;
        stamp.dataset.previewObserved = 'true';
        this.letterStampPreviewObserver.observe(stamp);
      }
      if (!this.letterStampMutationObserver && this.root && typeof MutationObserver === 'function') {
        this.letterStampMutationObserver = new MutationObserver(records => {
          this._letterStampAddedNodes ||= new Set();
          for (const record of records) for (const node of record.addedNodes || []) this._letterStampAddedNodes.add(node);
          if (this._letterStampMutationQueued) return;
          this._letterStampMutationQueued = true;
          queueMicrotask(() => {
            this._letterStampMutationQueued = false;
            const nodes = [...this._letterStampAddedNodes];
            this._letterStampAddedNodes.clear();
            if (nodes.length) void this.hydrateLetterStampPreviews(nodes);
          });
        });
        this.letterStampMutationObserver.observe(this.root, { childList: true, subtree: true });
      }
      return;
    }

    // Compatibilidad con navegadores sin IntersectionObserver: carga diferida
    // por lotes pequeños para no bloquear la apertura del apartado.
    this.letterStampPreviewQueue ||= [];
    for (const stamp of stamps) {
      if (stamp.dataset.previewQueued === 'true' || stamp.dataset.previewRequested === 'true') continue;
      stamp.dataset.previewQueued = 'true';
      this.letterStampPreviewQueue.push({ stamp, hydrate: hydrateOne });
    }
    void this.drainLetterStampPreviewQueue();
  }

  observeLetterBodyImages() {
    if (!this.root || typeof IntersectionObserver !== 'function') return;
    if (!this.letterBodyImageObserver) {
      this.letterBodyImageObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const image = entry.target;
          if (!entry.isIntersecting) continue;

          // Promueve la carga diferida cuando la imagen se acerca al viewport,
          // pero conserva el src una vez cargado. Descargarlo al salir de pantalla
          // hacía que el marco alternara entre el tamaño real y el placeholder;
          // el cambio de altura provocaba saltos durante la lectura en móviles.
          if (!image.complete && image.loading === 'lazy') image.loading = 'eager';
          this.letterBodyImageObserver.unobserve(image);
        }
      }, { root: null, rootMargin: '120px 0px', threshold: 0.01 });
    }
    const observeNewImages = (addedNodes = null) => {
      const selector = '.letter-image-frame img[data-image-path]';
      const images = new Set();
      if (Array.isArray(addedNodes)) {
        for (const node of addedNodes) {
          if (!node || node.nodeType !== 1) continue;
          if (node.matches?.(selector)) images.add(node);
          for (const image of node.querySelectorAll?.(selector) || []) images.add(image);
        }
      } else {
        for (const image of this.root.querySelectorAll(selector)) images.add(image);
      }
      for (const image of images) {
        if (image.dataset.viewportObserved === 'true') continue;
        image.dataset.viewportObserved = 'true';
        this.letterBodyImageObserver.observe(image);
      }
    };
    observeNewImages();
    if (!this.letterBodyImageMutationObserver) {
      this.letterBodyImageMutationObserver = new MutationObserver(records => {
        this._letterBodyAddedNodes ||= new Set();
        for (const record of records) for (const node of record.addedNodes || []) this._letterBodyAddedNodes.add(node);
        if (this._letterBodyMutationQueued) return;
        this._letterBodyMutationQueued = true;
        queueMicrotask(() => {
          this._letterBodyMutationQueued = false;
          const nodes = [...this._letterBodyAddedNodes];
          this._letterBodyAddedNodes.clear();
          if (nodes.length) observeNewImages(nodes);
        });
      });
      this.letterBodyImageMutationObserver.observe(this.root, { childList: true, subtree: true });
    }
  }

  async drainLetterStampPreviewQueue() {
    if (this._drainingLetterStampPreviewQueue) return;
    const previewGeneration = this._letterStampPreviewGeneration || 0;
    this._drainingLetterStampPreviewQueue = true;
    try {
      this.letterStampPreviewQueue ||= [];
      while (this.letterStampPreviewQueue.length) {
        const batch = this.letterStampPreviewQueue.splice(0, 12);
        // Una sola llamada firma varias miniaturas cercanas al viewport. Se
        // conservan las validaciones por carta y el fallback individual anterior.
        if (typeof this.repository?.signLetterThumbnails === 'function') {
          const pattern = /^letters\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i;
          const requests = [];
          for (const task of batch) {
            const stamp = task.stamp;
            if (!stamp?.isConnected || stamp.dataset.previewRequested === 'true' || stamp.querySelector('img')) continue;
            const letterId = String(stamp.dataset.letterId || '');
            const path = String(stamp.dataset.imagePath || '');
            const match = path.match(pattern);
            const allowedBaseIds = [letterId, String(stamp.dataset.replyToLetterId || '')].filter(Boolean);
            const senderId = String(stamp.dataset.senderId || '');
            if (!match || !allowedBaseIds.includes(match[1]) || (senderId && match[2] !== senderId)) continue;
            const key = `${letterId}:${path}`;
            const cached = this.letterStampPreviewCache?.get(key);
            if (!cached || cached.expiresAt <= Date.now()) requests.push({ letterId, path, key });
          }
          if (requests.length) {
            const owner = captureSessionSnapshot(this.session);
            const operation = this.operationRegistry?.begin('media:stamp-batch');
            try {
              const result = await this.repository.signLetterThumbnails(
                requests.map(({ letterId, path }) => ({ letterId, path })),
                { signal: operation?.signal }
              );
              if (previewGeneration !== this._letterStampPreviewGeneration
                || !isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
              const byKey = new Map((Array.isArray(result?.items) ? result.items : []).map(item => [`${item.letterId}:${item.path}`, String(item.signedUrl || '')]));
              for (const request of requests) {
                const source = byKey.get(request.key) || '';
                const safeSource = getPrivateMediaReadUrl(source);
                if (safeSource) this.letterStampPreviewCache.set(request.key, { expiresAt: Date.now() + 50 * 60 * 1000, promise: Promise.resolve(safeSource) });
              }
            } catch { /* El fallback por tarjeta mantiene la compatibilidad con errores o despliegues antiguos. */ }
            finally { operation?.finish(); }
          }
        }
        if (previewGeneration !== this._letterStampPreviewGeneration) break;
        await Promise.all(batch.map(async task => {
          try { await task.hydrate(task.stamp); }
          finally { if (task.stamp?.dataset) task.stamp.dataset.previewQueued = 'false'; }
        }));
      }
    } finally {
      this._drainingLetterStampPreviewQueue = false;
      if (this.letterStampPreviewQueue?.length) queueMicrotask(() => { void this.drainLetterStampPreviewQueue(); });
    }
  }



}
