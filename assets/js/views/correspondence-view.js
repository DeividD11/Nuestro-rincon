import { escapeHtml, sanitizeRichHtml, plainTextFromHtml, getPrivateMediaReadUrl } from '../utils/dom.js';
import { renderLetterBodyHtml, renderEditorBodyHtml } from '../utils/letter-images.js';
import { formatDate, greeting } from '../utils/format.js';

function renderDateTime(value, options = {}) {
    const label = escapeHtml(formatDate(value, options));
    const parsed = value ? new Date(value) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) return `<span>${label}</span>`;
    return `<time datetime="${escapeHtml(parsed.toISOString())}">${label}</time>`;
}

export function renderHome(view, state) {
    const stats = state.dashboard || {};
    const recent = [...new Map((stats.recent || []).filter(item => item?.id).map(item => [String(item.id), item])).values()].slice(0, 4);
    const recentMarkup = recent.length ? `<div class="letter-list">${recent.map(item => view.letterCard(item, true, state)).join('')}</div>` : view.emptyState('✉', 'Aún no hay cartas', 'La primera carta puede comenzar cuando quieras.', '<a class="btn btn-primary" href="#/write" data-route="write">Escribir la primera carta</a>');
    return `<section class="greeting-card"><div class="greeting-copy"><span class="eyebrow">Un pequeño espacio para dos</span><h2>${greeting()}, ${escapeHtml(state.user?.displayName || 'qué alegría verte')}.</h2><p>Las palabras bonitas no tienen prisa. Aquí siempre hay un lugar para ellas.</p></div><div class="greeting-art" aria-hidden="true"><span class="greeting-art-glow"></span><span class="greeting-art-paper"></span><span class="greeting-art-envelope"></span><span class="greeting-art-seal">N</span><span class="greeting-art-spark greeting-art-spark-one">✦</span><span class="greeting-art-spark greeting-art-spark-two">✧</span></div></section>
      <div class="stat-grid"><div class="stat-card"><span>Cartas recibidas</span><strong>${Number(stats.received || 0)}</strong></div><div class="stat-card"><span>Por leer</span><strong>${Number(stats.unread || 0)}</strong></div><div class="stat-card"><span>Cartas enviadas</span><strong>${Number(stats.sent || 0)}</strong></div><div class="stat-card"><span>Borradores</span><strong>${Number(stats.drafts || 0)}</strong></div></div>
      <div class="two-col"><section><div class="section-head"><h3>Las últimas palabras</h3><a href="#/inbox" data-route="inbox">Ver buzón →</a></div>${recentMarkup}</section><aside class="panel"><h3>Un gesto sencillo</h3><p class="muted" style="font-size:12px;line-height:1.8">No hace falta esperar una fecha especial para decir algo importante. A veces, una carta pequeña se convierte en un recuerdo enorme.</p><a class="btn btn-soft btn-block" href="#/write" data-route="write">✎ Escribir con calma</a><div class="section-head"><h3>Tu espacio</h3></div><div style="font:italic 16px/1.8 var(--serif);color:#8b6f63">“Hay cosas que solo se entienden bien cuando se leen despacio.”</div></aside></div>`;
}

const LETTER_MEDIA_PATH = /^letters\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i;

