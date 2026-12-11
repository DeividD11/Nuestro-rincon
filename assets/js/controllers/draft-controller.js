import { putLocalDraft, getLocalDraft, deleteLocalDraft, deleteLocalDraftStrict, deleteLocalDraftsStrict, getLocalDraftsForUserStrict } from '../services/local-drafts.js';
import { plainTextFromHtml, sanitizeRichHtml, showToast, beginActionToast, showTextInputDialog } from '../utils/dom.js';
import { readPendingRecovery } from '../services/recovery-handoff.js';
import { uploadPrivateMedia } from '../services/private-media-upload.js';
import { syncDraftSnapshot } from '../services/draft-sync-service.js';
import { moveDraftsToTrashInBatches } from '../services/draft-bulk-actions-service.js';
import { hasDraftBody, clearEmptyNewDraft, emergencyDraftStorageKey, persistEmergencyDraft, readEmergencyDraft, restoreEmergencyDraft, hydrateEditorFromLocal, flushDraftOnExit, persistLocalDraft } from '../services/draft-persistence-service.js';
import { waitForLocalDraftWrites } from '../services/local-drafts.js';
import { captureSessionSnapshot, isCurrentSession } from '../utils/session-context.js';

const DRAFT_SYNC_MIN_SPACING_MS = 8000;

export class DraftController {
    hasDraftBody(body) { return hasDraftBody(this, body); }

    async loadLocalReplyDrafts() {
      const owner = captureSessionSnapshot(this.session);
      const userId = owner?.userId;
      if (!userId) { this.state.localReplyDrafts = []; return []; }
      let drafts;
      try {
        drafts = await getLocalDraftsForUserStrict(userId);
      } catch (error) {
        if (!isCurrentSession(this.session, owner)) return [];
        // La lista remota continúa disponible; informar el fallo evita
        // presentar la ausencia de IndexedDB como si no hubiera respuestas locales.
        showToast('No se pudieron recuperar las respuestas guardadas en este dispositivo. No se han eliminado.', 'error');
        this.state.localReplyDrafts = [];
        return [];
      }
      if (!isCurrentSession(this.session, owner)) return [];
      const replies = drafts.filter(item => item?.parentLetterId && item.editingSent !== true && this.hasDraftBody(item.body))
        .map(item => ({
          ...item,
          id: `local:reply:${item.creationRequestId || item.key}`,
          localDraftKey: item.key,
          status: 'draft',
          isReplyDraft: true,
          localOnly: true,
          pendingSync: false,
          title: item.title || 'Respuesta sin título',
          updated_at: item.savedAt || item.updated_at || item.created_at || new Date().toISOString(),
          created_at: item.created_at || item.savedAt || new Date().toISOString()
        }));
      this.state.localReplyDrafts = replies;
      return replies;
    }

    async clearEmptyNewDraft(storageKey) { return clearEmptyNewDraft(this, storageKey); }

    onInput(event) {
      if (event.target.id === 'letter-search') {
        this.state.search = String(event.target.value || '').slice(0, 120);
        window.clearTimeout(this.searchTimer);
        const requestId = this.searchRequestId = (this.searchRequestId || 0) + 1;
        const route = this.state.route;
        const results = this.root.querySelector('#letter-list-results');
        const status = this.root.querySelector('#letter-search-status');
        if (results) {
          results.classList.add('is-searching');
          results.setAttribute('aria-busy', 'true');
        }
        if (status) status.textContent = this.state.search.trim() ? 'Buscando…' : '';
        const query = this.state.search;
        this.searchTimer = window.setTimeout(() => {
          this.runLetterSearch(route, query, requestId).catch(error => {
            if (requestId !== this.searchRequestId || this.state.route !== route) return;
            const currentResults = this.root.querySelector('#letter-list-results');
            currentResults?.classList.remove('is-searching');
            currentResults?.setAttribute('aria-busy', 'false');
            const currentStatus = this.root.querySelector('#letter-search-status');
            if (currentStatus) currentStatus.textContent = error.message || 'No se pudo completar la búsqueda.';
          });
        }, 170);
        return;
      }
      if (event.target.id === 'editor-title' || event.target.id === 'letter-editor') {
        this.editorInputVersion++;
        const editor = this.readEditorFromDom();
        this.state.editor = { ...this.state.editor, ...editor, inputVersion: this.editorInputVersion, savedAt: new Date().toISOString(), saving: true, saved: false };
        if (this.state.editor.editingSent) {
          const editKey = this.localDraftKey || this.localDraftKeyFor(`edit-sent:${this.state.editor.letterId}`);
          this.updateSaveStatus('Cambios sin guardar');
          window.clearTimeout(this.autosaveTimer);
          putLocalDraft({ key: editKey, ...this.state.editor, editingSent: true, localOnly: true, pendingSync: false })
            .catch(() => this.updateSaveStatus('No se pudo guardar la copia local temporal.'));
          return;
        }
        const hasBody = this.hasDraftBody(editor.body);
        const canPersist = Boolean(this.state.editor.letterId || hasBody);
        const status = this.root.querySelector('#save-status');
        if (status) status.textContent = canPersist ? 'Guardando…' : 'Escribe el contenido de la carta para crear un borrador.';
        window.clearTimeout(this.autosaveTimer);
        if (!canPersist) {
          const emptyKey = this.localDraftKey || this.localDraftKeyFor('new');
          this.clearEmptyNewDraft(emptyKey).catch(() => {});
          return;
        }
        this.persistEmergencyDraft(this.state.editor);
        // IndexedDB conserva una instantánea por pulsación; la escritura remota
        // sí se agrupa para no abrir una petición por cada tecla.
        this.persistLocalDraft().catch(() => {});
        this.autosaveTimer = window.setTimeout(() => {
          this.autosaveTimer = null;
          this.saveDraft(true, { autosave: true }).catch(() => {});
        }, 3200);
      }
    }

    async runLetterSearch(route, query, requestId) {
      const listRoutes = new Set(['inbox', 'sent', 'drafts', 'favorites', 'archive', 'trash']);
      if (!listRoutes.has(route) || this.state.route !== route || requestId !== this.searchRequestId) return;
      const result = await this.repository.list(route, query, null, 40);
      if (requestId !== this.searchRequestId || this.state.route !== route || this.state.search !== query) return;
      this.state.letters = this.uniqueLetters(result?.items || [], route);
      if (route === 'drafts' && this.state.localDraftPreview?.letterId
        && this.state.letters.some(item => String(item.id) === String(this.state.localDraftPreview.letterId))) {
        this.state.localDraftPreview = null;
      }
      this.state.pagination = {
        cursor: result?.nextCursor || null,
        loadedCount: Number(result?.loaded ?? result?.items?.length ?? 0),
        limit: result?.limit || 40,
        hasMore: Boolean(result?.hasMore), loading: false
      };
      this.renderListResultsOnly();
      const status = this.root.querySelector('#letter-search-status');
      if (status) status.textContent = query.trim() ? 'Resultados actualizados' : '';
    }

    readEditorFromDom() {
      const title = this.root.querySelector('#editor-title')?.value ?? this.state.editor?.title ?? '';
      const body = sanitizeRichHtml(this.root.querySelector('#letter-editor')?.innerHTML ?? this.state.editor?.body ?? '');
      return { title, body };
    }

    emergencyDraftStorageKey() { return emergencyDraftStorageKey(this); }

    persistEmergencyDraft(snapshot = null) { return persistEmergencyDraft(this, snapshot); }

    readEmergencyDraft(expectedKey = null) { return readEmergencyDraft(this, expectedKey); }

    async restoreEmergencyDraft() { return restoreEmergencyDraft(this); }

    async hydrateEditorFromLocal(storageKey, identity) { return hydrateEditorFromLocal(this, storageKey, identity); }

    flushDraftOnExit() { return flushDraftOnExit(this); }

    async persistLocalDraft() { return persistLocalDraft(this); }

