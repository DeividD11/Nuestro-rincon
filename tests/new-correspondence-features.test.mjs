import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeWhatsAppPhone, createWhatsAppNoticeUrl } from '../assets/js/services/whatsapp-notice.js';
import { assertSettingsResponse, assertWhatsAppContactResponse } from '../assets/js/utils/api-contracts.js';
import { renderList } from '../assets/js/views/correspondence-view.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const minimalView = {
  emptyState: (_icon, title) => `<div class="empty-state">${title}</div>`,
  renderPagination: () => '',
  letterCard: item => `<article data-id="${item.id}"></article>`
};

test('el botón de descartar borradores solo aparece cuando hay borradores efectivos', async () => {
  const base = {
    route: 'drafts', routeLoading: false, letters: [], localReplyDrafts: [],
    localDraftPreview: null, pagination: { hasMore: false }, search: ''
  };
  const empty = renderList(minimalView, base);
  assert.doesNotMatch(empty, /data-action="delete-all-drafts"/);
  assert.match(empty, /data-route="write"/);

  const remote = renderList(minimalView, { ...base, letters: [{ id: 'draft-1', status: 'draft' }] });
  assert.match(remote, /data-action="delete-all-drafts"/);

  const correspondence = await read('assets/js/views/correspondence-view.js');
  assert.match(correspondence, /\(state\.localReplyDrafts \|\| \[\]\)\.length > 0/);
  assert.match(correspondence, /Boolean\(state\.localDraftPreview\)/);

  const loading = renderList(minimalView, { ...base, routeLoading: true, letters: [{ id: 'stale', status: 'draft' }] });
  assert.doesNotMatch(loading, /data-action="delete-all-drafts"/);
});

test('los números de WhatsApp se normalizan a E.164 y se rechazan formatos ambiguos', () => {
  assert.equal(normalizeWhatsAppPhone(' +57 (300) 123-4567 '), '+573001234567');
  assert.equal(normalizeWhatsAppPhone('+573001234567'), '+573001234567');
  assert.equal(normalizeWhatsAppPhone('3001234567'), '');
  assert.equal(normalizeWhatsAppPhone('+0123456789'), '');
  assert.equal(normalizeWhatsAppPhone('+123'), '');
});

test('el aviso WhatsApp distingue carta y respuesta sin filtrar contenido privado', () => {
  const letter = createWhatsAppNoticeUrl('+573001234567', 'letter');
  const reply = createWhatsAppNoticeUrl('+573001234567', 'reply');
  assert.match(letter, /^https:\/\/wa\.me\/573001234567\?text=/);
  assert.match(decodeURIComponent(letter), /te acabo de escribir una carta/);
  assert.match(decodeURIComponent(reply), /acabo de responder tu carta/);
  assert.notEqual(letter, reply);
  assert.equal(createWhatsAppNoticeUrl('3001234567', 'letter'), '');
  assert.doesNotMatch(decodeURIComponent(letter), /título|contenido|secreto/i);
});

test('los contratos aceptan solo la forma esperada para teléfonos y consentimiento', () => {
  const validProfile = {
    whatsappPhone: '+573001234567',
    whatsappPhoneShared: true,
    partnerWhatsAppPhone: null
  };
  assert.equal(assertWhatsAppContactResponse({ profile: validProfile }).profile.whatsappPhoneShared, true);
  assert.equal(assertSettingsResponse({
    settings: { theme: 'system', time_zone: 'America/Bogota' },
    profile: validProfile
  }).profile.whatsappPhone, '+573001234567');
  assert.throws(() => assertWhatsAppContactResponse({ profile: { ...validProfile, whatsappPhoneShared: 'true' } }), /confirmar/i);
  assert.throws(() => assertWhatsAppContactResponse({ profile: { ...validProfile, whatsappPhone: '3001234567' } }));
  assert.throws(() => assertSettingsResponse({ settings: {}, profile: { whatsappPhoneShared: 1 } }));
});

