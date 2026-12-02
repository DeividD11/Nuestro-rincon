import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('las seis carpetas muestran contexto semántico con modificador propio', async () => {
  const view = await read('../assets/js/views/correspondence-view.js');
  for (const route of ['inbox', 'sent', 'drafts', 'favorites', 'archive', 'trash']) {
    assert.ok(view.includes(`${route}: ['`), `Falta la descripción de la carpeta ${route}`);
  }
  assert.match(view, /class=\"folder-context folder-\$\{state\.route\}\"/);
  assert.match(view, /folder-context-icon\" aria-hidden=\"true/);
});

test('el control de descarte masivo está disponible en Borradores y conserva Escribir carta', async () => {
  const view = await read('../assets/js/views/correspondence-view.js');
  assert.match(view, /state\.route === 'drafts'/);
  assert.match(view, /data-action=\"delete-all-drafts\"/);
  assert.match(view, /Descartar todos los borradores/);
  assert.match(view, /href=\"#\/write\" data-route=\"write\"/);
  assert.match(view, /disabled aria-busy=\"true\"/);
});

test('el descarte masivo confirma el alcance y no purga permanentemente los borradores remotos', async () => {
  const clicks = await read('../assets/js/controllers/app-click-handler.js');
  const draft = await read('../assets/js/controllers/draft-controller.js');
  const service = await read('../assets/js/services/local-drafts.js');
  const bulkService = await read('../assets/js/services/draft-bulk-actions-service.js');
  const navigation = await read('../assets/js/controllers/navigation-controller.js');
  assert.match(clicks, /Los borradores guardados en tu cuenta se moverán a Papelera/);
  assert.match(clicks, /No se eliminará definitivamente ninguna carta/);
  assert.match(clicks, /ediciones temporales de cartas ya enviadas no se modificarán/);
  const bulk = draft.slice(draft.indexOf('async discardAllDrafts'), draft.indexOf('async discardDuplicateDrafts'));
  assert.match(bulk, /getLocalDraftsForUserStrict\(userId\)/);
  assert.match(bulk, /this\.draftSyncQueue\.enqueue\(this\.draftSyncQueueKey\(\)/);
  assert.match(bulk, /Promise\.allSettled\(pendingLocalWrites\)/);
  assert.match(navigation, /_pendingLocalDraftPersists\.add\(pendingReplyPersist\)/);
  assert.match(bulk, /moveDraftsToTrashInBatches\(this\.repository, remoteIds/);
  assert.match(bulkService, /repository\.trashDrafts\(batch, \{ signal: options\.signal \}\)/);
  assert.match(bulk, /deleteLocalDraftsStrict\(safeLocalKeys\)/);
  assert.doesNotMatch(bulk, /repository\.purgeMany|repository\.purge\(/);
  assert.ok(service.includes('export async function deleteLocalDraftsStrict(keys = [])'));
  assert.match(service, /db\.transaction\(STORE, 'readwrite'\)/);
});

test('todos los estados de enlace reciben text-decoration none desde la última hoja global', async () => {
  const css = await read('../assets/css/ux-performance.css');
  assert.match(css, /a,\s*a:link,\s*a:visited,\s*a:hover,\s*a:focus,\s*a:active\s*\{\s*text-decoration:\s*none;/);
});
