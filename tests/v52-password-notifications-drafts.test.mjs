import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NavigationController } from '../assets/js/controllers/navigation-controller.js';
import { DraftController } from '../assets/js/controllers/draft-controller.js';
import { deduplicateDraftRecords, buildDraftArchiveHtml } from '../assets/js/services/draft-export-service.js';
import { draftContentFingerprint } from '../assets/js/utils/draft-identity.js';
import { formatDate } from '../assets/js/utils/format.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

function draft(id, body = '<p>Texto de prueba</p>', createdAt = '2026-11-29T10:00:00Z', extra = {}) {
  return {
    id,
    status: 'draft',
    title: 'Una carta para ti',
    body,
    creation_request_id: `request-${id}`,
    created_at: createdAt,
    updated_at: createdAt,
    ...extra
  };
}

test('36 copias remotas con contenido idéntico se representan como una sola creación', () => {
  const items = Array.from({length: 36}, (_, index) => draft(`draft-${index}`, '<p>El mismo texto</p>', `2026-11-29T10:${String(index).padStart(2,'0')}:00Z`));
  const visible = NavigationController.prototype.uniqueLetters.call({}, items, {drafts:true});
  const exported = deduplicateDraftRecords(items, []);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].id, 'draft-35', 'Se conserva el borrador más reciente entre las copias equivalentes.');
  assert.equal(exported.length, 1);
  assert.equal(items.length, 36, 'La deduplicación de presentación no elimina los registros originales.');
});

test('la deduplicación conserva borradores realmente distintos y distingue respuestas por carta padre', () => {
  const first = draft('a', '<p>Hola</p>');
  const second = draft('b', '<p>Otro contenido</p>');
  const replyA = draft('c', '<p>Respuesta igual</p>', '2026-11-29T10:03:00Z', {reply_to_letter_id:'parent-a'});
  const replyB = draft('d', '<p>Respuesta igual</p>', '2026-11-29T10:04:00Z', {reply_to_letter_id:'parent-b'});
  const result = deduplicateDraftRecords([first, second, replyA, replyB], []);
  assert.equal(result.length, 4);
  assert.notEqual(draftContentFingerprint(replyA), draftContentFingerprint(replyB));
});

test('la exportación excluye los buffers de edición enviada y combina locales con remotos sin repetir contenido', () => {
  const remote = draft('remote-1', '<p>Ya sincronizado</p>');
  const locals = [
    {key:'u:one', title:'Una carta para ti', body:'<p>Ya sincronizado</p>', creationRequestId:'local-request-1', savedAt:'2026-11-29T10:01:00Z'},
    {key:'u:two', title:'Edición de una enviada', body:'<p>No es borrador</p>', editingSent:true, savedAt:'2026-11-29T10:02:00Z'},
    {key:'u:three', title:'Solo local', body:'<p>Sincronizar luego</p>', creationRequestId:'local-request-3', savedAt:'2026-11-29T10:03:00Z'}
  ];
  const result = deduplicateDraftRecords([remote], locals);
  assert.equal(result.length, 2);
  assert.equal(result.some(item => item.editingSent === true), false);
  assert.equal(result.some(item => item.title === 'Solo local'), true);
});

test('el archivo de borradores es autónomo, incluye las imágenes preparadas y conserva fecha con hora', () => {
  const html = buildDraftArchiveHtml([
    {...draft('a'), exportBody:'<p>Contenido</p><img src="data:image/png;base64,AAAA" alt="Imagen adjunta">'}
  ], new Date('2026-11-29T15:00:00Z'));
  assert.match(html, /Nuestro Rincón · Borradores/);
  assert.match(html, /data:image\/png;base64,AAAA/);
  assert.match(html, /Borrador 1 de 1/);
  assert.match(html, /2026/);
  assert.match(html, /@media print/);
  assert.doesNotMatch(html, /https?:\/\/.*(?:jsdelivr|unpkg|cdnjs)/i);
});

test('los buffers de edición enviada nunca se encolan ni se guardan como emergencia sincronizable', async () => {
  const controller = Object.assign(Object.create(DraftController.prototype), {
    persistEmergencyDraft() { throw new Error('No debe persistirse como emergencia'); },
    hasDraftBody() { throw new Error('No debe validarse como borrador'); },
    discardedLocalDraftKeys: new Set(),
    discardedDraftIds: new Set()
  });
  assert.doesNotThrow(() => controller.queueDraftSync({editingSent:true, letterId:'sent-1', body:'<p>Edición</p>'}, 'user:edit-sent:sent-1'));
  const enqueued = await controller.enqueueDraftSync({editingSent:true, letterId:'sent-1'}, 'user:edit-sent:sent-1');
  assert.deepEqual(enqueued, {status:'edit_buffer_only'});
});

