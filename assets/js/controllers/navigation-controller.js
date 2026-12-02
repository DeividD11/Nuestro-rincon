import { showToast } from '../utils/dom.js';
import { putLocalDraft } from '../services/local-drafts.js';

export class NavigationController {
    routeFromHash() {
      const match = location.hash.match(/^#\/?([a-z-]+)/i);
      return match?.[1] || null;
    }

    focusPageHeading() {
      const heading = this.root?.querySelector?.('#page-heading');
      if (!heading || typeof heading.focus !== 'function') return false;
      try { heading.focus({ preventScroll: true }); } catch { heading.focus(); }
      return true;
    }

    rememberCurrentPage(route = this.state.route) {
      if (!route) return;
      const letterId = route === 'letter' ? String(this.state.selectedLetter?.letter?.id || '') : '';
      const editor = route === 'write' && this.state.editor
        ? { ...this.state.editor, ...(this.readEditorFromDom?.() || {}) } : null;
      const entry = { route, letterId, search: String(this.state.search || ''), scrollY: window.scrollY || window.pageYOffset || 0,
        editor, localDraftKey: route === 'write' ? this.localDraftKey : null };
      this.navigationHistory ||= [];
      const last = this.navigationHistory.at(-1);
      if (last?.route === entry.route && last?.letterId === entry.letterId) return;
      this.navigationHistory.push(entry);
      if (this.navigationHistory.length > 40) this.navigationHistory.shift();
    }

    async navigateBack(fallbackRoute = null) {
      const entry = this.navigationHistory?.pop?.() || null;
      if (entry?.route === 'letter' && entry.letterId) {
        await this.openLetter(entry.letterId, true, this.letterSummary(entry.letterId), { skipHistory: true });
      } else if (entry?.route === 'write' && entry.editor) {
        this.state.search = entry.search || '';
        this.localDraftKey = entry.localDraftKey || this.localDraftKeyFor('new');
        this.state.editor = { ...entry.editor, saving: false };
        this.state.route = 'write';
        this.state.routeLoading = false;
        this.state.routeError = null;
        history.replaceState(null, '', '#/write');
        this.render();
        this.focusPageHeading?.();
      } else {
        const route = entry?.route || fallbackRoute || this.previousListRoute || 'home';
        if (!entry) this.state.search = '';
        else this.state.search = entry.search || '';
        await this.openRoute(route, true, { focus: true, skipHistory: true, preserveSearch: Boolean(entry) });
      }
      if (entry?.scrollY >= 0) {
        await new Promise(resolve => requestAnimationFrame(() => resolve()));
        window.scrollTo({ top: entry.scrollY, behavior: 'auto' });
      }
    }

    async openRoute(route, updateHash = true, options = {}) {
      const shouldFocus = options?.focus === true;
      const focusHeading = () => {
        if (shouldFocus && this.state.route === route) this.focusPageHeading();
      };
      const previousRoute = this.state.route;
      const startNewComposition = route === 'write' && options?.newComposition === true;
      if (previousRoute && previousRoute !== route && !options?.skipHistory) this.rememberCurrentPage(previousRoute);
      if (previousRoute === 'settings' && route !== 'settings') this.discardThemePreview?.();
      // La búsqueda se restaura solo al regresar mediante la pila de navegación.
      window.clearTimeout(this.searchTimer);
      this.searchRequestId = (this.searchRequestId || 0) + 1;
      if (!options?.preserveSearch) this.state.search = '';
      const allowed = new Set(['home','inbox','sent','write','drafts','favorites','archive','trash','letter','notifications','settings']);
      if (!allowed.has(route) || route === 'letter') route = 'home';
  
      // La copia local ya se actualiza en cada pulsación. Al cambiar de sección,
      // no esperamos la red: persistimos la última instantánea y sincronizamos en segundo plano.
      if (this.state.route === 'write' && this.state.editor
        && (route !== 'write' || startNewComposition)) {
        window.clearTimeout(this.autosaveTimer);
        const snapshot = { ...this.state.editor, ...this.readEditorFromDom() };
        const storageKey = this.localDraftKey || this.localDraftKeyFor(snapshot.letterId ? `letter:${snapshot.letterId}` : 'new');
        // Representa inmediatamente el borrador recién abandonado. La lista no
        // espera a IndexedDB ni a la creación remota para volver a mostrarlo.
        if (route === 'drafts' && !snapshot.editingSent && !snapshot.parentLetterId && (snapshot.letterId || this.hasDraftBody(snapshot.body))) {
          this.state.localDraftPreview = {
            ...snapshot, id: snapshot.letterId || `local:${snapshot.creationRequestId}`,
            localDraftKey: storageKey, status: 'draft', localOnly: !snapshot.letterId,
            updated_at: snapshot.savedAt || new Date().toISOString(),
            created_at: snapshot.savedAt || new Date().toISOString()
          };
        }
        this.state.editor = null;
        this.localDraftKey = this.localDraftKeyFor(`new:${crypto.randomUUID()}`);
        // Las respuestas aún no enviadas son borradores locales del hilo; no
        // deben enviarse al endpoint de borradores de cartas independientes.
        if (snapshot.editingSent && snapshot.letterId) {
          putLocalDraft({ key: storageKey, ...snapshot, editingSent: true, localOnly: true, pendingSync: false, savedAt: snapshot.savedAt || new Date().toISOString() }).catch(() => {});
        } else if (snapshot.parentLetterId && this.hasDraftBody(snapshot.body)) {
          const replySnapshot = { ...snapshot, key: storageKey, saved: true, saving: false, localOnly: true, pendingSync: false, savedAt: snapshot.savedAt || new Date().toISOString() };
          const pendingReplyPersist = putLocalDraft(replySnapshot).then(() => this.loadLocalReplyDrafts?.());
          this._pendingLocalDraftPersists ||= new Set();
          this._pendingLocalDraftPersists.add(pendingReplyPersist);
          pendingReplyPersist.then(() => {
            if (this.state.route === 'drafts') this.renderListResultsOnly();
          }).catch(() => {}).finally(() => this._pendingLocalDraftPersists.delete(pendingReplyPersist));
        } else if (snapshot.letterId || this.hasDraftBody(snapshot.body)) {
          if (route === 'drafts' && !snapshot.parentLetterId) {
            this.state.localDraftPreview = {
              ...snapshot, id: snapshot.letterId || `local:${snapshot.creationRequestId}`,
              localDraftKey: storageKey, status: 'draft', localOnly: !snapshot.letterId,
              updated_at: snapshot.savedAt || new Date().toISOString(),
              created_at: snapshot.savedAt || new Date().toISOString()
            };
          }
          const needsRemoteSync = !snapshot.letterId
            || snapshot.localOnly === true
            || snapshot.pendingSync === true
            || snapshot.saved === false;
          if (needsRemoteSync) this.queueDraftSync(snapshot, storageKey);
        } else {
          this.clearEmptyNewDraft(storageKey).catch(() => {});
        }
      } else if (startNewComposition) {
        // El enlace de navegación «Escribir carta» siempre inicia una carta nueva,
        // incluso si se vuelve a pulsar mientras el editor ya está abierto.
        // Usa una clave distinta para que la hidratación no recupere el borrador
        // anterior que acabamos de dejar a salvo en IndexedDB.
        window.clearTimeout(this.autosaveTimer);
        this.state.editor = null;
        this.localDraftKey = this.localDraftKeyFor(`new:${crypto.randomUUID()}`);
      }
  
      let editorHydration = null;
      if (route === 'write' && !this.state.editor) {
        if (!this.localDraftKey) this.localDraftKey = this.localDraftKeyFor('new');
        const draftKey = this.localDraftKey;
        const emergency = this.readEmergencyDraft(draftKey);
        const initialEditor = {
          letterId: null,
          creationRequestId: crypto.randomUUID(),
          title: '',
          body: '',
          revision: 1,
          parentLetterId: null,
          saving: false,
          saved: false,
          pendingSync: false
        };
        this.state.editor = emergency
          ? { ...initialEditor, ...emergency, creationRequestId: emergency.creationRequestId || initialEditor.creationRequestId }
          : initialEditor;
        editorHydration = { key: draftKey, identity: this.state.editor.creationRequestId };
      }
  
      if (route !== 'letter' && route !== 'write' && route !== 'notifications' && route !== 'settings') this.previousListRoute = route;
      if (previousRoute !== route && ['inbox','sent','drafts','favorites','archive','trash'].includes(route)) {
        // No mostrar ni un frame de la lista anterior mientras llega el nuevo buzón.
        this.state.letters = [];
        this.state.pagination = { cursor: null, loadedCount: 0, limit: 40, hasMore: false, loading: false };
      }
      this.state.route = route;
      if (route === 'drafts') {
        this.loadLocalReplyDrafts?.().then(() => { if (this.state.route === 'drafts') this.renderListResultsOnly(); }).catch(() => {});
      } else {
        this.state.localReplyDrafts = [];
      }
      this.state.routeError = null;
      this.state.routeNotice = null;
      this.state.mobileNavOpen = false;
      if (updateHash && location.hash !== `#/${route}`) history.replaceState(null, '', `#/${route}`);
  
      if (route === 'write') {
        this.state.routeLoading = false;
        this.render();
        focusHeading();
        if (editorHydration) this.hydrateEditorFromLocal(editorHydration.key, editorHydration.identity).catch(() => {});
        if (this.state.editor?.pendingSync || this.state.editor?.localOnly) {
          this.saveDraft(true).catch(() => {});
        }
        return;
      }
  
      const cacheKey = this.routeCacheKey(route);
      const cached = this.routeCache.get(cacheKey);
      const requestId = ++this.routeRequestId;
      const hasVisited = this.seenRoutes.has(route);
      this.seenRoutes.add(route);
  
      // Primero se muestra la última vista disponible. La red actualiza después
      // sin vaciar la página ni volver a mostrar placeholders al navegar.
      if (cached && Date.now() - cached.at <= this.routeCacheTtl) {
        this.applyRouteData(route, cached.data);
        this.state.routeError = null;
        this.state.routeLoading = false;
        this.render();
        focusHeading();
        return;
      }
  
      const prefetched = this.routePrefetches.get(cacheKey);
      if (prefetched) {
        this.state.routeLoading = !hasVisited || (['inbox','sent','drafts','favorites','archive','trash'].includes(route) && !this.state.letters.length);
        this.render();
        await prefetched;
        if (requestId !== this.routeRequestId || this.state.route !== route) return;
        const ready = this.routeCache.get(cacheKey);
        if (ready) {
          this.applyRouteData(route, ready.data);
          this.state.routeError = null;
          this.state.routeLoading = false;
          this.render();
          focusHeading();
          return;
        }
      }
  
      this.state.routeLoading = !hasVisited || (['inbox','sent','drafts','favorites','archive','trash'].includes(route) && !this.state.letters.length);
      // En rutas ya visitadas conservamos el contenido anterior mientras llega la
      // consulta nueva. Así no parpadea una lista vacía ni reaparece el placeholder.
      this.render();
      await this.refreshRouteData(route, cacheKey, requestId, hasVisited);
      focusHeading();
    }

    routeCacheKey(route) {
      const accountId = this.session?.user?.id || 'guest';
      return `${route}:${accountId}`;
    }

    uniqueLetters(items = [], folder = this.state?.route) {
      const seen = new Set();
      const unique = items.filter(item => {
        const id = item?.id == null ? '' : String(item.id);
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (folder !== 'drafts') return unique;

      // Las copias creadas por una misma ráfaga de autosincronización se
      // presentan como una sola creación. Se conserva el registro actualizado
      // y se adjuntan los IDs para que Descartar retire todas las copias.
      const signatures = new Map();
      for (const item of unique) {
        if (item?.status !== 'draft' || item?.reply_to_letter_id) continue;
        const title = String(item.title || '').normalize('NFC').trim();
        const body = String(item.body || '').normalize('NFC').replace(/\s+/g, ' ').trim();
        if (!body) continue;
        const signature = `${String(item.sender_id || '')}\u0000${title}\u0000${body}`;
        if (!signatures.has(signature)) signatures.set(signature, []);
        signatures.get(signature).push(item);
      }

      const replaced = new Set();
      const grouped = [];
      const burstWindowMs = 30 * 60 * 1000;
      for (const candidates of signatures.values()) {
        if (candidates.length < 2) continue;
        const chronological = [...candidates].sort((a, b) =>
          new Date(a.created_at || a.updated_at || 0).getTime() - new Date(b.created_at || b.updated_at || 0).getTime());
        let cluster = [];
        let clusterStart = 0;
        const flush = () => {
          if (cluster.length < 2) { cluster = []; return; }
          const ids = cluster.map(entry => String(entry.id));
          const representative = [...cluster].sort((a, b) => {
            const timeDelta = new Date(b.updated_at || b.created_at || 0).getTime()
              - new Date(a.updated_at || a.created_at || 0).getTime();
            return timeDelta || String(b.id).localeCompare(String(a.id));
          })[0];
          grouped.push({ ...representative, duplicateDraftCount: ids.length, duplicateLetterIds: ids });
          ids.forEach(id => replaced.add(id));
          cluster = [];
        };
        for (const candidate of chronological) {
          const at = new Date(candidate.created_at || candidate.updated_at || 0).getTime();
          if (cluster.length && at - clusterStart > burstWindowMs) flush();
          if (!cluster.length) clusterStart = at;
          cluster.push(candidate);
        }
        flush();
      }
      if (!replaced.size) return unique;
      const result = [...unique.filter(item => !replaced.has(String(item.id))), ...grouped];
      return result.sort((a, b) => new Date(b.updated_at || b.sent_at || b.created_at || 0).getTime()
        - new Date(a.updated_at || a.sent_at || a.created_at || 0).getTime());
    }

    letterSummary(letterId) {
      const id = String(letterId || '');
      return this.uniqueLetters([
        ...(this.state.letters || []),
        ...(this.state.dashboard?.recent || []),
        ...(this.state.selectedLetter?.thread || []),
        ...(this.state.selectedLetter?.letter ? [this.state.selectedLetter.letter] : [])
      ], null).find(item => String(item.id) === id) || null;
    }

    prefetchRoute(route) {
      if (!route || route === 'write' || route === 'letter' || route === 'settings' && !this.session.user) return;
      const allowed = new Set(['home','inbox','sent','drafts','favorites','archive','trash','notifications','settings']);
      if (!allowed.has(route)) return;
      const key = this.routeCacheKey(route);
      const cached = this.routeCache.get(key);
      if (cached && Date.now() - cached.at <= this.routeCacheTtl) return;
      if (this.routePrefetches.has(key)) return;
      const cacheVersion = this.routeCacheVersion;
      const task = this.fetchRouteData(route)
        .then(data => {
          if (cacheVersion !== this.routeCacheVersion) return;
          this.routeCache.set(key, { data, at: Date.now() });
          if (this.routeCache.size > 30) this.routeCache.delete(this.routeCache.keys().next().value);
        })
        .catch(() => {})
        .finally(() => this.routePrefetches.delete(key));
      this.routePrefetches.set(key, task);
    }

    invalidateRouteCache() {
      // Conserva los datos para que la navegación siga siendo inmediata; marca
      // las vistas como caducadas y las sincroniza de nuevo al abrirlas.
      this.routeCacheVersion++;
      for (const [key, entry] of this.routeCache.entries()) {
        this.routeCache.set(key, { ...entry, at: 0 });
      }
      this.routePrefetches.clear();
    }

    async fetchRouteData(route) {
      if (route === 'home') {
        const [dashboard, notifications] = await Promise.all([
          this.repository.dashboard(),
          this.repository.notifications().catch(() => ({ items: this.state.notifications }))
        ]);
        return { dashboard, notifications };
      }
      if (['inbox','sent','drafts','favorites','archive','trash'].includes(route)) {
        return { letters: await this.repository.list(route, this.state.search, null, 40) };
      }
      if (route === 'notifications') return { notifications: await this.repository.notifications(null, 30) };
      if (route === 'settings') {
        const themePreferenceVersion = this._themePreferenceVersion || 0;
        const [settings, sessions, invitation] = await Promise.all([
          this.repository.settings(), this.repository.sessions(), this.session.api.auth('invitation:status')
        ]);
        return { settings, sessions, invitation, themePreferenceVersion };
      }
      return {};
    }

    applyRouteData(route, data) {
      if (route === 'home') {
        this.state.dashboard = data.dashboard || this.state.dashboard;
        this.state.notifications = this.applyPendingNotificationReadStates?.(data.notifications?.items || []) || data.notifications?.items || this.state.notifications;
        this.state.notificationPagination = {
          cursor: data.notifications?.nextCursor || null,
          loadedCount: Number(data.notifications?.loaded ?? data.notifications?.items?.length ?? 0),
          limit: data.notifications?.limit || 30,
          hasMore: Boolean(data.notifications?.hasMore), loading: false
        };
      } else if (['inbox','sent','drafts','favorites','archive','trash'].includes(route)) {
        this.state.letters = this.uniqueLetters(data.letters?.items || [], route);
        if (route === 'drafts' && this.state.localDraftPreview?.letterId
          && this.state.letters.some(item => String(item.id) === String(this.state.localDraftPreview.letterId))) {
          this.state.localDraftPreview = null;
        }
        this.state.pagination = {
          cursor: data.letters?.nextCursor || null,
          loadedCount: Number(data.letters?.loaded ?? data.letters?.items?.length ?? 0),
          limit: data.letters?.limit || 40,
          hasMore: Boolean(data.letters?.hasMore), loading: false
        };
      } else if (route === 'notifications') {
        this.state.notifications = this.applyPendingNotificationReadStates?.(data.notifications?.items || []) || data.notifications?.items || [];
        this.state.notificationPagination = {
          cursor: data.notifications?.nextCursor || null,
          loadedCount: Number(data.notifications?.loaded ?? data.notifications?.items?.length ?? 0),
          limit: data.notifications?.limit || 30,
          hasMore: Boolean(data.notifications?.hasMore), loading: false
        };
      } else if (route === 'settings') {
        const localTheme = this.state.settings.theme;
        const themeChangedSinceFetch = Number.isFinite(data.themePreferenceVersion)
          && data.themePreferenceVersion !== (this._themePreferenceVersion || 0);
        const savedTheme = ['light', 'dark', 'system'].includes(data.settings?.settings?.theme)
          ? data.settings.settings.theme : (this.readCachedTheme?.() || 'system');
        this._savedThemePreference = savedTheme;
        this.state.settings = {
          ...this.state.settings,
          ...(data.settings?.settings || {}),
          ...(this._themePreferenceDirty || themeChangedSinceFetch ? { theme: localTheme } : { theme: savedTheme })
        };
        const previousProfile = this.state.profile || { avatarUrl: null, avatarPath: null };
        const incomingProfile = data.settings?.profile || previousProfile;
        const sameAvatarPath = Boolean(previousProfile.avatarPath)
          && String(previousProfile.avatarPath) === String(incomingProfile.avatarPath || '');
        const previousAvatarExpiry = Date.parse(previousProfile.avatarUrlExpiresAt || '');
        const previousAvatarUrlFresh = Number.isFinite(previousAvatarExpiry) && previousAvatarExpiry > Date.now() + 60_000;
        const canReuseAvatarImage = sameAvatarPath
          && (Boolean(previousProfile.previewUrl) || (previousAvatarUrlFresh && this.view?.avatarNodeCache?.hasSidebarImage?.(previousProfile)));
        this.state.profile = sameAvatarPath
          ? {
              ...incomingProfile,
              // No renovar una imagen que ya está cargando o decodificada; si
              // el nodo desapareció o falló, aceptar la nueva URL firmada.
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
        this.state.sessions = data.sessions?.sessions || [];
        this.state.invitation = {
          ...(data.invitation || {}),
          // El código recién generado vive solo en memoria; la API de estado nunca lo devuelve.
          revealedCode: this.state.invitation?.revealedCode || ''
        };
        this.cacheTheme(savedTheme);
        this.applyTheme(this.state.settings.theme, { cache: !this._themePreferenceDirty && !themeChangedSinceFetch });
      }
    }

    async refreshRouteData(route, cacheKey, requestId, background) {
      const cacheVersion = this.routeCacheVersion;
      try {
        const data = await this.fetchRouteData(route);
        if (cacheVersion !== this.routeCacheVersion) return;
        this.routeCache.set(cacheKey, { data, at: Date.now() });
        if (this.routeCache.size > 30) this.routeCache.delete(this.routeCache.keys().next().value);
        if (requestId !== this.routeRequestId || this.state.route !== route) return;
        this.applyRouteData(route, data);
        this.state.routeError = null;
        this.state.routeNotice = null;
        this.state.routeLoading = false;
        this.render();
      } catch (error) {
        if (requestId !== this.routeRequestId || this.state.route !== route) return;
        this.state.routeLoading = false;
        if (error.status === 401) { this.forceLogout(); return; }
        if (background) {
          this.state.routeNotice = 'No pudimos actualizar esta sección. Se conserva la última copia disponible.';
        } else {
          this.state.routeError = error.message || 'No se pudo cargar esta sección.';
        }
        this.render();
      }
    }

    render() {
      this.state.user = this.session.user;
      this.state.pendingLetterActions = this.pendingLetterActions;
      this.view.renderShell(this.state);
      this.syncResponsiveAccessibility?.();
      this.observePaginationSentinel();
      this.hydrateLetterStampPreviews?.();
    }

    renderListResultsOnly() {
      const listRoutes = new Set(['inbox', 'sent', 'drafts', 'favorites', 'archive', 'trash']);
      if (!listRoutes.has(this.state.route)) return false;
      const container = this.root.querySelector('#letter-list-results');
      if (!container || typeof this.view.renderListResults !== 'function') return false;
      container.innerHTML = this.view.renderListResults(this.state);
      container.classList.remove('is-searching');
      container.setAttribute('aria-busy', 'false');
      this.observePaginationSentinel();
      this.hydrateLetterStampPreviews?.();
      return true;
    }

    renderCurrentRoute() {
      this.state.user = this.session.user;
      this.state.pendingLetterActions = this.pendingLetterActions;
      if (this.state.route === 'letter' && this.view.renderLetterDetail(this.state)) {
        this.observePaginationSentinel();
        this.hydrateLetterStampPreviews?.();
        return;
      }
      this.view.renderShell(this.state);
      this.syncResponsiveAccessibility?.();
      this.observePaginationSentinel();
      this.hydrateLetterStampPreviews?.();
    }

    observePaginationSentinel() {
      this.paginationObserver?.disconnect?.();
      this.paginationObserver = null;
      if (typeof IntersectionObserver !== 'function') return;
      const sentinel = this.root.querySelector('[data-pagination-sentinel]');
      if (!sentinel) return;
      this.paginationObserver = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        if (this.state.route === 'notifications') this.loadMoreNotifications().catch(() => {});
        else if (['inbox','sent','drafts','favorites','archive','trash'].includes(this.state.route)) this.loadMoreLetters().catch(() => {});
        else if (this.state.route === 'letter') this.loadOlderThread().catch(() => {});
      }, { root: null, rootMargin: '420px 0px' });
      this.paginationObserver.observe(sentinel);
    }

    async loadMoreLetters() {
      const route = this.state.route;
      const pagination = this.state.pagination;
      if (!['inbox','sent','drafts','favorites','archive','trash'].includes(route)
        || !pagination?.hasMore || pagination.loading || !pagination.cursor) return;
      const userId = this.session?.user?.id;
      const search = this.state.search;
      const cursor = pagination.cursor;
      this.state.pagination = { ...pagination, loading: true };
      this.renderListResultsOnly();
      try {
        const page = await this.repository.list(route, search, cursor, pagination.limit || 40);
        if (this.state.route !== route || this.session?.user?.id !== userId || this.state.search !== search) return;
        const priorCount = Number(pagination.loadedCount || this.state.letters.length);
        this.state.letters = this.uniqueLetters([...(this.state.letters || []), ...(page.items || [])], route);
        this.state.pagination = {
          cursor: page.nextCursor || null,
          loadedCount: priorCount + (page.items || []).length,
          limit: page.limit || pagination.limit || 40,
          hasMore: Boolean(page.hasMore), loading: false
        };
        this.renderListResultsOnly();
      } catch (error) {
        this.state.pagination = { ...pagination, loading: false };
        this.renderListResultsOnly();
        showToast(error.message || 'No se pudieron cargar más cartas.', 'error');
      }
    }

    async loadMoreNotifications() {
      const pagination = this.state.notificationPagination;
      if (this.state.route !== 'notifications' || !pagination?.hasMore || pagination.loading || !pagination.cursor) return;
      const userId = this.session?.user?.id;
      const cursor = pagination.cursor;
      this.state.notificationPagination = { ...pagination, loading: true };
      this.renderCurrentRoute();
      try {
        const page = await this.repository.notifications(cursor, pagination.limit || 30);
        if (this.state.route !== 'notifications' || this.session?.user?.id !== userId) return;
        const merged = [...(this.state.notifications || []), ...(page.items || [])];
        this.state.notifications = [...new Map(merged.filter(item => item?.id).map(item => [String(item.id), item])).values()];
        this.state.notificationPagination = {
          cursor: page.nextCursor || null,
          loadedCount: Number(pagination.loadedCount || 0) + (page.items || []).length,
          limit: page.limit || pagination.limit || 30,
          hasMore: Boolean(page.hasMore), loading: false
        };
        const scrollY = window.scrollY;
        this.renderCurrentRoute();
        window.scrollTo(0, scrollY);
      } catch (error) {
        this.state.notificationPagination = { ...pagination, loading: false };
        this.renderCurrentRoute();
        showToast(error.message || 'No se pudieron cargar más notificaciones.', 'error');
      }
    }

    async loadOlderThread() {
      const bundle = this.state.selectedLetter;
      if (this.state.route !== 'letter' || !bundle?.threadHasMore || bundle.threadLoading) return;
      const userId = this.session?.user?.id;
      const letterId = String(bundle.letter?.id || '');
      const nextCursor = bundle.threadNextCursor || null;
      this.state.selectedLetter = { ...bundle, threadLoading: true };
      this.renderCurrentRoute();
      try {
        const page = await this.repository.get(letterId, nextCursor, 40);
        if (this.state.route !== 'letter' || this.session?.user?.id !== userId
          || String(this.state.selectedLetter?.letter?.id || '') !== letterId) return;
        const previousThread = this.state.selectedLetter.thread || [];
        const previousIds = new Set(previousThread.map(item => String(item.id)));
        const newlyLoadedOlderCount = (page.thread || []).filter(item => item?.id && !previousIds.has(String(item.id))).length;
        const thread = [...new Map([...previousThread, ...(page.thread || [])]
          .filter(item => item?.id).map(item => [String(item.id), item])).values()]
          .sort((a, b) => new Date(String(a.sent_at || a.created_at)).getTime()
            - new Date(String(b.sent_at || b.created_at)).getTime() || String(a.id).localeCompare(String(b.id)));
        this.state.selectedLetter = {
          ...this.state.selectedLetter, thread,
          threadHasMore: Boolean(page.threadHasMore), threadNextCursor: page.threadNextCursor || null,
          threadLoadedOlderCount: Math.min(thread.length, Number(bundle.threadLoadedOlderCount || 0) + newlyLoadedOlderCount),
          threadLoading: false
        };
        this.cacheLetterThread(this.state.selectedLetter);
        this.renderCurrentRoute();
      } catch (error) {
        this.state.selectedLetter = { ...bundle, threadLoading: false };
        this.renderCurrentRoute();
        showToast(error.message || 'No se pudieron cargar cartas anteriores.', 'error');
      }
    }
}