test('la navegación móvil vuelve a mostrar el título normal de la sección', async () => {
  const source = await read('assets/js/views/app-view.js');
  assert.match(source, /<h1 id="page-heading" tabindex="-1"><span class="topbar-desktop-title">\$\{escapeHtml\(pageLabel\)\}<\/span><\/h1>/);
  assert.doesNotMatch(source, /topbar-mobile-title|NUESTRO RINCÓN.*mobilePageLabel/);
});

test('el lector convierte imágenes firmadas en controles ampliables sin cambiar exportaciones', async () => {
  const imageRenderer = await read('assets/js/utils/letter-images.js');
  const correspondence = await read('assets/js/views/correspondence-view.js');
  const handler = await read('assets/js/controllers/app-click-handler.js');
  const lightbox = await read('assets/js/utils/image-lightbox.js');
  assert.match(correspondence, /renderLetterBodyHtml\(letter\.body \|\| '', \{ zoomable: true \}\)/);
  assert.match(imageRenderer, /if \(hasSource && zoomable\)/);
  assert.match(imageRenderer, /trigger\.dataset\.action = 'open-letter-image'/);
  assert.match(handler, /case 'open-letter-image'/);
  assert.match(lightbox, /getPrivateMediaReadUrl\(/);
  assert.match(lightbox, /dialog\.showModal\(\)/);
  assert.doesNotMatch(await read('assets/js/services/draft-export-service.js'), /zoomable: true/);
});

test('cartas y respuestas permiten contenido compuesto únicamente por imágenes privadas válidas', async () => {
  const persistence = await read('assets/js/services/draft-persistence-service.js');
  const draftController = await read('assets/js/controllers/draft-controller.js');
  const sync = await read('assets/js/services/draft-sync-service.js');
  const letterController = await read('assets/js/controllers/letter-controller.js');
  const edge = await read('supabase/functions/letters-api/index.ts');
  assert.match(persistence, /hasText \|\| hasPrivateLetterImage/);
  assert.match(draftController, /saveDraft\(true, \{ allowEmptyForMedia: true, manual: true \}\)/);
  assert.match(sync, /allowEmptyForMedia \? \{ allowEmptyForMedia: true \} : \{\}/);
  assert.match(letterController, /hasDraftBody\(editor\?\.body \|\| ''\)/);
  assert.match(edge, /case 'reply':[\s\S]*?stripTags\(html\)\.replace\(\/&nbsp;\/g, ' '\)\.trim\(\) && !letterImagePaths\(html\)\.length/);
  assert.match(edge, /body\.allowEmptyForMedia !== true/);
});

test('el perfil solo revela el teléfono de la pareja después de su consentimiento', async () => {
  const edge = await read('supabase/functions/letters-api/index.ts');
  const migration = await read('supabase/migrations/20261211063843_whatsapp_contact_sharing.sql');
  const settings = await read('assets/js/views/settings-view.js');
  const controller = await read('assets/js/controllers/letter-controller.js');
  assert.match(edge, /whatsapp_phone_shared: 'eq\.true'/);
  assert.match(edge, /partnerProfile\?\.whatsapp_phone_shared === true/);
  assert.match(edge, /case 'profile:contact:update'/);
  assert.match(migration, /whatsapp_phone_shared boolean not null default false/);
  assert.match(migration, /whatsapp_phone_shared = false or whatsapp_phone_e164 is not null/);
  assert.match(settings, /id="whatsapp-contact-form"/);
  assert.match(settings, /name="shareWithPartner"/);
  assert.match(controller, /await this\.promptWhatsAppNotice\(owner, whatsappNoticeKind\)/);
  assert.match(controller, /const settingsResult = await this\.repository\.settings\(\)/);
  assert.match(controller, /quedado obsoleto si la otra persona retiró su consentimiento/);
  assert.match(controller, /window\.location\.assign\(url\)/);
  assert.match(controller, /El aviso no se enviará hasta que lo confirmes dentro de WhatsApp/);
});