test('el servicio de persistencia también rechaza buffers de edición enviada en la copia de emergencia', async () => {
  const persistence = await read('../assets/js/services/draft-persistence-service.js');
  const sync = await read('../assets/js/services/draft-sync-service.js');
  const drafts = await read('../assets/js/controllers/draft-controller.js');
  assert.match(persistence, /editor\.editingSent === true/);
  assert.match(sync, /initialSnapshot\.editingSent === true/);
  assert.match(drafts, /snapshot\?\.editingSent === true\) return;/);
  assert.match(drafts, /if \(!draft \|\| draft\.editingSent === true\) continue;/);
});

test('mostrar contraseña está disponible en los formularios y no envía el formulario', async () => {
  const helper = await read('../assets/js/utils/password-visibility.js');
  const view = await read('../assets/js/views/app-view.js');
  const clicks = await read('../assets/js/controllers/app-click-handler.js');
  assert.match(helper, /button\.type = 'button'/);
  assert.match(helper, /button\.dataset\.action = 'toggle-password'/);
  assert.match(helper, /aria-pressed/);
  assert.match(view, /enhancePasswordInputs\(this\.root\)/);
  assert.match(clicks, /case 'toggle-password'/);
  assert.match(clicks, /input\.type = visible \? 'text' : 'password'/);
});

test('las notificaciones son compactas, sin miniaturas remotas y con fecha y hora', async () => {
  const view = await read('../assets/js/views/correspondence-view.js');
  const match = view.match(/export function renderNotifications[\s\S]*?\n}/);
  assert.ok(match);
  assert.doesNotMatch(match[0], /<img\b/);
  assert.match(match[0], /formatDate\(item\.created_at\)/);
  const controller = await read('../assets/js/controllers/notification-controller.js');
  assert.match(controller, /activeIntervalMs: 5_000/);
  assert.match(controller, /idleIntervalMs: 15_000/);
});

test('la confirmación de preferencias comunica tema, zona horaria y notificaciones', async () => {
  const handler = await read('../assets/js/controllers/app-submit-handler.js');
  assert.match(handler, /Preferencias guardadas: tema/);
  assert.match(handler, /zona horaria y notificaciones/);
});

test('la fecha de cartas y respuestas contiene hora y minuto', () => {
  const value = formatDate('2026-11-29T15:07:00.000Z');
  assert.match(value, /\d{1,2}:\d{2}/);
  assert.match(value, /2026/);
});

test('el botón de imagen se reduce a icono en pantallas pequeñas y mantiene un área táctil accesible', async () => {
  const css = await read('../assets/css/app.css');
  assert.match(css, /@media\s*\(max-width:\s*560px\)[\s\S]*?\.app-shell \.image-tool-btn[^}]*min-width:44px/);
  assert.match(css, /\.app-shell \.editor-toolbar \.image-tool-btn[^}]*min-height:40px/);
});

