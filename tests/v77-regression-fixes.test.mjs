import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('el lightbox centra ópticamente la X y bloquea el scroll de fondo en móvil', async () => {
  const lightbox = await read('assets/js/utils/image-lightbox.js');
  const css = await read('assets/css/correspondence.css');
  assert.match(lightbox, /closeGlyph\.className = 'letter-image-lightbox-close-glyph'/);
  assert.match(lightbox, /body\.style\.position = 'fixed'/);
  assert.match(lightbox, /body\.style\.top = `-\$\{scrollY\}px`/);
  assert.match(lightbox, /html\.style\.overflow = 'hidden'/);
  assert.match(lightbox, /window\.scrollTo\(\{ left: 0, top: scrollY, behavior: 'instant' \}\)/);
  assert.match(lightbox, /touchmove/);
  assert.match(css, /\.letter-image-lightbox-close\s*\{[\s\S]*display: flex;[\s\S]*align-items: center;[\s\S]*justify-content: center;/);
  assert.match(css, /\.letter-image-lightbox-close-glyph[\s\S]*transform: translateY\(-2px\)/);
  assert.match(css, /\.letter-image-lightbox\s*\{[\s\S]*overscroll-behavior: none/);
});

test('la cabecera móvil restaura el título de sección anterior, sin reemplazarlo por marca/pestaña', async () => {
  const view = await read('assets/js/views/app-view.js');
  const css = await read('assets/css/app.css');
  assert.match(view, /<h1 id="page-heading" tabindex="-1"><span class="topbar-desktop-title">\$\{escapeHtml\(pageLabel\)\}<\/span><\/h1>/);
  assert.doesNotMatch(view, /topbar-mobile-title|mobilePageLabel/);
  assert.doesNotMatch(css, /topbar-mobile-title|topbar-mobile-section|topbar-mobile-separator/);
});

test('la sincronización permite crear un borrador vacío solo durante la preparación de medios', async () => {
  const sync = await read('assets/js/services/draft-sync-service.js');
  const edge = await read('supabase/functions/letters-api/index.ts');
  const draftCreateStart = edge.indexOf("case 'draft:create':");
  const draftSaveStart = edge.indexOf("case 'draft:save':", draftCreateStart);
  const createCase = edge.slice(draftCreateStart, draftSaveStart);
  assert.match(sync, /allowEmptyForMedia \? \{ allowEmptyForMedia: true \} : \{\}/);
  assert.match(createCase, /body\.allowEmptyForMedia !== true/);
  assert.match(createCase, /rpc<unknown>\('create_letter_draft'/);
  assert.match(createCase, /if \(letterImagePaths\(html\)\.length\) throw new Error\('LETTER_IMAGE_PATH_INVALID'\)/);
  assert.match(edge, /if \(\['draft:create', 'draft:save'\]\.includes\(action\)\) return 'draft'/);
});

test('el límite de autoguardado queda separado y acotado a 90 escrituras por minuto', async () => {
  const migration = await read('supabase/migrations/20261211065552_separate_draft_autosave_rate_limit.sql');
  const edge = await read('supabase/functions/letters-api/index.ts');
  assert.match(migration, /'letter_list', 'read', 'write', 'security', 'draft'/);
  assert.match(migration, /when 'draft' then v_limit := 90/);
  assert.match(migration, /p_action_group not in \('letter_list', 'read', 'write', 'security', 'draft'\)/);
  assert.match(edge, /if \(\['draft:create', 'draft:save'\]\.includes\(action\)\) return 'draft'/);
  assert.match(edge, /DRAFT_SYNC_MIN_SPACING_MS|draft:create/);
});

test('el teléfono E.164 se normaliza correctamente en el backend y no conserva regex escapadas de forma incorrecta', async () => {
  const edge = await read('supabase/functions/letters-api/index.ts');
  const section = edge.slice(edge.indexOf("case 'profile:contact:update':"), edge.indexOf("case 'profile:rename':"));
  assert.match(section, /rawPhone\.replace\(/);
  assert.match(section, /\/\[\\s\(\)\.\-\]\/g/);
  assert.match(section, /!\/\^\\\+\[1-9\]\\d\{7,14\}\$\//);
  assert.match(section, /whatsapp_phone_e164: phone \|\| null/);
  assert.match(section, /whatsapp_phone_shared: shareWithPartner/);
});

test('la primera imagen siempre deja un párrafo editable debajo', async () => {
  const controller = await read('assets/js/controllers/draft-controller.js');
  const start = controller.indexOf('async addLetterImage');
  const end = controller.indexOf('async saveDraft', start);
  const method = controller.slice(start, end);
  assert.match(method, /let nextParagraph = image\.nextElementSibling/);
  assert.match(method, /nextParagraph = document\.createElement\('p'\)/);
  assert.match(method, /nextParagraph\.append\(document\.createElement\('br'\)\)/);
  assert.match(method, /this\._letterImageInsertionRange = nextRange\.cloneRange\(\)/);
});

test('el aviso inicial de WhatsApp ofrece configurar el número o continuar después', async () => {
  const settings = await read('assets/js/controllers/settings-controller.js');
  const view = await read('assets/js/views/settings-view.js');
  assert.match(settings, /promptWhatsAppSetupIfNeeded\(owner\)/);
  assert.match(settings, /this\._whatsappSetupPromptedSessionId === sessionId/);
  assert.match(settings, /confirmLabel: 'Agregar mi número'/);
  assert.match(settings, /cancelLabel: 'Ahora en otro momento'/);
  assert.match(settings, /await this\.openRoute\('settings', true, \{ focus: false \}\)/);
  assert.match(settings, /\.whatsapp-contact-card/);
  assert.match(view, /class="setting-card whatsapp-contact-card"/);
});
