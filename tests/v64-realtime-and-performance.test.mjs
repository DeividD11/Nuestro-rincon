import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('el transporte de notificaciones no publica ni consume Broadcast público', async () => {
  const controller = await read('../assets/js/controllers/notification-controller.js');
  const repository = await read('../assets/js/repositories/letter-repository.js');
  const client = await read('../assets/js/services/api-client.js');
  const api = await read('../supabase/functions/letters-api/index.ts');
  const core = await read('../supabase/functions/_shared/core.ts');
  assert.doesNotMatch(controller, /NotificationRealtime|notificationRealtime|WebSocket/);
  assert.doesNotMatch(repository, /notifications:realtime|notificationRealtime/);
  assert.doesNotMatch(client, /notifications:realtime/);
  assert.doesNotMatch(api, /notifications:realtime|broadcastPublicRealtime|publishNotificationChanges|nr-notifications-v1/);
  assert.doesNotMatch(core, /broadcastPublicRealtime|realtime\/v1\/api\/broadcast/);
});

test('el polling autenticado es el transporte principal y conserva guardas de sesión y visibilidad', async () => {
  const controller = await read('../assets/js/controllers/notification-controller.js');
  assert.match(controller, /activeIntervalMs:\s*30_000/);
  assert.match(controller, /idleIntervalMs:\s*2\s*\*\s*60_000/);
  assert.match(controller, /idleAfterMs:\s*90_000/);
  assert.match(controller, /minRefreshGapMs:\s*15_000/);
  assert.match(controller, /enabled:\s*\(\)\s*=>\s*isCurrentSession\(this\.session, owner\)\s*&&\s*!readPendingRecovery\(\)\s*&&\s*!document\.hidden/);
  assert.match(controller, /task:\s*async\s*\(\)\s*=>\s*\{\s*await this\.refreshNotifications\(\)/);
  assert.match(controller, /onError: error => \{\s*if \(isCurrentSession\(this\.session, owner\) && error\?\.status === 401\) this\.forceLogout\(\);\s*\}/);
});

test('las miniaturas se firman en lotes pequeños y el backend valida sesión, participantes y ruta', async () => {
  const events = await read('../assets/js/controllers/app-event-coordinator-controller.js');
  const repo = await read('../assets/js/repositories/letter-repository.js');
  const apiClient = await read('../assets/js/services/api-client.js');
  const edge = await read('../supabase/functions/letters-api/index.ts');
  const storage = await read('../supabase/functions/_shared/storage.ts');
  assert.match(events, /splice\(0, 12\)/);
  assert.match(events, /this\.repository\.signLetterThumbnails\([\s\S]*?requests\.map/);
  assert.match(events, /this\.repository\.signLetterThumbnail\(payload, options\)/);
  assert.match(repo, /signLetterThumbnails\(items, options = \{\}\) \{ return this\.api\.letters\('media:sign-letter-thumbnails', \{ items \}, options\); \}/);
  assert.match(apiClient, /'media:sign-letter-thumbnails'/);
  assert.match(edge, /case 'media:sign-letter-thumbnails':[\s\S]*rawItems\.length > 16/);
  assert.match(edge, /or:\s*`\(sender_id\.eq\.\$\{userId\},recipient_id\.eq\.\$\{userId\}\)`/);
  assert.match(edge, /createPrivateThumbnailUrl\(item\.path, 3600\)/);
  assert.match(storage, /width: 96, height: 96, resize: 'cover', quality: 72/);
  assert.match(storage, /width: 256, height: 256, resize: 'cover', quality: 78/);
  assert.match(storage, /width: 1200, height: 1200, resize: 'contain', quality: 76/);
});

test('la conexión se prepara antes del primer recurso y CSP no habilita WebSocket Realtime', async () => {
  const index = await read('../index.html');
  assert.match(index, /rel="preconnect" href="https:\/\/tiqbmuubpbmxqvtkcdhq\.supabase\.co" crossorigin/);
  assert.match(index, /connect-src 'self' https:\/\/\*\.supabase\.co;/);
  assert.doesNotMatch(index, /wss:\/\/\*\.supabase\.co/);
  assert.match(index, /assets\/css\/ux-performance\.css/);
});

test('los select tienen una flecha propia con espacio real respecto al borde', async () => {
  const css = await read('../assets/css/ux-performance.css');
  assert.match(css, /appearance:\s*none/);
  assert.match(css, /padding-inline-end:\s*50px/);
  assert.match(css, /background-position:\s*right 16px center/);
  assert.match(css, /background-size:\s*14px 14px/);
  assert.match(css, /html\[data-theme="dark"\][\s\S]*background-image:[\s\S]*%23d1c1b5/);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]*padding-inline-end:\s*48px[\s\S]*background-position:\s*right 14px center/);
});

test('las operaciones largas actualizan el texto sin retirar el indicador de carga', async () => {
  const draft = await read('../assets/js/controllers/draft-controller.js');
  const settings = await read('../assets/js/controllers/settings-controller.js');
  const letter = await read('../assets/js/controllers/letter-controller.js');
  const submit = await read('../assets/js/controllers/app-submit-handler.js');
  assert.match(draft, /feedback\.update\('Comprimiendo y optimizando la imagen…'\)/);
  assert.match(draft, /feedback\.update\('Subiendo la imagen a tu espacio privado…'\)/);
  assert.match(draft, /feedback\.update\('Casi listo: cargando y verificando la imagen…'\)/);
  assert.match(settings, /feedback\.update\('Comprimiendo la foto para que cargue más rápido…'\)/);
  assert.match(settings, /feedback\.update\('Guardando tu nueva foto de perfil…'\)/);
  assert.match(letter, /feedback\.update\('Sincronizando el borrador con el servidor…'\)/);
  assert.match(letter, /feedback\.update\('Verificando la versión guardada y entregando tu carta…'\)/);
  assert.match(letter, /feedback\.update\('Enviando los cambios al servidor y comprobando la versión…'\)/);
  assert.match(submit, /actionFeedback\?\.update\('Acceso verificado\. Preparando tu espacio privado…'\)/);
  assert.match(letter, /await this\.openLetter\(editor\.letterId, true, null, \{ skipHistory: true \}\);\s*if \(!isCurrentSession\(this\.session, owner\)\) \{ feedback\.dismiss\(\); return null; \}\s*feedback\.success/);
});
