import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AppView } from '../assets/js/views/app-view.js';
import { LetterController } from '../assets/js/controllers/letter-controller.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const userId = '11111111-1111-4111-8111-111111111111';
const letterId = '22222222-2222-4222-8222-222222222222';

function card(item, state = {}) {
  return new AppView(null).letterCard({
    status: 'draft', title: 'Una carta pendiente', body: '<p>Texto para revisar.</p>',
    created_at: '2026-11-29T10:00:00.000Z', updated_at: '2026-11-29T10:00:00.000Z',
    ...item
  }, false, { user: { id: userId }, ...state });
}

test('las tarjetas de borradores sincronizados ofrecen revisar y enviar en sus acciones', () => {
  const markup = card({ id: letterId });
  const actions = markup.match(/<div class="letter-card-actions">([\s\S]*?)<\/div>/)?.[1] || '';
  assert.match(actions, /data-action="preview-send-draft"/);
  assert.match(actions, new RegExp(`data-letter-id="${letterId}"`));
  assert.match(actions, />Revisar y enviar<\/button>/);
  assert.ok(actions.indexOf('preview-send-draft') < actions.indexOf('edit-draft'));
});

test('las tarjetas de borradores solo locales abren la vista previa usando su clave privada', () => {
  const localDraftKey = `${userId}:new:local-preview`;
  const markup = card({ id: 'local:request-1', localDraftKey });
  const actions = markup.match(/<div class="letter-card-actions">([\s\S]*?)<\/div>/)?.[1] || '';
  assert.match(actions, /data-action="preview-send-draft"/);
  assert.match(actions, new RegExp(`data-local-draft-key="${localDraftKey.replaceAll(':', '\\:')}"`));
  assert.match(actions, />Revisar y enviar<\/button>/);
});

test('las respuestas locales guardadas también pueden revisarse antes de enviarse', () => {
  const localDraftKey = `${userId}:reply:local-preview`;
  const markup = card({ id: 'local:reply:request-2', localDraftKey, isReplyDraft: true, parentLetterId: letterId });
  assert.match(markup, /data-action="preview-send-draft"/);
  assert.match(markup, new RegExp(`data-local-draft-key="${localDraftKey.replaceAll(':', '\\:')}"`));
});

test('la vista previa local usa la copia privada del usuario y solicita sincronización manual', async () => {
  const localDraftKey = `${userId}:new:local-preview`;
  const controller = {
    session: { user: { id: userId } },
    state: {
      localDraftPreview: {
        id: 'local:request-1', localDraftKey, status: 'draft',
        title: 'Borrador local', body: '<p>Texto recuperado.</p>',
        creationRequestId: 'request-1', saved: true
      },
      localReplyDrafts: []
    },
    previewSend: async options => { controller.previewOptions = options; }
  };

  await LetterController.prototype.openLocalDraftForSend.call(controller, localDraftKey);
  assert.equal(controller.localDraftKey, localDraftKey);
  assert.equal(controller.state.editor.title, 'Borrador local');
  assert.equal(controller.state.editor.body, '<p>Texto recuperado.</p>');
  assert.equal(controller.state.editor.localOnly, true);
  assert.deepEqual(controller.previewOptions, { manual: true });
});

test('la vista previa local rechaza claves que no pertenecen a la cuenta activa', async () => {
  const controller = {
    session: { user: { id: userId } },
    state: { localDraftPreview: null, localReplyDrafts: [] },
    previewSend: async () => { throw new Error('No debería abrir la vista previa.'); }
  };
  await assert.rejects(
    LetterController.prototype.openLocalDraftForSend.call(controller, 'otra-cuenta:new:local-preview'),
    /No se pudo verificar la identidad del borrador local/
  );
});

test('la acción delega a la vista previa local cuando la tarjeta no tiene ID remoto y conserva la guarda de doble clic', async () => {
  const handler = await read('../assets/js/controllers/app-click-handler.js');
  assert.match(handler, /guardedLocalDraftKey = action === 'preview-send-draft'/);
  assert.match(handler, /`local:\$\{guardedLocalDraftKey\}`/);
  assert.match(handler, /this\.openLocalDraftForSend\(actionTarget\.dataset\.localDraftKey\)/);
  assert.match(handler, /else await this\.openLetterForSend\(actionTarget\.dataset\.letterId\)/);
});