function firstImagePathFromBody(body = '') {
    const firstTag = String(body).match(/<img\b[^>]*>/i)?.[0] || '';
    const path = firstTag.match(/\bdata-image-path\s*=\s*([\"'])(.*?)\1/i)?.[2] || '';
    return LETTER_MEDIA_PATH.test(path) ? path : '';
}

function safePrivateImageUrl(source) { return getPrivateMediaReadUrl(source); }

function renderLetterStamp(item, icon, extraClass = '', wrapperTag = 'div') {
    const source = String(item?.firstImageUrl || '');
    const safeSource = safePrivateImageUrl(source);
    const tagName = wrapperTag === 'span' ? 'span' : 'div';
    const stampClass = extraClass ? `letter-stamp ${escapeHtml(extraClass)}` : 'letter-stamp';
    const imageStampClass = extraClass ? `${stampClass} has-image is-loading` : 'letter-stamp has-image is-loading';
    const path = String(item?.firstImagePath || firstImagePathFromBody(item?.body || ''));
    // Las notificaciones guardan `id` como ID de notificación; para firmar una
    // imagen privada necesitamos el ID de la carta (`letter_id`).
    const letterId = String(item?.letterId || item?.letter_id || item?.id || '');
    const senderId = String(item?.sender_id || '');
    const pathMatch = path.match(LETTER_MEDIA_PATH);
    const allowedBaseIds = [letterId, String(item?.reply_to_letter_id || '')].filter(Boolean);
    const pathBelongsToLetter = Boolean(pathMatch && allowedBaseIds.includes(pathMatch[1])
      && (!senderId || pathMatch[2] === senderId));
    const parentLetterId = String(item?.reply_to_letter_id || '');
    const previewAttributes = pathBelongsToLetter
      ? `data-letter-id="${escapeHtml(letterId)}" data-sender-id="${escapeHtml(senderId)}" data-reply-to-letter-id="${escapeHtml(parentLetterId)}" data-image-path="${escapeHtml(path)}"`
      : '';

    if (safeSource) {
      return `<${tagName} class="${imageStampClass}" ${previewAttributes} aria-hidden="true"><span class="letter-stamp-fallback"><span class="letter-stamp-fallback-mark">▧</span></span><img src="${escapeHtml(safeSource)}" alt="" width="96" height="96" loading="lazy" decoding="async" fetchpriority="low" referrerpolicy="no-referrer"></${tagName}>`;
    }

    // Los borradores sin URL del listado se hidratan a partir de la primera ruta
    // privada; el servidor vuelve a validar carta, propietario y participante.
    if (pathBelongsToLetter) {
      return `<${tagName} class="${imageStampClass} is-pending-source" ${previewAttributes} aria-hidden="true"><span class="letter-stamp-fallback"><span class="letter-stamp-fallback-mark">▧</span></span></${tagName}>`;
    }
    return `<${tagName} class="${stampClass}" aria-hidden="true">${icon}</${tagName}>`;
}

export function letterCard(view, item, compact = false, state = {}) {
    const unread = Boolean(item.isUnread);
    const localActionKey = item.localDraftKey ? `local:${item.localDraftKey}` : '';
    const pending = state.pendingLetterActions?.has?.(item.id) === true
      || Boolean(localActionKey && state.pendingLetterActions?.has?.(localActionKey));
    const title = escapeHtml(item.title || 'Sin título');
    const other = escapeHtml(item.otherName || (item.status === 'draft' ? 'Borrador personal' : 'Correspondencia'));
    const date = item.sent_at || item.updated_at || item.created_at;
    const dateOptions = { timeZone: state.settings?.time_zone };
    const badge = item.isInTrash ? 'En papelera' : item.status === 'draft' ? 'Borrador' : item.isArchived ? 'Archivada' : item.isFavorite ? 'Favorita' : 'Carta';
    const icon = item.isInTrash ? '⌫' : item.status === 'draft' ? '✎' : item.isArchived ? '⌑' : '✉';
    const isLocalDraft = Boolean(item.localDraftKey || item.id?.startsWith?.('local:'));
    const metaLabel = unread
      ? '<span class="status-pill unread">Sin leer</span>'
      : compact ? '' : `<span class="status-pill">${badge}</span>`;
    const metaMarkup = metaLabel ? `<span class="letter-meta">${metaLabel}</span>` : '';
    const titleId = `letter-card-title-${escapeHtml(item.id)}`;
    const main = `<h3 class="letter-card-heading" aria-labelledby="${titleId}"><button type="button" class="letter-card-main" data-action="${isLocalDraft ? 'edit-local-draft' : 'open-letter'}" ${isLocalDraft ? `data-local-draft-key="${escapeHtml(item.localDraftKey || '')}"` : `data-letter-id="${escapeHtml(item.id)}"` }><span class="letter-info"><strong id="${titleId}">${title}</strong><small>${item.status === 'draft' ? 'Borrador personal' : other} · ${renderDateTime(date, { time: true, ...dateOptions })}</small></span>${metaMarkup}</button></h3>`;
    const stamp = renderLetterStamp(item, icon);
    if (compact) return `<article class="letter-card compact">${stamp}${main}</article>`;
    let actions = '';
    if (item.isInTrash) {
      const purgePending = Boolean(item.purgeConfirmedAt);
      actions = `${purgePending ? '<span class="purge-awaiting" role="status">✓ Tu confirmación está guardada; falta la otra persona</span>' : ''}<button type="button" class="btn btn-soft btn-small" data-action="restore-letter" data-letter-id="${escapeHtml(item.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>↶ Recuperar</button><button type="button" class="btn ${purgePending ? 'btn-soft' : 'btn-danger'} btn-small" data-action="purge-letter" data-letter-id="${escapeHtml(item.id)}" ${purgePending || pending ? 'disabled aria-disabled="true"' : ''}>${purgePending ? 'Esperando confirmación' : pending ? 'Procesando…' : 'Eliminar definitivamente'}</button>`;
    } else if (item.status === 'draft') {
      actions = isLocalDraft
        ? `${item.localDraftKey ? `<button type="button" class="btn btn-primary btn-small" data-action="preview-send-draft" ${item.letterId ? `data-letter-id="${escapeHtml(item.letterId)}"` : `data-local-draft-key="${escapeHtml(item.localDraftKey)}"`} ${pending ? 'disabled aria-busy="true"' : ''}>Revisar y enviar</button>` : ''}<button type="button" class="btn btn-soft btn-small" data-action="edit-local-draft" data-local-draft-key="${escapeHtml(item.localDraftKey || '')}">Seguir escribiendo</button><button type="button" class="btn btn-danger btn-small" data-action="discard-local-draft" data-local-draft-key="${escapeHtml(item.localDraftKey || '')}" data-letter-id="${escapeHtml(item.letterId || '')}">Descartar</button><span class="status-pill pending-invitation">Guardado en este dispositivo · sincronizando</span>`
        : `<button type="button" class="btn btn-primary btn-small" data-action="preview-send-draft" data-letter-id="${escapeHtml(item.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>Revisar y enviar</button><button type="button" class="btn btn-soft btn-small" data-action="edit-draft" data-letter-id="${escapeHtml(item.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>Seguir escribiendo</button><button type="button" class="btn btn-danger btn-small" data-action="trash-letter" data-letter-id="${escapeHtml(item.id)}" data-letter-ids="${escapeHtml(JSON.stringify(item.duplicateLetterIds || [item.id]))}" data-letter-status="${escapeHtml(item.status)}" ${pending ? 'disabled aria-busy="true"' : ''}>Descartar</button>${Number(item.duplicateDraftCount || 1) > 1 ? `<span class="status-pill duplicate-draft-count">${Number(item.duplicateDraftCount)} copias idénticas</span>` : ''}`;
    } else {
      actions = `${item.sender_id === state.user?.id && item.status === 'sent' ? `<button type="button" class="btn btn-soft btn-small" data-action="edit-sent-letter" data-letter-id="${escapeHtml(item.id)}">Editar</button>` : ''}<button type="button" class="btn btn-soft btn-small" data-action="toggle-favorite" data-favorite="${Boolean(item.isFavorite)}" data-letter-id="${escapeHtml(item.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>${item.isFavorite ? '♥ Favorita' : '♡ Favorito'}</button><button type="button" class="btn btn-soft btn-small" data-action="toggle-archive" data-archived="${Boolean(item.isArchived)}" data-letter-id="${escapeHtml(item.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>${item.isArchived ? '↶ Desarchivar' : '⌑ Archivar'}</button><button type="button" class="btn btn-danger btn-small" data-action="trash-letter" data-letter-id="${escapeHtml(item.id)}" data-letter-status="${escapeHtml(item.status)}" ${pending ? 'disabled aria-busy="true"' : ''}>Descartar</button>`;
    }
    return `<article class="letter-card ${item.isInTrash ? 'in-trash' : ''}">${stamp}${main}<div class="letter-card-actions">${actions}</div></article>`;
}

export function emptyState(view, icon, title, description, action = '') {
    return `<div class="empty-state"><div class="empty-icon" aria-hidden="true">${icon}</div><strong>${title}</strong><p>${description}</p>${action}</div>`;
}

export function renderPagination(view, pagination, action, noun) {
    if (!pagination || (!pagination.hasMore && !pagination.loading)) return '';
    const loaded = Number(pagination.loadedCount || 0);
    const label = pagination.loading ? 'Cargando…' : `Cargar más ${noun}`;
    return `<div class="pagination-footer" data-pagination-sentinel><span class="pagination-status">${loaded} cargadas</span><button class="btn btn-ghost btn-small" type="button" data-action="${action}" ${pagination.loading ? 'disabled aria-busy="true"' : ''}>${label}</button></div>`;
}

export function renderListResults(view, state) {
    const items = [...new Map((state.letters || []).filter(item => item?.id).map(item => [String(item.id), item])).values()];
    const query = String(state.search || '').trim().toLocaleLowerCase();
    if (state.route === 'drafts' && state.localDraftPreview) {
      const preview = state.localDraftPreview;
      const previewId = String(preview.letterId || preview.id || '');
      const exists = items.some(item => String(item.id) === previewId
        || (Array.isArray(item.duplicateLetterIds) && item.duplicateLetterIds.includes(previewId)));
      const previewText = `${preview.title || ''} ${plainTextFromHtml(preview.body || '')}`.toLocaleLowerCase();
      if (!exists && (!query || previewText.includes(query))) items.unshift(preview);
    }
    if (state.route === 'drafts') {
      const localReplyDrafts = [...(state.localReplyDrafts || [])].sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
      for (const reply of localReplyDrafts) {
        const replyId = String(reply.letterId || reply.id || '');
        const exists = items.some(item => String(item.id) === replyId
          || (Array.isArray(item.duplicateLetterIds) && item.duplicateLetterIds.includes(replyId))
          || (reply.localDraftKey && String(item.localDraftKey || '') === String(reply.localDraftKey)));
        const previewText = `${reply.title || ''} ${plainTextFromHtml(reply.body || '')}`.toLocaleLowerCase();
        if (!exists && (!query || previewText.includes(query))) items.unshift(reply);
      }
    }
    const empty = state.search?.trim()
      ? view.emptyState('⌕', 'No encontramos coincidencias', 'Prueba con otra palabra o un título diferente.')
      : state.route === 'trash'
        ? view.emptyState('⌫', 'La papelera está vacía', 'Las cartas que descartes aparecerán aquí antes de su eliminación definitiva.')
        : state.route === 'archive'
          ? view.emptyState('⌑', 'Todavía no has archivado cartas', 'Usa la opción “Archivar” en una carta enviada o recibida para guardarla aquí.')
          : state.route === 'drafts'
            ? view.emptyState('✎', 'Todavía no hay borradores', 'Al guardar una carta como borrador, aparecerá aquí para que puedas continuar escribiéndola.', '<a class="btn btn-primary" href="#/write" data-route="write">Escribir carta</a>')
            : view.emptyState('✉', 'Todavía no hay cartas aquí', 'Cuando haya correspondencia en esta sección, la encontrarás aquí.');
    const cards = items.length ? `<div class="letter-list">${items.map(item => view.letterCard(item, false, state)).join('')}</div>` : empty;
    const pagination = view.renderPagination(state.pagination, 'load-more-letters', 'cartas');
    return `${cards}${pagination}`;
}

export function renderList(view, state) {
    const names = {
      inbox: ['Mi buzón', 'Las cartas que te han escrito'],
      sent: ['Cartas enviadas', 'Las palabras que ya compartiste'],
      drafts: ['Borradores', 'Cartas que aún están tomando forma'],
      favorites: ['Favoritos', 'Tus cartas más especiales'],
      archive: ['Archivo', 'Correspondencia que decidiste conservar'],
      trash: ['Papelera', 'Cartas descartadas; puedes recuperarlas o eliminarlas']
    };
    const [title, subtitle] = names[state.route] || names.inbox;
    const folderCopy = {
      inbox: ['✉', 'Tu buzón', 'Aquí se reúnen las cartas que has recibido. Puedes abrirlas, guardarlas o responderlas.'],
      sent: ['↗', 'Cartas que ya compartiste', 'Consulta la correspondencia que has enviado y vuelve a leer lo que ya compartiste.'],
      drafts: ['✎', 'Todavía en preparación', 'Las cartas de aquí no se han enviado. Puedes continuar editándolas.'],
      favorites: ['♡', 'Tus cartas favoritas', 'Reúne aquí las cartas que marcaste para volver a ellas con facilidad.'],
      archive: ['⌑', 'Guardadas aparte', 'Archivar oculta una carta de las bandejas principales, pero no la elimina.'],
      trash: ['⌫', 'Elementos descartados', 'Recupera una carta para devolverla a su sección o elimina definitivamente los elementos que ya no necesitas.']
    }[state.route];
    const context = folderCopy ? `<aside class="folder-context folder-${state.route}"><span class="folder-context-icon" aria-hidden="true">${folderCopy[0]}</span><div><strong>${folderCopy[1]}</strong><p>${folderCopy[2]}</p></div></aside>` : '';
    const hasTrashItems = state.route === 'trash' && !state.routeLoading && ((state.letters || []).length > 0 || Boolean(state.pagination?.hasMore));
    const hasDraftItems = state.route === 'drafts' && !state.routeLoading && (
      (state.letters || []).length > 0
      || (state.localReplyDrafts || []).length > 0
      || Boolean(state.localDraftPreview)
      || Boolean(state.pagination?.hasMore)
    );
    let headingActions = '<a class="btn btn-primary" href="#/write" data-route="write">＋ Escribir carta</a>';
    if (state.route === 'trash') {
      headingActions = hasTrashItems
        ? `<button class="btn btn-danger btn-small" type="button" data-action="delete-all-trash" ${state.trashBulkActionPending ? 'disabled aria-busy="true"' : ''}>${state.trashBulkActionPending ? 'Vaciando papelera…' : 'Eliminar todo de la papelera'}</button>` : '';
    } else if (state.route === 'drafts') {
      const discardAction = hasDraftItems
        ? `<button class="btn btn-danger btn-small" type="button" data-action="delete-all-drafts" ${state.draftBulkActionPending ? 'disabled aria-busy="true"' : ''}>${state.draftBulkActionPending ? 'Descartando borradores…' : 'Descartar todos los borradores'}</button>`
        : '';
      headingActions = `${discardAction}<a class="btn btn-primary" href="#/write" data-route="write">＋ Escribir carta</a>`;
    }
    headingActions = headingActions ? `<div class="heading-actions">${headingActions}</div>` : '';
    return `<div class="page-heading"><div><span class="eyebrow">Correspondencia</span><h2>${title}</h2><p>${subtitle}</p></div>${headingActions}</div>${context}<div class="search-row"><input id="letter-search" name="current-letter-filter" type="search" value="${escapeHtml(state.search)}" placeholder="Buscar por título o contenido…" aria-label="Buscar cartas" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="120" aria-controls="letter-list-results" aria-describedby="letter-search-status" data-lpignore="true"><span id="letter-search-status" class="search-status" role="status"></span></div><div id="letter-list-results" class="letter-list-results" aria-busy="false">${renderListResults(view, state)}</div>`;
}
export function renderEditor(view, state) {
    const editor = state.editor || {};
    const title = escapeHtml(editor.title || '');
    const body = renderEditorBodyHtml(editor.body || '');
    const editingSent = editor.editingSent === true;
    const status = editingSent ? 'Cambios sin guardar' : editor.saving ? 'Guardando…' : editor.saved ? 'Guardado' : 'Se guardará automáticamente';
    const heading = editingSent ? (editor.parentLetterId ? 'Editar respuesta enviada' : 'Editar carta enviada') : editor.letterId ? 'Continuar borrador' : 'Escribe algo bonito';
    const description = editingSent ? 'Edita el contenido que ya enviaste. Los cambios se aplicarán al confirmar «Guardar cambios».' : 'Escribe sin prisa. Tu borrador se guarda automáticamente.';
    const footerText = editingSent ? 'Los cambios se guardan solo cuando confirmes; conservamos una copia local temporal.' : 'Se sincroniza automáticamente y mantiene una copia local de respaldo.';
    const footerActions = editingSent
      ? `<button class="btn btn-soft" type="button" data-action="cancel-editor">Cancelar</button><button class="btn btn-primary" type="button" data-action="save-sent-edits">Guardar cambios</button>`
      : `<button class="btn btn-soft" type="button" data-action="save-draft">Guardar borrador</button><button class="btn btn-primary" type="button" data-action="preview-send">Revisar y enviar →</button>`;
    return `<div class="page-heading"><div><span class="eyebrow">${editingSent ? 'Edición de correspondencia' : 'Una página en blanco'}</span><h2>${heading}</h2><p>${description}</p></div><button class="btn btn-ghost" data-action="cancel-editor">← Volver</button></div>
      <section class="editor-shell" aria-labelledby="editor-section-heading"><h3 id="editor-section-heading" class="sr-only">Editor de carta</h3><div class="editor-top"><span class="editor-overline">PARA TU PERSONA FAVORITA</span><strong id="save-status" class="editor-save-status">${status}</strong></div><div class="editor-title-field"><label for="editor-title">Asunto de tu carta</label><input id="editor-title" class="editor-input" maxlength="180" placeholder="Ponle un título especial…" value="${title}"></div><div class="editor-toolbar" role="toolbar" aria-label="Formato del texto"><div class="editor-toolbar-group"><button type="button" class="tool-btn" data-action="format-bold" title="Negrita" aria-label="Negrita"><b>B</b></button><button type="button" class="tool-btn" data-action="format-italic" title="Cursiva" aria-label="Cursiva"><i>I</i></button><button type="button" class="tool-btn" data-action="format-underline" title="Subrayado" aria-label="Subrayado"><u>U</u></button></div><span class="editor-toolbar-divider" aria-hidden="true"></span><div class="editor-toolbar-group"><button type="button" class="tool-btn" data-action="format-left" title="Alinear a la izquierda" aria-label="Alinear a la izquierda">☰</button><button type="button" class="tool-btn" data-action="format-center" title="Centrar" aria-label="Centrar">≡</button><button type="button" class="tool-btn" data-action="format-right" title="Alinear a la derecha" aria-label="Alinear a la derecha">☷</button></div><button type="button" class="tool-btn image-tool-btn" data-action="choose-letter-image" title="Insertar imagen" aria-label="Insertar imagen en la carta"><svg class="image-tool-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="2.2" y="3" width="15.6" height="14" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="7" cy="7.5" r="1.5" fill="currentColor"/><path d="m3.5 15 4.2-4.2 2.6 2.4 2.2-2.1 4 3.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Imagen</span></button><input id="letter-image-input" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Seleccionar imágenes para la carta"><span class="editor-toolbar-hint">Formato sencillo</span></div><div class="editor-writing-surface"><div class="editor-writing-heading"><span id="letter-body-label">Tu carta</span><small>Escribe con calma</small></div><div id="letter-editor" class="letter-editor" contenteditable="true" role="textbox" aria-labelledby="letter-body-label" aria-describedby="letter-body-help" aria-multiline="true" data-placeholder="Querida…

Hoy quería escribirte porque…">${body}</div><span id="letter-body-help" class="sr-only">Área de edición de texto. Puedes utilizar los botones de formato y escribir o pegar el contenido de tu carta.</span></div><div class="editor-footer"><small>${footerText}</small><div class="btn-group">${footerActions}</div></div></section>`;
}

export function renderLetter(view, state) {
    return `<div id="letter-detail-content" class="letter-route-content">${view.renderLetterContent(state)}</div>`;
}

export function renderLetterDetail(view, state) {
    const container = view.root.querySelector('#letter-detail-content');
    if (!container) return false;
    container.innerHTML = view.renderLetterContent(state);
    return true;
}

export function renderLetterContent(view, state) {
    const data = state.selectedLetter;
    if (!data) return view.emptyState('✉', 'No encontramos esta carta', 'Puede que ya no esté disponible.');
    const letter = data.letter;
    const isDraft = letter.status === 'draft';
    const senderName = escapeHtml(letter.senderName || 'Remitente');
    const recipientName = escapeHtml(letter.recipientName || 'Destinatario');
    const deliveryStatus = isDraft ? 'Borrador privado'
      : letter.readByRecipientAt ? `Leída el ${formatDate(letter.readByRecipientAt, { timeZone: state.settings?.time_zone })}`
      : letter.sender_id === state.user?.id ? 'Entregada · pendiente de lectura'
      : 'Recibida · pendiente de lectura';
    const deliveryStatusMarkup = letter.readByRecipientAt
      ? `Leída el ${renderDateTime(letter.readByRecipientAt, { timeZone: state.settings?.time_zone })}`
      : escapeHtml(deliveryStatus);
    const purgePending = Boolean(letter.purgeConfirmedAt);
    const purgeNotice = letter.isInTrash && purgePending
      ? '<p class="purge-awaiting" role="status">✓ Tu confirmación ya está registrada. La carta permanecerá en Papelera hasta que la otra persona confirme.</p>'
      : letter.isInTrash
        ? '<p class="purge-guidance">La eliminación de una carta compartida se completa cuando ambas personas la confirman. Hasta entonces puedes recuperarla desde aquí.</p>'
        : '';
    const pending = state.pendingLetterActions?.has?.(letter.id) === true;
    const actions = letter.isInTrash
      ? `<button class="btn btn-primary" data-action="restore-letter" data-letter-id="${escapeHtml(letter.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>↶ Recuperar carta</button><button class="btn ${purgePending ? 'btn-soft' : 'btn-danger'}" data-action="purge-letter" data-letter-id="${escapeHtml(letter.id)}" ${purgePending || pending ? 'disabled aria-disabled="true"' : ''}>${purgePending ? 'Esperando a la otra persona' : pending ? 'Procesando…' : 'Confirmar eliminación definitiva'}</button>`
      : isDraft
        ? `<button class="btn btn-soft" data-action="edit-draft" data-letter-id="${escapeHtml(letter.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>Seguir escribiendo</button><button class="btn btn-primary" data-action="preview-send-draft" data-letter-id="${escapeHtml(letter.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>Revisar y enviar</button><button class="btn btn-danger" data-action="trash-letter" data-letter-id="${escapeHtml(letter.id)}" data-letter-status="${escapeHtml(letter.status)}" ${pending ? 'disabled aria-busy="true"' : ''}>Descartar</button>`
        : `<button class="btn btn-soft" data-action="toggle-favorite" data-favorite="${Boolean(letter.isFavorite)}" data-letter-id="${escapeHtml(letter.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>${letter.isFavorite ? '♥ Quitar favorito' : '♡ Guardar favorito'}</button><button class="btn btn-soft" data-action="toggle-archive" data-archived="${Boolean(letter.isArchived)}" data-letter-id="${escapeHtml(letter.id)}" ${pending ? 'disabled aria-busy="true"' : ''}>${letter.isArchived ? '↶ Quitar del archivo' : '⌑ Archivar'}</button><button class="btn btn-soft" data-action="print-letter">▤ Guardar como PDF</button>${letter.sender_id === state.user?.id ? `<button class="btn btn-soft" data-action="edit-sent-letter" data-letter-id="${escapeHtml(letter.id)}">Editar carta</button>` : ''}<button class="btn btn-danger" data-action="trash-letter" data-letter-id="${escapeHtml(letter.id)}" data-letter-status="${escapeHtml(letter.status)}" ${pending ? 'disabled aria-busy="true"' : ''}>Descartar</button>`;
    const threadItems = [...new Map((data.thread || []).filter(item => item?.id).map(item => [String(item.id), item])).values()];
    const renderThreadItem = item => {
      const active = String(item.id) === String(letter.id);
      const originalBody = String(item.body || '');
      const excerpt = plainTextFromHtml(originalBody).replace(/\s+/g, ' ').trim();
      const truncated = excerpt.length > 220;
      const previewText = truncated ? `${excerpt.slice(0, 220).trimEnd()}…` : excerpt;
      const imageNotice = /<img\b/i.test(originalBody) ? '<span class="conversation-preview-media">▧ Incluye imagen adjunta</span>' : '';
      const editAction = item.status === 'sent' && item.sender_id === state.user?.id
        ? `<button class="btn btn-ghost btn-small" data-action="edit-sent-letter" data-letter-id="${escapeHtml(item.id)}">Editar</button>` : '';
      return `<article class="conversation-item ${active ? 'is-active' : ''}" data-thread-letter="${escapeHtml(item.id)}"><div class="conversation-head"><span>${escapeHtml(item.senderName || 'Remitente')} → ${escapeHtml(item.recipientName || 'Destinatario')}</span>${renderDateTime(item.sent_at || item.created_at, { timeZone: state.settings?.time_zone })}</div><h3>${escapeHtml(item.title || 'Sin título')}</h3><div class="letter-body conversation-preview-text">${escapeHtml(previewText || 'Esta carta no contiene texto.')}</div>${imageNotice}<div class="letter-actions no-print">${editAction}<button class="btn btn-ghost btn-small conversation-open-button" data-action="open-letter" data-letter-id="${escapeHtml(item.id)}" ${active ? 'disabled aria-current="page"' : ''}>${active ? 'Carta abierta' : 'Abrir carta'}</button></div></article>`;
    };
    const threadBoundary = Math.min(threadItems.length, Math.max(0, Number(data.threadLoadedOlderCount || 0)));
    const olderTimeline = threadItems.slice(0, threadBoundary).map(renderThreadItem).join('');
    const newerTimeline = threadItems.slice(threadBoundary).map(renderThreadItem).join('');
    const paper = `<article class="letter-paper" id="printable-letter"><div class="letter-paper-inner"><span class="eyebrow">${isDraft ? 'Borrador privado' : 'Correspondencia personal'}</span><h2>${escapeHtml(letter.title || 'Sin título')}</h2><div class="letter-byline"><span>De: ${senderName}</span><span>Para: ${recipientName}</span>${renderDateTime(letter.sent_at || letter.created_at, { timeZone: state.settings?.time_zone })}${!isDraft ? `<span class="delivery-status">${deliveryStatusMarkup}</span>` : ''}</div><div class="letter-body">${renderLetterBodyHtml(letter.body || '', { zoomable: true })}</div><p class="letter-signature">Con cariño, ${senderName}</p></div></article>`;
    const threadCount = threadItems.length;
    const threadPager = data.threadHasMore
      ? `<div class="thread-pagination" data-pagination-sentinel><button class="btn btn-ghost btn-small" type="button" data-action="load-older-thread" ${data.threadLoading ? 'disabled aria-busy="true"' : ''}>${data.threadLoading ? 'Cargando cartas anteriores…' : '↑ Cargar cartas anteriores'}</button><span>${threadCount} cargadas</span></div>`
      : '';
    return `<div class="page-heading"><div><span class="eyebrow">${isDraft ? 'En preparación' : 'Una carta recibida o enviada'}</span><h2>${escapeHtml(letter.title || 'Sin título')}</h2><p>${isDraft ? 'Este borrador solo tú puedes verlo.' : `${senderName} · ${renderDateTime(letter.sent_at || letter.created_at, { timeZone: state.settings?.time_zone })} · ${deliveryStatusMarkup}`}</p></div><button class="btn btn-ghost" data-action="back-to-list">← Volver</button></div>${paper}${purgeNotice}<div class="letter-actions">${actions}${!isDraft && !letter.isInTrash ? `<button class="btn btn-primary" data-action="reply-letter" data-letter-id="${escapeHtml(letter.id)}">↩ Responder</button>` : ''}</div>${threadItems.length > 1 || data.threadHasMore ? `<section class="panel conversation-panel"><div class="section-head conversation-section-head"><div><span class="eyebrow">Hilo completo</span><h3>Esta correspondencia</h3></div><span class="conversation-count">${threadCount} ${threadCount === 1 ? 'carta' : 'cartas'}</span></div><div class="conversation-list">${olderTimeline}${threadPager}${newerTimeline}</div></section>` : ''}`;
}

export function renderNotifications(view, state) {
    const items = state.notifications || [];
    const markup = items.length ? `<ul class="notification-list">${items.map(item => {
      const notificationId = escapeHtml(item.id);
      const letterId = escapeHtml(item.letter_id || item.letterId || '');
      const message = escapeHtml(item.message || 'Tienes una novedad en tu correspondencia.');
      const stamp = renderLetterStamp(item, item.notification_type?.includes('reply') ? '↩' : '✉', 'notification-type-icon', 'span');
      const readAction = item.read_at ? '' : `<button class="btn btn-ghost" type="button" data-action="read-notification" data-notification-id="${notificationId}">Marcar leída</button>`;
      return `<li class="notification-item ${item.read_at ? '' : 'unread'}"><button class="notification-open" type="button" data-action="open-notification" data-notification-id="${notificationId}" data-letter-id="${letterId}">${stamp}<span class="notification-content"><span class="notification-message">${message}</span><small>${renderDateTime(item.created_at, { time: true, timeZone: state.settings?.time_zone })}</small></span></button>${readAction}</li>`;
    }).join('')}</ul>` : view.emptyState('♧', 'Todo está en calma', 'Cuando llegue una carta o una respuesta, aparecerá aquí.');
    const pagination = view.renderPagination(state.notificationPagination, 'load-more-notifications', 'notificaciones');
    return `<div class="page-heading"><div><span class="eyebrow">Avisos del buzón</span><h2>Notificaciones</h2><p>Solo las novedades de tu correspondencia.</p></div></div>${markup}${pagination}`;
}