test('la transición radial del tema es más lenta y el placeholder del editor tiene contraste en oscuro', async () => {
  const transition = await read('../assets/css/theme-transition.css');
  const css = await read('../assets/css/correspondence.css');
  assert.match(transition, /animation-duration:\s*1500ms/);
  assert.match(transition, /theme-circular-reveal 1500ms/);
  assert.match(css, /html\[data-theme="dark"\] \.letter-editor \.letter-image-upload-placeholder \.letter-image-placeholder\{color:#ffffff\}/);
  assert.match(css, /html\[data-theme="dark"\] \.letter-body \.letter-image-frame\.is-loading[\s\S]*?color:#ffffff/);
});

test('Borradores ofrece una única acción masiva llamada Descartar todos', async () => {
  const view = await read('../assets/js/views/correspondence-view.js');
  const clicks = await read('../assets/js/controllers/app-click-handler.js');
  assert.match(view, /data-action="discard-all-drafts"/);
  assert.match(view, />\$\{state\.draftBulkActionPending \? 'Descartando…' : 'Descartar todos'\}</);
  assert.doesNotMatch(view, /data-action="download-all-drafts"|Descargar todos/);
  assert.match(clicks, /case 'discard-all-drafts'/);
  assert.match(clicks, /confirmLabel: 'Descartar todos'/);
  assert.match(clicks, /this\.discardAllDrafts\(\)/);
});

test('el descarte masivo recorre todas las páginas remotas y conserva copias locales si falla el servidor', async () => {
  const draft = await read('../assets/js/controllers/draft-controller.js');
  const bulk = draft.slice(draft.indexOf('async discardAllDrafts'), draft.indexOf('async deleteAllTrash'));
  assert.match(bulk, /listLocalDraftsStrictForBulk\(userId\)/);
  assert.match(bulk, /repository\.list\('drafts', '', cursor, 100\)/);
  assert.match(bulk, /repository\.moveToTrash\(id\)/);
  assert.match(bulk, /deleteLocalDraftStrictForBulk\(key\)/);
  assert.match(bulk, /retryableLocalKeys\.add\(key\)/);
  assert.match(bulk, /draftSyncQueue\.enqueue\(this\.draftSyncQueueKey\(\)/);
  assert.doesNotMatch(bulk, /repository\.purge\(id\)/);
  assert.doesNotMatch(bulk, /status === 'sent'/);
});

test('la interfaz de visibilidad deja un solo control y oculta el revelado nativo del navegador', async () => {
  const helper = await read('../assets/js/utils/password-visibility.js');
  const css = await read('../assets/css/app-components.css');
  assert.match(helper, /controls\.slice\(1\)/);
  assert.match(helper, /duplicate\.remove\(\)/);
  assert.match(css, /::-ms-reveal[\s\S]*?display:none!important/);
  assert.match(css, /::-webkit-credentials-auto-fill-button/);
});

test('el texto de carga usa tinta oscura en tema claro y blanca en tema oscuro', async () => {
  const css = await read('../assets/css/correspondence.css');
  assert.match(css, /html\[data-theme=\"light\"\][\s\S]*?letter-image-placeholder\{color:#342c29\}/);
  assert.match(css, /html\[data-theme=\"dark\"\][\s\S]*?letter-image-placeholder\{color:#ffffff\}/);
  assert.doesNotMatch(css, /letter-image-placeholder\{color:#f3e7df\}/);
});

test('Descartar todos procesa todas las páginas y conserva copias locales cuando falla una retirada remota', async () => {
  const firstId = '11111111-1111-4111-8111-111111111111';
  const secondId = '22222222-2222-4222-8222-222222222222';
  const failedId = '33333333-3333-4333-8333-333333333333';
  const removedKeys = [];
  const movedIds = [];
  const openedRoutes = [];
  const feedback = { update() {}, success() {}, error() {}, info() {} };
  const controller = Object.assign(Object.create(DraftController.prototype), {
    _bulkDiscardingDrafts: false,
    session: { user: { id: 'user-1' } },
    state: {
      route: 'drafts', draftBulkActionPending: false, letters: [],
      localReplyDrafts: [], localStandaloneDrafts: [], localDraftPreview: null,
      dashboard: { drafts: 3 }, editor: null
    },
    pendingLetterActions: new Set(),
    discardedDraftIds: new Set(),
    discardedLocalDraftKeys: new Set(),
    draftIdentity: new Map(),
    localDraftKey: null,
    repository: {
      async list(folder, search, cursor) {
        assert.equal(folder, 'drafts');
        if (!cursor) return { items: [{ id: firstId, status: 'draft' }], hasMore: true, nextCursor: { id: secondId } };
        return { items: [{ id: secondId, status: 'draft' }], hasMore: false, nextCursor: null };
      },
      async moveToTrash(id) {
        movedIds.push(id);
        if (id === failedId) return { status: 'not_found' };
        return { status: 'trashed' };
      }
    },
    async listLocalDraftsStrictForBulk() {
      return [
        { key: 'user-1:remote', letterId: firstId, body: '<p>Remoto</p>' },
        { key: 'user-1:local', body: '<p>Solo local</p>' },
        { key: 'user-1:failed', letterId: failedId, body: '<p>Conservar si falla</p>' },
        { key: 'user-1:edit', editingSent: true, body: '<p>Buffer de edición</p>' }
      ];
    },
    async deleteLocalDraftStrictForBulk(key) { removedKeys.push(key); },
    hasDraftBody(body) { return String(body || '').replace(/<[^>]*>/g, '').trim().length > 0; },
    beginDraftBulkFeedback() { return feedback; },
    renderCurrentRoute() {},
    draftSyncQueue: { async enqueue(_key, operation) { return operation(); } },
    draftSyncQueueKey() { return 'queue'; },
    readEmergencyDraft() { return null; },
    localDraftKeyFor(value) { return `user-1:${value}`; },
    invalidateRouteCache() {},
    async openRoute(route) { openedRoutes.push(route); },
    pendingActionToast: null
  });

  const result = await controller.discardAllDrafts();
  assert.equal(result.status, 'partial');
  assert.equal(result.discarded, 3, 'Dos borradores remotos y uno local se descartan.');
  assert.equal(result.failed, 1);
  assert.deepEqual(movedIds.sort(), [firstId, secondId, failedId].sort());
  assert.deepEqual(removedKeys.sort(), ['user-1:local', 'user-1:remote']);
  assert.equal(controller.discardedLocalDraftKeys.has('user-1:failed'), false, 'La copia que no se pudo retirar sigue siendo editable/reintentable.');
  assert.equal(controller.discardedDraftIds.has(failedId), false);
  assert.equal(controller.state.draftBulkActionPending, false);
  assert.equal(controller._bulkDiscardingDrafts, false);
  assert.deepEqual(openedRoutes, ['drafts']);
});

test('un error al leer todas las páginas aborta sin mover borradores ni borrar copias locales', async () => {
  const remoteId = '44444444-4444-4444-8444-444444444444';
  let moved = 0;
  let deleted = 0;
  const feedback = { update() {}, success() {}, error() {}, info() {} };
  const controller = Object.assign(Object.create(DraftController.prototype), {
    _bulkDiscardingDrafts: false,
    session: { user: { id: 'user-1' } },
    state: { route: 'drafts', draftBulkActionPending: false, letters: [], localReplyDrafts: [], localStandaloneDrafts: [], localDraftPreview: null },
    pendingLetterActions: new Set(), discardedDraftIds: new Set(), discardedLocalDraftKeys: new Set(),
    repository: {
      async list() { throw new Error('NETWORK_UNAVAILABLE'); },
      async moveToTrash() { moved++; return { status: 'trashed' }; }
    },
    async listLocalDraftsStrictForBulk() { return [{ key: 'user-1:one', letterId: remoteId, body: '<p>Preservar</p>' }]; },
    async deleteLocalDraftStrictForBulk() { deleted++; },
    hasDraftBody(body) { return Boolean(String(body || '').replace(/<[^>]*>/g, '').trim()); },
    beginDraftBulkFeedback() { return feedback; },
    renderCurrentRoute() {},
    draftSyncQueue: { async enqueue(_key, operation) { return operation(); } },
    draftSyncQueueKey() { return 'queue'; },
    readEmergencyDraft() { return null; }
  });

  await assert.rejects(controller.discardAllDrafts(), /NETWORK_UNAVAILABLE/);
  assert.equal(moved, 0);
  assert.equal(deleted, 0);
  assert.equal(controller.discardedLocalDraftKeys.has('user-1:one'), false);
  assert.equal(controller.state.draftBulkActionPending, false);
});

test('enhancePasswordInputs es idempotente y elimina controles de visibilidad duplicados del mismo campo', async () => {
  const { enhancePasswordInputs } = await import('../assets/js/utils/password-visibility.js');
  class FakeElement {
    constructor(tagName) { this.tagName = tagName.toUpperCase(); this.children = []; this.parentNode = null; this.className = ''; this.dataset = {}; this.attributes = {}; }
    append(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      this.children.push(child); child.parentNode = this;
    }
    insertBefore(child, reference) {
      if (child.parentNode) child.parentNode.removeChild(child);
      const index = this.children.indexOf(reference);
      this.children.splice(index < 0 ? this.children.length : index, 0, child);
      child.parentNode = this;
    }
    removeChild(child) { const index = this.children.indexOf(child); if (index >= 0) this.children.splice(index, 1); child.parentNode = null; }
    remove() { this.parentNode?.removeChild(this); }
    closest(selector) {
      let current = this;
      while (current) {
        if (selector === '.password-control' && String(current.className).split(/\s+/).includes('password-control')) return current;
        current = current.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const matches = [];
      const walk = node => {
        for (const child of node.children) {
          if (selector === '.password-visibility-toggle' && String(child.className).split(/\s+/).includes('password-visibility-toggle')) matches.push(child);
          walk(child);
        }
      };
      walk(this);
      return matches;
    }
    setAttribute(name, value) { this.attributes[name] = value; }
  }
  const previousDocument = globalThis.document;
  const parent = new FakeElement('div');
  const input = new FakeElement('input');
  input.type = 'password';
  parent.append(input);
  const root = { querySelectorAll: selector => selector === 'input[type="password"]' ? [input] : [] };
  globalThis.document = { createElement: tag => new FakeElement(tag) };
  try {
    assert.equal(enhancePasswordInputs(root), 1);
    const wrapper = input.closest('.password-control');
    assert.ok(wrapper);
    const duplicate = new FakeElement('button');
    duplicate.className = 'password-visibility-toggle';
    wrapper.append(duplicate);
    assert.equal(wrapper.querySelectorAll('.password-visibility-toggle').length, 2);
    assert.equal(enhancePasswordInputs(root), 0);
    assert.equal(wrapper.querySelectorAll('.password-visibility-toggle').length, 1);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
