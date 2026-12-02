import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AppView } from '../assets/js/views/app-view.js';
import { NavigationController } from '../assets/js/controllers/navigation-controller.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';
const fileId = '33333333-3333-4333-8333-333333333333';
const imagePath = `letters/${userA}/${userB}/${fileId}.webp`;

const draft = (id, minutes, body = '<p>Una misma carta</p>') => ({
  id, sender_id: userA, recipient_id: null, reply_to_letter_id: null,
  status: 'draft', title: 'Una carta', body,
  created_at: new Date(Date.UTC(2026, 10, 29, 10, minutes)).toISOString(),
  updated_at: new Date(Date.UTC(2026, 10, 29, 10, minutes)).toISOString()
});

test('notification-type-icon reutiliza letter-stamp.has-image con primera imagen validada', () => {
  const view = new AppView(null);
  const markup = view.renderNotifications({
    notifications: [{
      id: 'notification-1', notification_type: 'letter_reply_received',
      read_at: null, created_at: '2026-11-29T10:30:00.000Z',
      message: 'Daniela respondió a tu carta',
      letterId: userA, id: userA, sender_id: userB,
      reply_to_letter_id: null, firstImagePath: imagePath
    }],
    notificationPagination: { hasMore: false, loadedCount: 1 }
  });
  assert.match(markup, /class="letter-stamp notification-type-icon has-image is-loading is-pending-source"/);
  assert.match(markup, new RegExp(`data-image-path="${imagePath.replaceAll('/', '\\/')}"`));
  assert.match(markup, /class="notification-content"/);
  assert.match(markup, /29 de nov de 2026/);
});

test('los borradores creados en una misma ráfaga se agrupan y conservan todos los IDs para descartar', () => {
  const items = Array.from({ length: 36 }, (_, index) => draft(`00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, Math.floor(index / 3)));
  const result = NavigationController.prototype.uniqueLetters.call({ state: { route: 'drafts' } }, items, 'drafts');
  assert.equal(result.length, 1);
  assert.equal(result[0].duplicateDraftCount, 36);
  assert.equal(result[0].duplicateLetterIds.length, 36);
  assert.equal(result[0].id, items.at(-1).id, 'se conserva el más reciente');
});

test('el agrupamiento no combina borradores iguales creados en días distintos ni respuestas', () => {
  const sameTitleBody = draft('00000000-0000-4000-8000-000000000001', 0);
  const later = { ...sameTitleBody, id: '00000000-0000-4000-8000-000000000002', created_at: '2026-11-30T10:00:00.000Z' };
  const reply = { ...sameTitleBody, id: '00000000-0000-4000-8000-000000000003', reply_to_letter_id: userB };
  const result = NavigationController.prototype.uniqueLetters.call({ state: { route: 'drafts' } }, [sameTitleBody, later, reply], 'drafts');
  assert.equal(result.length, 3);
  assert.ok(result.every(item => !item.duplicateDraftCount));
});

test('el descarte de duplicados admite la guarda del representante, pero bloquea otras operaciones', async () => {
  const draftController = await read('../assets/js/controllers/draft-controller.js');
  const body = draftController.slice(draftController.indexOf('async discardDuplicateDrafts'), draftController.indexOf('async discardLetter'));
  assert.match(body, /some\(id => !ids\.includes\(String\(id\)\)\)/);
  assert.match(body, /repository\.trashDrafts\(ids\)/);
  assert.match(body, /\['trashed', 'already_trashed'\]/);
  assert.match(body, /clearLocalDraftForLetter\(id/);
  assert.match(body, /this\.discardedDraftIds\.delete\(id\)/);
});

test('Papelera utiliza un endpoint bulk y actualiza los resultados por carta sin agotar el límite de seguridad', async () => {
  const repository = await read('../assets/js/repositories/letter-repository.js');
  const draftController = await read('../assets/js/controllers/draft-controller.js');
  const edge = await read('../supabase/functions/letters-api/index.ts');
  const rate = edge.slice(edge.indexOf('function actionRateGroup'), edge.indexOf('async function dispatchPushForLetter'));
  const purge = edge.slice(edge.indexOf("case 'purge:bulk'"), edge.indexOf("case 'purge':"));
  assert.match(repository, /purgeMany\(letterIds\).*purge:bulk/);
  assert.match(draftController, /repository\.purgeMany\(batch\)/);
  assert.match(purge, /confirm_letter_permanent_deletion/);
  assert.match(purge, /checkedLetter\(letterId, userId\)/);
  assert.match(purge, /pending_other_participant/);
  assert.match(rate, /'purge:bulk'/);
  assert.match(rate, /'media:sign-letter-image', 'media:sign-letter-thumbnail'/);
  assert.match(rate, /\) return 'read'/);
  assert.doesNotMatch(rate, /media:sign-letter-image', 'media:sign-letter-thumbnail', 'push:subscribe/);
});

test('el descarte bulk solo mueve borradores propios y rechaza cualquier ID que no sea UUID', async () => {
  const edge = await read('../supabase/functions/letters-api/index.ts');
  const bulk = edge.slice(edge.indexOf("case 'draft:trash:bulk'"), edge.indexOf("case 'restore'"));
  assert.match(bulk, /letter\.status !== 'draft'/);
  assert.match(bulk, /String\(letter\.sender_id\) !== userId/);
  assert.match(bulk, /move_letter_to_trash/);
  assert.match(bulk, /if \(ids\.some\(id => !\/\^\[0-9a-f-\]\{36\}\$\/i\.test\(id\)\)\) throw new Error\('INVALID_INPUT'\)/);
});

test('las imágenes de cartas y notificaciones cargan en segundo plano mediante URL firmada autenticada', async () => {
  const events = await read('../assets/js/controllers/app-event-coordinator-controller.js');
  const edge = await read('../supabase/functions/letters-api/index.ts');
  assert.match(events, /\.letter-stamp\[data-letter-id\]\[data-image-path\]/);
  assert.match(events, /repository\.signLetterThumbnail\(payload, options\)/);
  assert.match(edge, /firstImagePath: validImagePath \? path : null/);
  assert.match(edge, /select: 'id,title,body,sender_id,reply_to_letter_id'/);
});

test('el tema claro conserva la jerarquía visual oscura con superficies claras y contraste para cargas', async () => {
  const html = await read('../index.html');
  const css = await read('../assets/css/theme-light-polish.css');
  assert.match(html, /theme-light-polish\.css/);
  assert.match(css, /html\[data-theme="light"\]/);
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(css, /letter-image-placeholder-label/);
  assert.match(css, /-webkit-text-fill-color/);
  assert.match(css, /notification-type-icon/);
});