    async addLetterImage(file) {
      if (!file || !this.state.editor) return;
      const owner = captureSessionSnapshot(this.session);
      if (!owner) return;
      const operation = this.operationRegistry?.begin(`draft:image-upload:${crypto.randomUUID()}`);
      const signal = operation?.signal;
      const editor = this.state.editor;
      if (!navigator.onLine) throw new Error('Conéctate a internet para adjuntar una imagen. Tu texto seguirá guardado localmente.');
      const editorNode = this.root.querySelector('#letter-editor');
      if (!editorNode) return;
      const current = this.readEditorFromDom();
      // Una imagen privada cuenta como contenido; la carta puede estar compuesta solo por imágenes.
      const existingCount = editorNode.querySelectorAll('img[data-image-path]').length;
      if (existingCount >= 6) throw new Error('Cada carta admite hasta seis imágenes.');

      // La descripción se solicita con el mismo diálogo accesible del proyecto.
      // Un valor vacío conserva alt="" para imágenes decorativas; Cancelar
      // interrumpe solo este adjunto y no altera el texto del borrador.
      const requestedAlt = await showTextInputDialog({
        title: 'Describe esta imagen',
        message: 'Describe brevemente esta imagen para quien utilice un lector de pantalla. Deja el campo vacío si es decorativa.',
        label: 'Descripción alternativa (opcional)',
        placeholder: 'Describe lo que aparece en la imagen…',
        maxLength: 300,
        confirmLabel: 'Continuar',
        cancelLabel: 'Cancelar',
        icon: '✎'
      });
      if (requestedAlt === null || !isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) { operation?.finish(); return; }
      const imageAlt = String(requestedAlt || '').replace(/\s+/g, ' ').trim().slice(0, 300);

      const feedback = beginActionToast('Preparando y subiendo la imagen…');
      let insertedImage = null;
      const selectionAtStart = window.getSelection();
      const savedRange = this._letterImageInsertionRange || (selectionAtStart?.rangeCount && editorNode.contains(selectionAtStart.getRangeAt(0).commonAncestorContainer)
        ? selectionAtStart.getRangeAt(0).cloneRange() : null);
      let insertionRange = savedRange && editorNode.contains(savedRange.commonAncestorContainer) ? savedRange.cloneRange() : null;
      if (!insertionRange) {
        insertionRange = document.createRange();
        insertionRange.selectNodeContents(editorNode);
        insertionRange.collapse(false);
      } else {
        // Si había texto seleccionado, insertar al final de la selección sin
        // borrarlo; un fallo de red no debe destruir contenido del usuario.
        insertionRange.collapse(false);
      }

      // El placeholder aparece inmediatamente, antes de comprimir o subir el
      // archivo. Es transitorio y sanitizeRichHtml lo excluye de los borradores.
      const placeholder = document.createElement('div');
      placeholder.className = 'letter-image-frame letter-image-upload-placeholder is-loading';
      placeholder.setAttribute('data-letter-image-uploading', 'true');
      placeholder.setAttribute('contenteditable', 'false');
      placeholder.setAttribute('role', 'status');
      const placeholderContent = document.createElement('span');
      placeholderContent.className = 'letter-image-placeholder';
      placeholderContent.setAttribute('aria-hidden', 'true');
      placeholderContent.innerHTML = '<span class="letter-image-placeholder-icon">▧</span><span class="letter-image-placeholder-label">Cargando imagen…</span>';
      placeholder.append(placeholderContent);
      insertionRange.insertNode(placeholder);

      const caretParagraph = document.createElement('p');
      caretParagraph.append(document.createElement('br'));
      placeholder.after(caretParagraph);
      const caretRange = document.createRange();
      caretRange.setStart(caretParagraph, 0);
      caretRange.collapse(true);
      this._letterImageInsertionRange = caretRange.cloneRange();
      selectionAtStart?.removeAllRanges();
      selectionAtStart?.addRange(caretRange);

      try {
        if (!editor.parentLetterId && !editor.letterId) {
          feedback.update('Guardando el borrador antes de adjuntar la imagen…');
          await this.saveDraft(true, { allowEmptyForMedia: true, manual: true });
          if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
          if (!this.state.editor?.letterId) throw new Error('No se pudo preparar el borrador en el servidor. Conservamos la copia local; vuelve a intentarlo.');
        }
        feedback.update('Comprimiendo y optimizando la imagen…');
        const { prepareImageFile, getPreparedImageDimensions } = await import('../services/image-processing.js');
        const processed = await prepareImageFile(file, { maxDimension: 1600, maxBytes: 3 * 1024 * 1024 });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        const dimensions = getPreparedImageDimensions(processed);
        const target = this.state.editor || editor;
        feedback.update('Preparando una carga privada y segura…');
        const media = await this.repository.prepareMediaUpload({
          kind: 'letter-image', letterId: target.letterId || null,
          parentLetterId: target.parentLetterId || null,
          mimeType: processed.type, fileSize: processed.size
        }, { signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        feedback.update('Subiendo la imagen a tu espacio privado…');
        await uploadPrivateMedia(media.uploadUrl, processed, { signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        feedback.update('La imagen ya se subió. Preparando su vista previa…');
        const signed = await this.repository.signLetterImage({
          letterId: target.letterId || null, parentLetterId: target.parentLetterId || null, path: media.path
        }, { signal });
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
        if (!editorNode.isConnected || !placeholder.isConnected) {
          feedback.dismiss();
          return;
        }

        const image = document.createElement('img');
        insertedImage = image;
        image.alt = imageAlt;
        if (dimensions?.width && dimensions?.height) {
          image.width = dimensions.width;
          image.height = dimensions.height;
        }
        image.dataset.imagePath = media.path;
        image.className = 'letter-editor-image is-loading';
        image.loading = 'eager';
        image.decoding = 'async';
        placeholder.replaceWith(image);
        editorNode.focus({ preventScroll: true });
        // Garantiza un párrafo editable después de la imagen, incluso cuando
        // esta es el primer contenido de la carta y el editor estaba vacío.
        let nextParagraph = image.nextElementSibling;
        if (!nextParagraph || nextParagraph.tagName !== 'P' || !editorNode.contains(nextParagraph)) {
          nextParagraph = document.createElement('p');
          image.after(nextParagraph);
        }
        if (!nextParagraph.childNodes.length) nextParagraph.append(document.createElement('br'));
        const nextRange = document.createRange();
        nextRange.setStart(nextParagraph, 0);
        nextRange.collapse(true);
        const currentSelection = window.getSelection();
        currentSelection?.removeAllRanges();
        currentSelection?.addRange(nextRange);
        this._letterImageInsertionRange = nextRange.cloneRange();
        // Asignar src después de insertar el nodo permite que los listeners
        // delegados reciban load/error y retiren el estado de carga correctamente.
        feedback.update('Casi listo: cargando y verificando la imagen…');
        image.src = signed.signedUrl;
        try {
          if (typeof image.decode === 'function') await image.decode();
          else if (!image.complete) await new Promise((resolve, reject) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', () => reject(new Error('No se pudo cargar la vista previa de la imagen.')), { once: true });
          });
          if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) return;
          if (image.naturalWidth === 0) throw new Error('No se pudo cargar la vista previa de la imagen.');
          image.classList.remove('is-loading', 'is-error');
          this.onInput({ target: editorNode });
          feedback.success('La imagen se subió y ya está visible en la carta.');
        } catch {
          image.classList.remove('is-loading');
          image.classList.add('is-error');
          this.onInput({ target: editorNode });
          feedback.error('La imagen se subió, pero no se pudo mostrar su vista previa. Puedes volver a abrir la carta para reintentar la carga.');
        }
      } catch (error) {
        if (!isCurrentSession(this.session, owner) || operation && !operation.isCurrent()) {
          placeholder.remove();
          feedback.dismiss();
          return;
        }
        placeholder.remove();
        if (caretParagraph.isConnected && editorNode.contains(caretParagraph)) {
          const nextRange = document.createRange();
          nextRange.setStart(caretParagraph, 0);
          nextRange.collapse(true);
          this._letterImageInsertionRange = nextRange;
        } else {
          this._letterImageInsertionRange = null;
        }
        if (insertedImage && !insertedImage.isConnected) this.onInput({ target: editorNode });
        feedback.error(error.message || 'No se pudo insertar la imagen en la carta.');
        error.actionFeedbackShown = true;
        throw error;
      } finally { operation?.finish(); }
    }

    async saveDraft(silent = false, options = {}) {
      if (!this.state.editor) return null;
      const current = this.readEditorFromDom();
      const editor = { ...this.state.editor, ...current };
      if (plainTextFromHtml(editor.body).length > 100000) throw new Error('La carta supera el límite de 100.000 caracteres.');
      const storageKey = this.localDraftKey || this.localDraftKeyFor(editor.letterId ? `letter:${editor.letterId}` : 'new');
      const allowEmptyForMedia = options.allowEmptyForMedia === true;
      if (!editor.letterId && !this.hasDraftBody(editor.body) && !allowEmptyForMedia) {
        await this.clearEmptyNewDraft(storageKey);
        this.state.editor = { ...editor, saving: false, saved: false, pendingSync: false, localOnly: false };
        this.updateSaveStatus('Escribe texto o adjunta una imagen para guardar el borrador.');
        if (!silent) showToast('Escribe algo o adjunta una imagen antes de guardar el borrador.', 'info');
        return { status: 'empty' };
      }
      if (editor.parentLetterId && !this.hasDraftBody(editor.body) && !allowEmptyForMedia) {
        await this.clearEmptyNewDraft(storageKey);
        this.state.editor = { ...editor, saving: false, saved: false, pendingSync: false, localOnly: false };
        this.updateSaveStatus('Añade texto o una imagen a tu respuesta antes de guardarla.');
        if (!silent) showToast('Añade texto o una imagen antes de guardar tu respuesta.', 'info');
        return { status: 'empty' };
      }
      if (editor.letterId && this.discardedDraftIds.has(editor.letterId)) {
        await this.clearLocalDraftForLetter(editor.letterId, this.localDraftKey);
        return { status: 'discarded' };
      }
      const feedback = silent ? null : beginActionToast('Guardando el borrador…');
      const snapshot = { ...editor, inputVersion: this.editorInputVersion, savedAt: new Date().toISOString(), saving: true, saved: false, pendingSync: true, localOnly: true };
      this.state.editor = snapshot;
      this.persistEmergencyDraft(snapshot);
      try {
        await putLocalDraft({ key: storageKey, ...snapshot });
      } catch (error) {
        feedback?.error('No se pudo guardar la copia local del borrador.');
        if (feedback) error.actionFeedbackShown = true;
        throw error;
      }
  
      const title = editor.title.trim() || 'Sin título';
      if (editor.parentLetterId) {
        this.state.editor = { ...editor, title, saving: false, saved: true, localOnly: true, pendingSync: false };
        try { await putLocalDraft({ key: storageKey, ...this.state.editor }); }
        catch (error) { feedback?.error('No se pudo guardar la respuesta en este dispositivo.'); if (feedback) error.actionFeedbackShown = true; throw error; }
        this.updateSaveStatus('Respuesta guardada en este dispositivo');
        feedback?.success('La respuesta quedó guardada en este dispositivo. Se enviará al confirmar.');
        return { status: 'local' };
      }
      if (!navigator.onLine) {
        this.state.editor = { ...editor, saving: false, saved: true, localOnly: true, pendingSync: true };
        this.updateSaveStatus('Sin conexión · copia local conservada');
        feedback?.info('La copia quedó guardada en este dispositivo y se sincronizará cuando vuelva la conexión.');
        return { status: 'local' };
      }
  
      try {
        const result = await this.enqueueDraftSync({ ...snapshot, title }, storageKey, { ...options, manual: options.manual === true || !silent });
        if (result?.status === 'discarded') {
          this.updateSaveStatus('Este borrador está en la papelera. Recupéralo antes de seguir editándolo.');
          feedback?.info('El borrador está en la papelera y no se pudo guardar.');
        } else if (result?.status === 'saved' || result?.status === 'created') {
          this.updateSaveStatus('Guardado en la nube');
          feedback?.success('El borrador se guardó y sincronizó correctamente.');
        } else if (result?.status === 'conflict') {
          this.updateSaveStatus('Hay cambios nuevos en el servidor; conserva esta copia local antes de continuar.');
          feedback?.error('Hay un conflicto de edición. Tu copia local permanece intacta.');
        } else if (result?.status === 'local' && (result.rateLimited || result.deferred)) {
          const currentMatches = Boolean(this.state.editor && (
            (editor.creationRequestId && this.state.editor.creationRequestId === editor.creationRequestId) ||
            (editor.letterId && this.state.editor.letterId === editor.letterId) ||
            (!editor.creationRequestId && !editor.letterId && this.localDraftKey === storageKey)
          ));
          const latest = currentMatches
            ? { ...this.state.editor, ...this.readEditorFromDom(), saving: false, saved: true, localOnly: true, pendingSync: true }
            : { ...snapshot, saving: false, saved: true, localOnly: true, pendingSync: true };
          if (currentMatches) this.state.editor = latest;
          await putLocalDraft({ key: storageKey, ...latest });
          if (currentMatches) {
            this.persistEmergencyDraft(latest);
            if (this.state.route === 'write') this.updateSaveStatus(result.rateLimited ? 'Copia local segura · sincronización programada' : 'Copia local segura · sincronización pendiente');
          }
          if (!silent && result.rateLimited) {
            const seconds = Math.max(1, Math.ceil(Number(result.retryAfterSeconds) || 5));
            feedback?.info(`El servidor está limitando temporalmente los guardados. La copia local sigue segura y se reintentará en ${seconds} s.`);
          } else if (!silent) {
            feedback?.info('La copia quedó guardada en este dispositivo. La sincronización se realizará en breve.');
          }
          return { ...result, status: 'local', pendingSync: true };
        }
        return result;
      } catch (error) {
        if (editor.letterId && this.discardedDraftIds.has(editor.letterId)) {
          await this.clearLocalDraftForLetter(editor.letterId, storageKey);
          return { status: 'discarded' };
        }
        const latest = this.state.editor?.creationRequestId === editor.creationRequestId || this.state.editor?.letterId === editor.letterId
          ? { ...this.state.editor, ...this.readEditorFromDom() }
          : editor;
        this.state.editor = { ...latest, saving: false, saved: true, localOnly: true, pendingSync: true };
        await putLocalDraft({ key: storageKey, ...this.state.editor });
        this.persistEmergencyDraft(this.state.editor);
        this.updateSaveStatus('No se pudo sincronizar · copia local conservada');
        feedback?.error('No se pudo sincronizar el borrador. La copia local permanece guardada.');
        if (feedback) error.actionFeedbackShown = true;
        if (error.status === 401) this.forceLogout();
        throw error;
      }
    }

    draftSyncQueueKey() {
      // La identidad del borrador cambia de `new` a `letter:<id>` al crearse.
      // Un único carril por cuenta evita que ambas claves guarden a la vez con
      // la misma revisión y provoquen conflictos artificiales.
      return this.localDraftKeyFor('__draft-sync__');
    }

    enqueueDraftSync(snapshot, storageKey, options = {}) {
      if (this._bulkDiscardingDrafts) return Promise.resolve({ status: 'bulk_discarding' });
      // Los buffers de edición de cartas enviadas se guardan solo en IndexedDB;
      // nunca deben entrar al endpoint de creación/sincronización de borradores.
      if (snapshot?.editingSent === true) return Promise.resolve({ status: 'local', localOnly: true });
      const userId = String(this.session?.user?.id || '');
      if (!userId || typeof storageKey !== 'string' || !storageKey.startsWith(`${userId}:`)) return Promise.resolve({ status: 'discarded' });
      if (this.discardedLocalDraftKeys?.has(storageKey)) return Promise.resolve({ status: 'discarded' });
      const letterId = snapshot?.letterId;
      if (letterId && this.discardedDraftIds.has(letterId)) {
        return this.clearLocalDraftForLetter(letterId, storageKey).then(() => ({ status: 'discarded' }));
      }
      const queueKey = this.draftSyncQueueKey();
      return this.draftSyncQueue.enqueue(queueKey, async () => {
        if (this.discardedLocalDraftKeys?.has(storageKey)) return { status: 'discarded' };
        const now = Date.now();
        const cooldownRemaining = Math.max(0, Number(this.draftSyncNotBefore || 0) - now);
        if (cooldownRemaining > 0) {
          const retryAfterSeconds = Math.max(1, Math.ceil(cooldownRemaining / 1000));
          this.pendingDraftSyncRetryKeys ||= new Set();
          this.pendingDraftSyncRetryKeys.add(storageKey);
          this.armDraftSyncRetryTimer();
          return { status: 'local', rateLimited: true, retryAfterSeconds };
        }
        const spacingRemaining = Math.max(0, DRAFT_SYNC_MIN_SPACING_MS - (now - Number(this.lastDraftSyncStartedAt || 0)));
        if (spacingRemaining > 0 && options.manual !== true) {
          this.scheduleDraftSyncRetry(storageKey, Math.ceil(spacingRemaining / 1000));
          return { status: 'local', deferred: true, retryAfterSeconds: Math.max(1, Math.ceil(spacingRemaining / 1000)) };
        }
        this.lastDraftSyncStartedAt = now;
        try {
          return await this.syncDraftSnapshot(snapshot, storageKey, options);
        } catch (error) {
          if (error?.status === 429 || error?.code === 'RATE_LIMITED') {
            const retryAfterSeconds = Math.min(3600, Math.max(1, Number(error.retryAfterSeconds) || 30));
            this.scheduleDraftSyncRetry(storageKey, retryAfterSeconds);
            return { status: 'local', rateLimited: true, retryAfterSeconds };
          }
          throw error;
        }
      });
    }

    scheduleDraftSyncRetry(storageKey, retryAfterSeconds = 5) {
      const userId = String(this.session?.user?.id || '');
      if (!userId || typeof storageKey !== 'string' || !storageKey.startsWith(`${userId}:`)) return;
      this.pendingDraftSyncRetryKeys ||= new Set();
      this.pendingDraftSyncRetryKeys.add(storageKey);
      const seconds = Math.min(3600, Math.max(1, Number(retryAfterSeconds) || 5));
      const candidate = Date.now() + seconds * 1000 + 350;
      this.draftSyncNotBefore = Math.max(Number(this.draftSyncNotBefore || 0), candidate);
      this.armDraftSyncRetryTimer();
    }

    armDraftSyncRetryTimer() {
      if (this._bulkDiscardingDrafts) return;
      if (!this.pendingDraftSyncRetryKeys?.size || !navigator.onLine || !this.session?.user?.id) return;
      window.clearTimeout(this.draftSyncRetryTimer);
      const delay = Math.max(250, Number(this.draftSyncNotBefore || 0) - Date.now());
      this.draftSyncRetryTimer = window.setTimeout(() => {
        this.draftSyncRetryTimer = null;
        this.retryQueuedDraftSync().catch(() => {});
      }, delay);
    }

    async retryQueuedDraftSync() {
      if (this._bulkDiscardingDrafts) return;
      if (!this.pendingDraftSyncRetryKeys?.size || !navigator.onLine || !this.session?.user?.id) return;
      const now = Date.now();
      if (now < Number(this.draftSyncNotBefore || 0)) {
        this.armDraftSyncRetryTimer();
        return;
      }
      const storageKey = this.pendingDraftSyncRetryKeys.values().next().value;
      if (!storageKey) return;
      this.pendingDraftSyncRetryKeys.delete(storageKey);
      const activePrefix = `${this.session.user.id}:`;
      if (!String(storageKey).startsWith(activePrefix)) {
        for (const key of [...this.pendingDraftSyncRetryKeys]) {
          if (!String(key).startsWith(activePrefix)) this.pendingDraftSyncRetryKeys.delete(key);
        }
        if (this.pendingDraftSyncRetryKeys.size) this.scheduleDraftSyncRetry(this.pendingDraftSyncRetryKeys.values().next().value, 1);
        return;
      }
      const local = await getLocalDraft(storageKey);
      if (local && !this.discardedLocalDraftKeys?.has(storageKey)
        && !local.parentLetterId && (local.letterId || this.hasDraftBody(local.body))) {
        try {
          await this.enqueueDraftSync(local, storageKey, { retry: true });
        } catch (error) {
          if (error?.status === 401) this.forceLogout();
          else this.scheduleDraftSyncRetry(storageKey, 20);
        }
      }
      if (this.pendingDraftSyncRetryKeys.size) {
        const spacingRemaining = Math.max(1, DRAFT_SYNC_MIN_SPACING_MS - (Date.now() - Number(this.lastDraftSyncStartedAt || 0)));
        this.scheduleDraftSyncRetry(this.pendingDraftSyncRetryKeys.values().next().value, Math.ceil(spacingRemaining / 1000));
      }
    }

    async clearLocalDraftForLetter(letterId, storageKey = null) {
      const canonicalKey = this.localDraftKeyFor(`letter:${letterId}`);
      const keys = new Set([canonicalKey, storageKey].filter(Boolean));
      for (const [source, target] of this.draftIdentity.entries()) {
        if (source === canonicalKey || target === canonicalKey || source === storageKey || target === storageKey) keys.add(source);
      }
      for (const key of keys) this.pendingDraftSyncRetryKeys?.delete(key);
      if (!this.pendingDraftSyncRetryKeys?.size) {
        window.clearTimeout(this.draftSyncRetryTimer);
        this.draftSyncRetryTimer = null;
        this.draftSyncNotBefore = 0;
      }
      await Promise.all([...keys].map(key => deleteLocalDraft(key)));
      for (const [source, target] of this.draftIdentity.entries()) {
        if (keys.has(source) || keys.has(target)) this.draftIdentity.delete(source);
      }
      const emergency = this.readEmergencyDraft();
      if (emergency && (emergency.letterId === letterId || keys.has(emergency.key))) {
        try { localStorage.removeItem(this.emergencyDraftStorageKey()); } catch {}
      }
      if (this.localDraftKey && keys.has(this.localDraftKey)) this.localDraftKey = this.localDraftKeyFor('new');
      if (String(this.state.localDraftPreview?.letterId || '') === String(letterId)) this.state.localDraftPreview = null;
      this.state.localReplyDrafts = (this.state.localReplyDrafts || []).filter(item => String(item.letterId || '') !== String(letterId));
      if (this.state.editor?.letterId === letterId) {
        this.state.editor = null;
        if (this.state.route === 'write') {
          this.state.route = 'drafts';
          history.replaceState(null, '', '#/drafts');
          this.render();
        }
      }
    }

    async discardLocalDraft(storageKey = '', letterId = '') {
      const owner = captureSessionSnapshot(this.session);
      const userId = String(owner?.userId || '');
      const key = String(storageKey || '');
      if (!userId || !key.startsWith(`${userId}:`)) throw new Error('No se pudo verificar la identidad del borrador local.');
      const localDrafts = await getLocalDraftsForUserStrict(userId);
      if (!isCurrentSession(this.session, owner)) throw new Error('SESSION_CONTEXT_CHANGED');
      const local = localDrafts.find(item => item.key === key) || null;
      const preview = this.state.localDraftPreview?.localDraftKey === key ? this.state.localDraftPreview : null;
      const localReply = (this.state.localReplyDrafts || []).find(item => item.localDraftKey === key) || null;
      const draft = local || preview || localReply;
      if (!draft || draft.editingSent === true) throw new Error('No encontramos un borrador descartable. Actualiza la lista e inténtalo de nuevo.');

      const remoteId = String(letterId || draft.letterId || '');
      if (/^[0-9a-f-]{36}$/i.test(remoteId)) {
        // Pausa nuevas sincronizaciones antes de retirar el registro remoto.
        // El servidor confirma el descarte antes de eliminar su copia local.
        this.discardedLocalDraftKeys ||= new Set();
        this.discardedLocalDraftKeys.add(key);
        let remoteDiscardConfirmed = false;
        try {
          await this.draftSyncQueue.enqueue(this.draftSyncQueueKey(), () => Promise.resolve());
          const result = await this.discardLetter(remoteId, true);
          if (!isCurrentSession(this.session, owner)) throw new Error('SESSION_CONTEXT_CHANGED');
          remoteDiscardConfirmed = true;
          await deleteLocalDraftStrict(key);
          if (!isCurrentSession(this.session, owner)) throw new Error('SESSION_CONTEXT_CHANGED');
          this.pendingDraftSyncRetryKeys?.delete(key);
          if (!this.pendingDraftSyncRetryKeys?.size) { window.clearTimeout(this.draftSyncRetryTimer); this.draftSyncRetryTimer = null; this.draftSyncNotBefore = 0; }
          const emergency = this.readEmergencyDraft();
          if (emergency?.key === key) {
            try { localStorage.removeItem(this.emergencyDraftStorageKey()); } catch { /* La copia principal ya se retiró. */ }
          }
          this.state.localDraftPreview = this.state.localDraftPreview?.localDraftKey === key ? null : this.state.localDraftPreview;
          this.state.localReplyDrafts = (this.state.localReplyDrafts || []).filter(item => item.localDraftKey !== key);
          this.invalidateRouteCache();
          this.renderListResultsOnly();
          return result;
        } catch (error) {
          // Si la API no confirmó el retiro, el borrador sigue sincronizable.
          // Si el backend sí lo confirmó pero IndexedDB falló, conservar la marca
          // evita que el contenido vuelva a crearse mientras el usuario reintenta.
          if (!remoteDiscardConfirmed) this.discardedLocalDraftKeys.delete(key);
          throw error;
        }
      }

      // Marca la clave antes de borrar IndexedDB para impedir que una tarea de
      // sincronización que ya estaba en cola vuelva a crear el borrador remoto.
      this.discardedLocalDraftKeys ||= new Set();
      this.discardedLocalDraftKeys.add(key);
      const feedback = beginActionToast('Descartando el borrador guardado en este dispositivo…');
      try {
        await this.draftSyncQueue.enqueue(this.draftSyncQueueKey(), () => Promise.resolve());
        await deleteLocalDraftStrict(key);
        this.pendingDraftSyncRetryKeys?.delete(key);
        if (!this.pendingDraftSyncRetryKeys?.size) { window.clearTimeout(this.draftSyncRetryTimer); this.draftSyncRetryTimer = null; this.draftSyncNotBefore = 0; }
        const emergency = this.readEmergencyDraft();
        if (emergency?.key === key) {
          try { localStorage.removeItem(this.emergencyDraftStorageKey()); } catch { /* La copia principal ya se retiró. */ }
        }
        const wasActiveEditorDraft = this.localDraftKey === key;
        if (wasActiveEditorDraft) this.localDraftKey = this.localDraftKeyFor(`new:${crypto.randomUUID()}`);
        if (this.state.localDraftPreview?.localDraftKey === key) this.state.localDraftPreview = null;
        this.state.localReplyDrafts = (this.state.localReplyDrafts || []).filter(item => item.localDraftKey !== key);
        if (wasActiveEditorDraft && this.state.editor) this.state.editor = null;
        this.invalidateRouteCache();
        this.renderListResultsOnly();
        feedback.success('El borrador local se descartó correctamente.');
        return { status: 'discarded_local' };
      } catch (error) {
        this.discardedLocalDraftKeys.delete(key);
        feedback.error(error.message || 'No se pudo descartar el borrador local.');
        error.actionFeedbackShown = true;
        throw error;
      }
    }

    async deleteAllTrash() {
      if (this._bulkPurgingTrash) return { status: 'already_running' };
      if (!navigator.onLine) throw new Error('Conéctate a internet para vaciar la Papelera de forma segura. No se ha eliminado nada.');
      const userId = String(this.session?.user?.id || '');
      if (!userId) throw new Error('No hay una sesión activa para vaciar la Papelera.');
      if (this.pendingLetterActions?.size) throw new Error('Hay otra operación de correspondencia en curso. Espera a que termine y vuelve a intentarlo.');

      this._bulkPurgingTrash = true;
      this.state.trashBulkActionPending = true;
      this.renderCurrentRoute();
      const feedback = beginActionToast('Preparando la eliminación de los elementos de la Papelera…');
      const completedIds = new Set();
      const pendingIds = new Set();
      const failedIds = new Set();
      const pendingActionIds = new Set();
      let cursor = null;
      let pages = 0;
      let hasMore = true;
      try {
        // Se toma una instantánea paginada de la Papelera del usuario. No se
        // consulta Borradores y nunca se mueven cartas de otras carpetas aquí.
        const trashById = new Map();
        while (hasMore) {
          if (pages++ >= 100) throw new Error('La Papelera contiene demasiados elementos para procesarlos en una sola operación. No se ha iniciado la eliminación.');
          const page = await this.repository.list('trash', '', cursor, 100);
          if (!page || !Array.isArray(page.items)) throw new Error('No se pudo leer la Papelera completa. No se ha eliminado ningún elemento.');
          for (const item of page.items) {
            const id = String(item?.id || '');
            if (!id || item.isInTrash !== true) continue;
            // El ID es la clave idempotente: las tarjetas duplicadas o los
            // límites de páginas no provocarán una segunda purga.
            if (!trashById.has(id)) trashById.set(id, item);
          }
          hasMore = page.hasMore === true;
          cursor = page.nextCursor || null;
          if (hasMore && !cursor) throw new Error('La paginación de la Papelera no devolvió un cursor válido. No se ha iniciado la eliminación.');
        }

        const items = [...trashById.values()];
        if (!items.length) {
          feedback.info('La Papelera ya está vacía.');
          await this.openRoute('trash', false, { focus: false, skipHistory: true, preserveSearch: true });
          return { status: 'empty' };
        }

        // Si alguien ya había confirmado la eliminación de un mensaje
        // compartido, permanece pendiente sin volver a contabilizarlo.
        const toProcess = items.filter(item => !item.purgeConfirmedAt);
        for (const item of items) {
          if (item.purgeConfirmedAt) pendingIds.add(String(item.id));
        }
        for (const item of toProcess) {
          const id = String(item.id);
          this.pendingLetterActions?.add(id);
          pendingActionIds.add(id);
        }
        if (toProcess.length) this.renderCurrentRoute();

        const ids = toProcess.map(item => String(item.id));
        const batches = [];
        for (let index = 0; index < ids.length; index += 100) batches.push(ids.slice(index, index + 100));
        for (const batch of batches) {
          feedback.update(`Eliminando un lote de ${batch.length} elementos…`);
          try {
            const response = await this.repository.purgeMany(batch);
            const outcomes = Array.isArray(response?.items) ? response.items : [];
            const outcomeById = new Map(outcomes.map(item => [String(item.letterId || ''), item]));
            for (const id of batch) {
              const result = outcomeById.get(id);
              if (['purged', 'already_purged'].includes(String(result?.status))) {
                completedIds.add(id);
                this.state.letters = (this.state.letters || []).filter(row => String(row.id) !== id);
              } else if (['pending_other_participant', 'already_confirmed_waiting'].includes(String(result?.status))) {
                pendingIds.add(id);
                this.patchLetterState?.(id, { purgeConfirmedAt: result?.confirmedAt || new Date().toISOString() });
              } else {
                failedIds.add(id);
                if (result?.code) console.error('No se pudo confirmar la purga de un elemento de Papelera', result.code);
              }
            }
          } catch (error) {
            for (const id of batch) failedIds.add(id);
            console.error('No se pudo procesar un lote de Papelera', error?.code || error?.message || 'unknown');
          }
        }

        this.invalidateRouteCache();
        const pendingCount = pendingIds.size;
        const failedCount = failedIds.size;
        const successCount = completedIds.size;
        await this.openRoute('trash', false, { focus: false, skipHistory: true, preserveSearch: true });

        if (failedCount) {
          feedback.error(`Se eliminaron ${successCount} elementos. ${pendingCount} cartas compartidas esperan la confirmación de la otra persona y ${failedCount} no se pudieron procesar; siguen en la Papelera.`);
          return { status: 'partial', deleted: successCount, pending: pendingCount, failed: failedCount };
        }
        if (pendingCount) {
          feedback.info(`Se eliminaron ${successCount} creaciones tuyas. ${pendingCount} cartas o respuestas compartidas esperan la confirmación de la otra persona para borrar también su contenido.` , { duration: 7000 });
          return { status: 'confirmation_pending', deleted: successCount, pending: pendingCount, failed: 0 };
        }
        feedback.success(`La Papelera se vació correctamente. Se eliminaron ${successCount} cartas y respuestas.`);
        return { status: 'deleted', deleted: successCount, pending: 0, failed: 0 };
      } catch (error) {
        feedback.error(error.message || 'No se pudo vaciar la Papelera.');
        error.actionFeedbackShown = true;
        throw error;
      } finally {
        for (const id of pendingActionIds) this.pendingLetterActions?.delete(id);
        this._bulkPurgingTrash = false;
        this.state.trashBulkActionPending = false;
        if (this.state.route === 'trash') this.renderCurrentRoute();
      }
    }

    async discardAllDrafts() {
      if (this._bulkDiscardingDrafts) return { status: 'already_running' };
      if (!navigator.onLine) throw new Error('Conéctate a internet para descartar todos los borradores con seguridad. No se ha modificado nada.');
      const owner = captureSessionSnapshot(this.session);
      const userId = String(owner?.userId || '');
      if (!owner || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('No hay una sesión activa válida para descartar los borradores.');
      const operation = this.operationRegistry?.begin('drafts:discard-all');
      const isCurrent = () => isCurrentSession(this.session, owner) && (!operation || operation.isCurrent());
      const assertCurrent = () => {
        if (!isCurrent()) {
          const error = new Error('La sesión cambió durante el descarte. No se aplicarán más cambios a la cuenta actual.');
          error.code = isCurrentSession(this.session, owner) ? 'OPERATION_SUPERSEDED' : 'SESSION_CONTEXT_CHANGED';
          throw error;
        }
      };
      if (this.pendingLetterActions?.size) throw new Error('Hay otra operación de correspondencia en curso. Espera a que termine y vuelve a intentarlo.');

      this._bulkDiscardingDrafts = true;
      this._bulkDiscardOperation = operation || null;
      this._bulkDiscardOwner = owner;
      this.state.draftBulkActionPending = true;
      this.renderCurrentRoute();
      const feedback = beginActionToast('Preparando todos tus borradores…');
      const pendingActionIds = new Set();
      let remoteIds = [];
      let movedIds = new Set();
      let failedIds = new Set();
      let localCandidates = new Map();
      let deletedLocalKeys = new Set();
      let localCleanupFailed = false;
      const activeEditorKey = this.localDraftKey;
      const prefix = `${userId}:`;
      const isUuid = value => /^[0-9a-f-]{36}$/i.test(String(value || ''));
      const addLocalCandidate = value => {
        if (!value || typeof value !== 'object') return;
        const key = String(value.key || value.localDraftKey || '');
        if (!key.startsWith(prefix) || value.editingSent === true) return;
        if (!value.parentLetterId && !value.letterId && !this.hasDraftBody(value.body)) return;
        const previous = localCandidates.get(key) || {};
        localCandidates.set(key, { ...previous, ...value, key });
      };

      try {
        // No se permiten nuevos trabajos ni reintentos mientras se prepara la
        // instantánea. Los trabajos ya en cola terminan primero y se enumeran
        // después, para no perder un borrador que se sincronice justo ahora.
        window.clearTimeout(this.draftSyncRetryTimer);
        this.draftSyncRetryTimer = null;
        const pendingLocalWrites = [...(this._pendingLocalDraftPersists || [])];
        if (pendingLocalWrites.length) {
          const settled = await Promise.allSettled(pendingLocalWrites);
          assertCurrent();
          if (settled.some(item => item.status === 'rejected')) throw new Error('Una escritura local pendiente falló. No se ha iniciado el descarte masivo.');
        }
        await waitForLocalDraftWrites(userId);
        assertCurrent();
        await this.draftSyncQueue.enqueue(this.draftSyncQueueKey(), () => Promise.resolve());
        assertCurrent();

        const localRows = await getLocalDraftsForUserStrict(userId);
        assertCurrent();
        for (const item of localRows) addLocalCandidate(item);
        addLocalCandidate(this.state.localDraftPreview);
        for (const item of this.state.localReplyDrafts || []) addLocalCandidate(item);
        addLocalCandidate(this.readEmergencyDraft());
        if (this.state.editor && this.state.editor.editingSent !== true) {
          addLocalCandidate({ ...this.state.editor, key: this.localDraftKey || '' });
        }

        // Se enumeran todas las páginas antes de modificar nada. La acción
        // remota admite lotes de 100 y el endpoint limita esta operación de
        // seguridad a ocho llamadas por ventana: máximo 800 IDs por acción.
        const remoteById = new Map();
        const seenCursors = new Set();
        let cursor = null;
        let hasMore = true;
        let pages = 0;
        while (hasMore) {
          if (pages++ >= 100) throw new Error('Hay demasiadas páginas de borradores para comprobarlas de forma segura. No se ha movido ni eliminado nada.');
          const page = await this.repository.list('drafts', '', cursor, 100, { signal: operation?.signal });
          assertCurrent();
          if (!page || !Array.isArray(page.items) || typeof page.hasMore !== 'boolean') {
            throw new Error('No se pudo comprobar la lista completa de borradores. No se ha modificado nada.');
          }
          for (const item of page.items) {
            if (item?.status !== 'draft') continue;
            if (String(item.sender_id || '') !== userId || !isUuid(item.id)) {
              throw new Error('La lista de borradores devolvió un registro que no pudo verificarse. No se ha modificado nada.');
            }
            const groupIds = [item.id, ...(Array.isArray(item.duplicateLetterIds) ? item.duplicateLetterIds : [])];
            for (const rawId of groupIds) {
              const id = String(rawId || '');
              if (!isUuid(id)) throw new Error('La lista contiene una referencia de borrador no válida. No se ha modificado nada.');
              remoteById.set(id, item);
              if (remoteById.size > 800) {
                throw new Error('Hay más de 800 borradores remotos. Para respetar el límite seguro del servidor, no se ha movido ninguno; descarta algunos desde sus tarjetas y vuelve a intentarlo.');
              }
            }
          }
          hasMore = page.hasMore;
          if (hasMore) {
            const next = page.nextCursor;
            if (!next || !isUuid(next.id) || typeof next.sortAt !== 'string' || !Number.isFinite(Date.parse(next.sortAt))) {
              throw new Error('La paginación de Borradores no devolvió un cursor válido. No se ha modificado nada.');
            }
            const cursorKey = `${next.sortAt}|${next.id}`;
            if (seenCursors.has(cursorKey)) throw new Error('La paginación de Borradores repitió un cursor. No se ha modificado nada.');
            seenCursors.add(cursorKey);
            cursor = next;
          }
        }
        remoteIds = [...remoteById.keys()];

        if (!remoteIds.length && !localCandidates.size) {
          feedback.info('No hay borradores que descartar.');
          await this.openRoute('drafts', false, { focus: false, skipHistory: true, preserveSearch: true });
          assertCurrent();
          return { status: 'empty', moved: 0, localDeleted: 0, failed: 0 };
        }

        // Se bloquean autosaves y acciones individuales solo después de
        // verificar por completo ambas fuentes. Los borradores remotos fallidos
        // recuperan sus indicadores para que puedan seguir editándose.
        for (const id of remoteIds) {
          this.discardedDraftIds.add(id);
          this.pendingLetterActions?.add(id);
          pendingActionIds.add(id);
        }
        for (const key of localCandidates.keys()) {
          this.discardedLocalDraftKeys.add(key);
          this.pendingDraftSyncRetryKeys?.delete(key);
        }
        if (!this.pendingDraftSyncRetryKeys?.size) {
          window.clearTimeout(this.draftSyncRetryTimer);
          this.draftSyncRetryTimer = null;
          this.draftSyncNotBefore = 0;
        }

        const batchResult = await moveDraftsToTrashInBatches(this.repository, remoteIds, {
          signal: operation?.signal,
          isCurrent,
          onProgress: ({ processed, total }) => feedback.update(`Moviendo borradores a Papelera (${processed} de ${total})…`)
        });
        assertCurrent();
        movedIds = batchResult.movedIds;
        failedIds = batchResult.failedIds;

        // Una copia local vinculada a un borrador remoto fallido se conserva.
        // Las copias locales independientes y los respaldos de borradores ya
        // movidos se eliminan mediante una única transacción IndexedDB.
        const safeLocalKeys = [];
        const preservedLocalKeys = [];
        for (const [key, draft] of localCandidates) {
          const linkedId = String(draft.letterId || (isUuid(draft.id) ? draft.id : ''));
          if (isUuid(linkedId) && remoteById.has(linkedId) && !movedIds.has(linkedId)) {
            preservedLocalKeys.push(key);
            continue;
          }
          safeLocalKeys.push(key);
        }
        try {
          if (safeLocalKeys.length) {
            await deleteLocalDraftsStrict(safeLocalKeys);
            assertCurrent();
            deletedLocalKeys = new Set(safeLocalKeys);
          }
        } catch (error) {
          if (!isCurrent() || ['SESSION_CONTEXT_CHANGED', 'REQUEST_ABORTED', 'OPERATION_SUPERSEDED'].includes(error?.code)) throw error;
          localCleanupFailed = true;
          console.error('No se pudieron limpiar las copias locales tras descartar borradores', error?.message || 'unknown');
          // Una copia cuyo borrador remoto sí pasó a Papelera queda bloqueada
          // para que no pueda resucitar; una copia local independiente se deja
          // disponible para que la persona pueda editarla o reintentar.
          for (const key of safeLocalKeys) {
            const draft = localCandidates.get(key) || {};
            const linkedId = String(draft.letterId || (isUuid(draft.id) ? draft.id : ''));
            if (!isUuid(linkedId) || !movedIds.has(linkedId)) this.discardedLocalDraftKeys.delete(key);
          }
        }

        for (const id of failedIds) this.discardedDraftIds.delete(id);
        for (const key of preservedLocalKeys) this.discardedLocalDraftKeys.delete(key);
        for (const key of deletedLocalKeys) {
          this.discardedLocalDraftKeys.delete(key);
          this.pendingDraftSyncRetryKeys?.delete(key);
        }
        if (!this.pendingDraftSyncRetryKeys?.size) {
          window.clearTimeout(this.draftSyncRetryTimer);
          this.draftSyncRetryTimer = null;
          this.draftSyncNotBefore = 0;
        }

        if (deletedLocalKeys.size) {
          for (const [source, target] of this.draftIdentity.entries()) {
            if (deletedLocalKeys.has(source) || deletedLocalKeys.has(target)) this.draftIdentity.delete(source);
          }
          const emergency = this.readEmergencyDraft();
          if (emergency?.key && deletedLocalKeys.has(emergency.key)) {
            try { localStorage.removeItem(this.emergencyDraftStorageKey()); } catch { /* IndexedDB ya confirmó la limpieza. */ }
          }
          if (activeEditorKey && deletedLocalKeys.has(activeEditorKey)) {
            this.localDraftKey = this.localDraftKeyFor(`new:${crypto.randomUUID()}`);
            if (this.state.editor && this.state.editor.editingSent !== true) this.state.editor = null;
          }
          if (this.state.localDraftPreview?.localDraftKey && deletedLocalKeys.has(this.state.localDraftPreview.localDraftKey)) {
            this.state.localDraftPreview = null;
          }
          this.state.localReplyDrafts = (this.state.localReplyDrafts || []).filter(item => !deletedLocalKeys.has(String(item.localDraftKey || '')));
        }

        if (movedIds.size) {
          this.state.letters = (this.state.letters || []).filter(item => {
            const groupedIds = [String(item.id || ''), ...(Array.isArray(item.duplicateLetterIds) ? item.duplicateLetterIds.map(String) : [])];
            return !groupedIds.some(id => movedIds.has(id));
          });
          this.state.dashboard = {
            ...this.state.dashboard,
            drafts: Math.max(0, Number(this.state.dashboard?.drafts || 0) - movedIds.size)
          };
        }

        this.invalidateRouteCache();
        await this.openRoute('drafts', false, { focus: false, skipHistory: true, preserveSearch: true });
        assertCurrent();
        const failedCount = failedIds.size + (localCleanupFailed ? safeLocalKeys.length : 0);
        if (failedCount) {
          feedback.error(`Se movieron ${movedIds.size} borradores a Papelera. ${failedIds.size} borradores remotos no se pudieron mover${localCleanupFailed ? ` y ${safeLocalKeys.length} copias locales no se pudieron limpiar` : ''}; el contenido restante se conserva.`);
          return { status: 'partial', moved: movedIds.size, localDeleted: deletedLocalKeys.size, failed: failedCount };
        }
        feedback.success(`Se movieron ${movedIds.size} borradores a Papelera y se limpiaron ${deletedLocalKeys.size} copias locales de este dispositivo.`);
        return { status: 'discarded', moved: movedIds.size, localDeleted: deletedLocalKeys.size, failed: 0 };
      } catch (error) {
        if (!isCurrent() || ['SESSION_CONTEXT_CHANGED', 'REQUEST_ABORTED', 'OPERATION_SUPERSEDED'].includes(error?.code)) {
          feedback.dismiss();
          return { status: 'stale' };
        }
        feedback.error(error.message || 'No se pudieron descartar todos los borradores. No se iniciaron cambios remotos.');
        error.actionFeedbackShown = true;
        throw error;
      } finally {
        const ownsBulkSlot = this._bulkDiscardOperation === (operation || null) && this._bulkDiscardOwner === owner;
        if (ownsBulkSlot) {
          this._bulkDiscardOperation = null;
          this._bulkDiscardOwner = null;
          this._bulkDiscardingDrafts = false;
        }
        if (isCurrent()) {
          for (const id of pendingActionIds) this.pendingLetterActions?.delete(id);
          this.state.draftBulkActionPending = false;
          if (this.pendingDraftSyncRetryKeys?.size) this.armDraftSyncRetryTimer();
          if (this.state.route === 'drafts') this.renderCurrentRoute();
        }
        operation?.finish();
      }
    }

    async discardDuplicateDrafts(letterIds = []) {
      const ids = [...new Set((Array.isArray(letterIds) ? letterIds : []).map(value => String(value || '')))]
        .filter(id => /^[0-9a-f-]{36}$/i.test(id));
      if (!ids.length) throw new Error('No se identificaron las copias del borrador.');
      if (ids.length > 100) throw new Error('El grupo contiene demasiadas copias para una sola operación.');
      if (!navigator.onLine) throw new Error('Conéctate a internet para descartar las copias remotas de forma segura.');
      if ([...(this.pendingLetterActions || [])].some(id => !ids.includes(String(id)))) throw new Error('Hay otra operación de correspondencia en curso.');

      const feedback = beginActionToast(`Descartando ${ids.length} copias idénticas…`);
      const before = this.snapshotLetterState();
      for (const id of ids) {
        this.discardedDraftIds.add(id);
        this.pendingLetterActions?.add(id);
      }
      this.state.letters = (this.state.letters || []).filter(item => !ids.includes(String(item.id)));
      this.state.dashboard = { ...this.state.dashboard, drafts: Math.max(0, Number(this.state.dashboard?.drafts || 0) - ids.length) };
      this.renderCurrentRoute();
      try {
        const response = await this.repository.trashDrafts(ids);
        const outcomes = Array.isArray(response?.items) ? response.items : [];
        const outcomeById = new Map(outcomes.map(item => [String(item.letterId || ''), item]));
        const moved = [];
        const failed = [];
        for (const id of ids) {
          const outcome = outcomeById.get(id);
          if (['trashed', 'already_trashed'].includes(String(outcome?.status))) moved.push(id);
          else failed.push(id);
        }
        for (const id of moved) {
          await this.clearLocalDraftForLetter(id, this.localDraftKeyFor(`letter:${id}`));
        }
        for (const id of failed) this.discardedDraftIds.delete(id);
        this.state.dashboard = { ...this.state.dashboard, drafts: Math.max(0, Number(this.state.dashboard?.drafts || 0) - failed.length) };
        this.invalidateRouteCache();
        await this.openRoute('drafts', false, { focus: false, skipHistory: true, preserveSearch: true });
        if (failed.length) {
          feedback.error(`Se descartaron ${moved.length} copias. ${failed.length} no se pudieron mover y siguen en Borradores.`);
          return { status: 'partial', moved: moved.length, failed: failed.length };
        }
        feedback.success(moved.length === 1 ? 'El borrador se movió a Papelera.' : `Las ${moved.length} copias idénticas se movieron a Papelera.`);
        return { status: 'trashed', moved: moved.length, failed: 0 };
      } catch (error) {
        for (const id of ids) this.discardedDraftIds.delete(id);
        this.restoreLetterState(before);
        feedback.error(error.message || 'No se pudieron descartar las copias del borrador.');
        error.actionFeedbackShown = true;
        throw error;
      } finally {
        for (const id of ids) this.pendingLetterActions?.delete(id);
        if (this.state.route === 'drafts') this.renderCurrentRoute();
      }
    }

    async discardLetter(letterId, isDraft) {
      if (!letterId) throw new Error('No se identificó la carta que quieres descartar.');
      const currentItem = this.state.letters.find(item => String(item.id) === String(letterId));
      const selectedItem = this.state.selectedLetter?.letter?.id === letterId ? this.state.selectedLetter.letter : null;
      const source = currentItem || selectedItem || this.state.selectedLetter?.thread?.find(item => String(item.id) === String(letterId)) || null;
      const wasAlreadyInTrash = Boolean(source?.isInTrash);
      const withdrawToDraft = !isDraft && source?.status === 'sent'
        && String(source.sender_id) === String(this.session?.user?.id) && !wasAlreadyInTrash;
      const targetRoute = withdrawToDraft ? 'drafts'
        : this.state.route === 'letter' ? (this.previousListRoute || 'inbox') : this.state.route;

      const before = this.snapshotLetterState();
      if (isDraft) {
        this.discardedDraftIds.add(letterId);
        window.clearTimeout(this.autosaveTimer);
      }

      this.state.letters = (this.state.letters || []).filter(item => String(item.id) !== String(letterId));
      if (this.state.selectedLetter?.letter?.id === letterId) this.state.selectedLetter = null;
      if (isDraft && !wasAlreadyInTrash) {
        this.state.dashboard = { ...this.state.dashboard, drafts: Math.max(0, Number(this.state.dashboard?.drafts || 0) - 1) };
      }
      if (withdrawToDraft) {
        this.state.dashboard = { ...this.state.dashboard, drafts: Math.max(0, Number(this.state.dashboard?.drafts || 0) + 1) };
      }
      if (this.state.route === 'letter') {
        this.state.route = targetRoute;
        history.replaceState(null, '', `#/${targetRoute}`);
      }
      this.state.routeLoading = false;
      this.render();
      const feedback = beginActionToast(withdrawToDraft ? 'Retirando la carta a Borradores…' : 'Moviendo la carta a la Papelera…');

      try {
        const result = await this.repository.moveToTrash(letterId);
        const accepted = withdrawToDraft
          ? ['withdrawn', 'already_draft']
          : ['trashed', 'already_trashed'];
        if (!accepted.includes(result?.status)) {
          throw new Error(withdrawToDraft
            ? 'No se pudo retirar la carta. Actualiza la conversación e inténtalo de nuevo.'
            : 'La carta no se movió a la papelera. Actualiza la lista e inténtalo de nuevo.');
        }
        if (isDraft) {
          await this.clearLocalDraftForLetter(letterId, this.localDraftKeyFor(`letter:${letterId}`));
          this.state.localDraftPreview = this.state.localDraftPreview?.letterId === letterId ? null : this.state.localDraftPreview;
          this.state.localReplyDrafts = (this.state.localReplyDrafts || []).filter(item => String(item.letterId || '') !== String(letterId));
        }

        this.invalidateRouteCache();
        this.state.routeLoading = false;
        if (withdrawToDraft) {
          feedback.success('La carta o respuesta volvió a Borradores. Ya no aparece en la conversación de la otra persona.');
          await this.openRoute('drafts', true, { focus: true, skipHistory: true });
          return result;
        }
        feedback.success(result.status === 'already_trashed' ? 'La carta ya estaba en la Papelera.' : 'La carta se movió a la Papelera.');
        const requestId = ++this.routeRequestId;
        const cacheKey = this.routeCacheKey(this.state.route);
        this.refreshRouteData(this.state.route, cacheKey, requestId, true).catch(() => {});
        return result;
      } catch (error) {
        if (isDraft) this.discardedDraftIds.delete(letterId);
        this.restoreLetterState(before);
        feedback.error(error.message || 'No se pudo mover la carta a la Papelera.');
        error.actionFeedbackShown = true;
        throw error;
      }
    }

    queueDraftSync(snapshot, storageKey) {
      if (snapshot?.editingSent === true) return;
      if (this._bulkDiscardingDrafts) return;
      if (this.discardedLocalDraftKeys?.has(storageKey)) return;
      if (!snapshot?.letterId && !this.hasDraftBody(snapshot?.body)) {
        this.clearEmptyNewDraft(storageKey).catch(() => {});
        return;
      }
      if (snapshot?.parentLetterId && !this.hasDraftBody(snapshot?.body)) {
        this.clearEmptyNewDraft(storageKey).catch(() => {});
        return;
      }
      if (snapshot?.letterId && this.discardedDraftIds.has(snapshot.letterId)) {
        this.clearLocalDraftForLetter(snapshot.letterId, storageKey).catch(() => {});
        return;
      }
      this.persistEmergencyDraft(snapshot);
      putLocalDraft({ key: storageKey, ...snapshot, pendingSync: true, localOnly: true }).then(() => {
        if (snapshot?.letterId && this.discardedDraftIds.has(snapshot.letterId)) {
          return this.clearLocalDraftForLetter(snapshot.letterId, storageKey);
        }
        return this.enqueueDraftSync({ ...snapshot, pendingSync: true }, storageKey);
      }).catch(() => {});
    }

    async syncPendingLocalDrafts() {
      const owner = captureSessionSnapshot(this.session);
      if (readPendingRecovery() || !owner?.userId || !navigator.onLine) return;
      this.armDraftSyncRetryTimer?.();
      const drafts = await getLocalDraftsForUserStrict(owner.userId);
      if (!isCurrentSession(this.session, owner)) return;
      for (const draft of drafts) {
        if (!isCurrentSession(this.session, owner)) return;
        if (!draft) continue;
        if (!draft.letterId && !this.hasDraftBody(draft.body)) {
          await this.clearEmptyNewDraft(draft.key);
          if (!isCurrentSession(this.session, owner)) return;
          continue;
        }
        if (draft.parentLetterId) continue;
        if (draft.pendingSync || draft.localOnly || draft.saved === false || !draft.letterId) {
          await this.enqueueDraftSync(draft, draft.key).catch(() => {});
          if (!isCurrentSession(this.session, owner)) return;
        }
      }
    }

    async syncDraftSnapshot(initialSnapshot, initialStorageKey, options = {}) {
      return syncDraftSnapshot(this, initialSnapshot, initialStorageKey, options);
    }

    updateSaveStatus(text) {
      const status = this.root.querySelector('#save-status');
      if (status) status.textContent = text;
    }
}
