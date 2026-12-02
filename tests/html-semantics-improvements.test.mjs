import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderLogin, renderRegister, renderRecovery, renderRecoveryCode } from '../assets/js/views/auth-view.js';
import { renderSettings } from '../assets/js/views/settings-view.js';
import { letterCard } from '../assets/js/views/correspondence-view.js';
import { buildDraftArchiveHtml } from '../assets/js/services/draft-export-service.js';
import { getPrivateMediaReadUrl, getPrivateMediaOriginalReadUrl, isPrivateMediaTransformUrl } from '../assets/js/utils/dom.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

function makeView() {
  return { root: { innerHTML: '' }, avatarNodeCache: { hasSettingsPreview: () => false } };
}

test('los documentos de entrada y recuperación tienen estructura y encabezado principal legibles', async () => {
  const notFound = await read('../404.html');
  const entry = await read('../index.html');
  assert.match(notFound, /^<!doctype html>/i);
  assert.match(notFound, /<main>\s*<h1>Esta dirección no está disponible<\/h1>/);
  assert.match(notFound, /<a href="\.\/">Volver a Nuestro Rincón<\/a>/);
  assert.doesNotMatch(notFound, /http-equiv="refresh"/i, 'la página 404 no fuerza una redirección antes de permitir leer el contexto');
  assert.match(entry, /<html lang="es">/);
  assert.match(entry, /<div id="app" class="app-root">/);
  assert.doesNotMatch(entry, /<main\b/, 'la región main se incorpora al montar la vista dinámica');
  const readme = await read('../README.md');
  assert.doesNotMatch(readme, /<div\s+align=/i);
  assert.match(readme, /<p><img src="assets\/icons\/mark\.svg"/);
});

test('los formularios sensibles declaran POST y conservan las etiquetas visibles', async () => {
  const view = makeView();
  renderLogin(view);
  const login = view.root.innerHTML;
  renderRegister(view);
  const register = view.root.innerHTML;
  renderRecovery(view);
  const recovery = view.root.innerHTML;
  renderRecoveryCode(view, Array.from({ length: 10 }, (_, index) => `codigo-${index}`), { bundle: true });
  const recoveryExport = view.root.innerHTML;
  const settings = renderSettings(makeView(), {
    settings: {}, pushNotifications: {}, sessions: [], user: { username: 'persona' }, profile: null
  });
  const allMarkup = [login, register, recovery, recoveryExport, settings].join('\n');
  const forms = [...allMarkup.matchAll(/<form\b[^>]*>/g)].map(match => match[0]);
  assert.ok(forms.length >= 11);
  for (const form of forms) assert.match(form, /\bmethod="post"/i);
  assert.match(login, /<label for="login-identifier">Nombre de usuario<\/label>/);
  assert.match(login, /<label for="login-password">Contraseña<\/label>/);
  assert.doesNotMatch(allMarkup, /id="editor-title"[^>]*aria-label=/);
  assert.doesNotMatch(allMarkup, /id="profile-avatar-input"[^>]*aria-label=/);
  assert.match(recovery, /<div class="field" id="recovery-vault-code-field" hidden>\s*<label for="recovery-vault-code-select">[\s\S]*?<select id="recovery-vault-code-select"/);
  assert.doesNotMatch(recovery, /<label for="recovery-vault-code-select">[\s\S]{0,180}<select[^>]*hidden/);
  const submitHandler = await read('../assets/js/controllers/app-submit-handler.js');
  assert.match(submitHandler, /selectField\.hidden = false/);
});

test('las tarjetas de carta exponen un encabezado de nivel 3 y mantienen sus acciones', () => {
  const markup = letterCard(null, {
    id: 'letter-123', title: 'Una carta especial', status: 'sent',
    created_at: '2026-11-29T18:00:00.000Z', sender_id: 'sender-1', otherName: 'Persona querida'
  }, false, { user: { id: 'sender-1' } });
  assert.match(markup, /<article class="letter-card/);
  assert.match(markup, /<h3 class="letter-card-heading" aria-labelledby="letter-card-title-letter-123"><button[\s\S]*?<strong id="letter-card-title-letter-123">Una carta especial<\/strong>/);
  assert.match(markup, /data-action="open-letter" data-letter-id="letter-123"/);
  assert.match(markup, /<time datetime="2026-11-29T18:00:00\.000Z">/);
});

test('el editor y el diálogo de envío identifican sus encabezados sin anidar encabezados de igual nivel', async () => {
  const correspondence = await read('../assets/js/views/correspondence-view.js');
  const letterController = await read('../assets/js/controllers/letter-controller.js');
  assert.match(correspondence, /<section class="editor-shell" aria-labelledby="editor-section-heading">\s*<h3 id="editor-section-heading" class="sr-only">Editor de carta<\/h3>/);
  assert.match(letterController, /<h2 id="send-confirm-title">¿Enviar esta carta\?<\/h2>[\s\S]*?<article class="letter-paper"[\s\S]*?<h3 style=/);
  assert.doesNotMatch(letterController, /<main class="pdf-document-content">/, 'la exportación para imprimir ya usa el main raíz y no debe anidar otro main');
});

test('las fechas visibles y los estados de lectura usan time con datetime cuando hay una fecha válida', async () => {
  const correspondence = await read('../assets/js/views/correspondence-view.js');
  const settings = await read('../assets/js/views/settings-view.js');
  const exports = await read('../assets/js/services/draft-export-service.js');
  const letterController = await read('../assets/js/controllers/letter-controller.js');
  assert.match(correspondence, /return `<time datetime="\$\{escapeHtml\(parsed\.toISOString\(\)\)\}"/);
  assert.match(correspondence, /const deliveryStatusMarkup = letter\.readByRecipientAt[\s\S]*renderDateTime\(letter\.readByRecipientAt, \{ timeZone: state\.settings\?\.time_zone \}\)/);
  assert.match(settings, /hasta el <strong>\$\{renderDateTime\(invitation\.expiresAt, state\)\}<\/strong>/);
  assert.match(settings, /renderDateTime\(item\.last_seen_at, state\)/);
  assert.match(exports, /<time datetime="\$\{escapeHtml\(parsed\.toISOString\(\)\)\}"/);
  assert.match(exports, /<main>\$\{entries\}<\/main>/);
  assert.match(letterController, /function renderExportDateTime\([\s\S]*?<time datetime=/);
});

test('la exportación de borradores contiene una región principal y fechas semánticas', () => {
  const html = buildDraftArchiveHtml([
    {
      id: 'draft-1', status: 'draft', title: 'Carta de prueba',
      updated_at: '2026-11-29T18:00:00.000Z',
      exportBody: '<p>Contenido de la carta.</p>'
    }
  ], new Date('2026-11-29T18:30:00.000Z'));
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<main><article class="draft">/);
  assert.match(html, /<time datetime="2026-11-29T18:00:00\.000Z">/);
  assert.match(html, /<time datetime="2026-11-29T18:30:00\.000Z">/);
});

test('las rutas internas usan enlaces nativos y la delegación conserva el contrato data-route', async () => {
  const appView = await read('../assets/js/views/app-view.js');
  const correspondence = await read('../assets/js/views/correspondence-view.js');
  const handler = await read('../assets/js/controllers/app-click-handler.js');
  assert.match(appView, /<a class="btn btn-primary" href="#\/write" data-route="write">/);
  assert.match(appView, /<a class="btn btn-ghost" href="#\/home" data-route="home">/);
  assert.match(correspondence, /<a class="btn btn-primary" href="#\/write" data-route="write">/);
  assert.doesNotMatch(`${appView}\n${correspondence}`, /<button\b[^>]*data-route=/);
  assert.match(handler, /closest\('\[data-route\]'\)/);
  assert.match(handler, /event\.preventDefault\(\)[\s\S]*?this\.openRoute\(route, true/);
});

test('las imágenes mantienen alternativas textuales, dimensiones y rutas privadas transformadas', async () => {
  const clientSanitizer = await read('../assets/js/utils/dom.js');
  const imageController = await read('../assets/js/controllers/draft-controller.js');
  const imageProcessing = await read('../assets/js/services/image-processing.js');
  const core = await read('../supabase/functions/_shared/core.ts');
  const api = await read('../supabase/functions/letters-api/index.ts');
  const letterImages = await read('../assets/js/utils/letter-images.js');
  assert.match(imageController, /showTextInputDialog\([\s\S]*?Describe brevemente esta imagen/);
  assert.doesNotMatch(imageController, /window\.prompt\(/);
  assert.match(clientSanitizer, /export function showTextInputDialog/);
  assert.match(imageController, /image\.alt = imageAlt/);
  assert.match(imageController, /image\.width = dimensions\.width/);
  assert.match(imageController, /image\.height = dimensions\.height/);
  assert.match(imageProcessing, /export function getPreparedImageDimensions/);
  assert.match(clientSanitizer, /render\/image\/sign\/private-media/);
  assert.match(core, /node\.getAttribute\?\.\('alt'\)/);
  assert.match(core, /\['width', 'height'\]\.map/);
  assert.match(api, /const safeWidth = validDimension\(width\)/);
  assert.match(api, /const safeHeight = validDimension\(height\)/);
  assert.match(api, /alt="\$\{alt\}"\$\{dimensions\}/);
  assert.doesNotMatch(core, /getAttribute\?\.\('alt'\) \|\| 'Imagen adjunta'/);
  assert.doesNotMatch(letterImages, /image\.setAttribute\('alt', ''\)/);
});

test('los avatares declaran dimensiones y se conserva el contrato CSS de sesiones', async () => {
  const appView = await read('../assets/js/views/app-view.js');
  const settingsView = await read('../assets/js/views/settings-view.js');
  const settingsController = await read('../assets/js/controllers/settings-controller.js');
  assert.match(appView, /<img src="\$\{escapeHtml\(avatarUrl\)\}" alt="" width="256" height="256"/);
  assert.match(settingsView, /width="256"\s+height="256"/);
  assert.match(settingsView, /sessions-card-heading/);
  assert.match(settingsController, /image\.width = 256/);
  assert.match(settingsController, /image\.height = 256/);
});

test('el preconnect evita la resolución DNS duplicada y el tema conserva su inicialización temprana documentada', async () => {
  const index = await read('../index.html');
  assert.match(index, /rel="preconnect"/);
  assert.doesNotMatch(index, /rel="dns-prefetch"/);
  assert.match(index, /Intencionalmente síncrono: aplica el tema antes del primer render/);
  assert.match(index, /<script src="\.\/assets\/js\/theme-boot\.js"><\/script>/);
});

test('las notificaciones forman una lista y cada elemento conserva su acción accesible', async () => {
  const view = await read('../assets/js/views/correspondence-view.js');
  const start = view.indexOf('function renderNotifications');
  const end = view.indexOf('\nfunction ', start + 10);
  const section = view.slice(start, end > start ? end : undefined);
  assert.match(section, /<ul class="notification-list">[\s\S]*?<li class="notification-item/);
  assert.doesNotMatch(section, /<article class="notification-item/);
  assert.match(section, /<button class="notification-open" type="button" data-action="open-notification" data-notification-id=/);
  assert.match(section, /<button class="btn btn-ghost" type="button" data-action="read-notification"/);
  assert.match(section, /data-letter-id="\$\{letterId\}"/);
});

test('el shell privado no se indexa y la aplicación ofrece salto al contenido principal', async () => {
  const index = await read('../index.html');
  const appView = await read('../assets/js/views/app-view.js');
  const accessibility = await read('../assets/css/accessibility.css');
  assert.match(index, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(appView, /<a class="skip-link" href="#main-content">Saltar al contenido principal<\/a>/);
  assert.match(appView, /<main class="main-area" id="main-content" tabindex="-1"/);
  assert.match(accessibility, /\.skip-link:focus-visible/);
});

test('el conjunto de exportaciones completas contiene una sola región main y no anida regiones principales', async () => {
  const controller = await read('../assets/js/controllers/letter-controller.js');
  const exports = await read('../assets/js/services/draft-export-service.js');
  const printBlock = controller.slice(controller.indexOf("root = document.createElement('main')"), controller.indexOf('root.style.display', controller.indexOf("root = document.createElement('main')")));
  const downloadBlock = controller.slice(controller.indexOf('async downloadHtml'), controller.indexOf('downloadBlob', controller.indexOf('async downloadHtml')));
  assert.match(printBlock, /root = document.createElement\('main'\)/);
  assert.doesNotMatch(printBlock, /<main class="pdf-document-content">/);
  assert.equal((downloadBlock.match(/<main\b/g) || []).length, 1);
  assert.equal((downloadBlock.match(/<\/main>/g) || []).length, 1);
  assert.match(exports, /<main>\$\{entries\}<\/main>/);
});

test('las rutas privadas originales y transformadas se validan desde una única allowlist', async () => {
  const dom = await read('../assets/js/utils/dom.js');
  const events = await read('../assets/js/controllers/app-event-coordinator-controller.js');
  const view = await read('../assets/js/views/correspondence-view.js');
  const exportService = await read('../assets/js/services/draft-export-service.js');
  assert.match(dom, /export function getPrivateMediaReadUrl/);
  assert.match(dom, /storage\/v1\/object\/sign\/private-media/);
  assert.match(dom, /storage\/v1\/render\/image\/sign\/private-media/);
  assert.match(dom, /export function getPrivateMediaOriginalReadUrl/);
  assert.match(events, /getPrivateMediaOriginalReadUrl/);
  assert.doesNotMatch(events, /pathname\.startsWith\('\/storage\/v1\/object\/sign\/private-media/);
  assert.match(view, /getPrivateMediaReadUrl/);
  assert.match(exportService, /getPrivateMediaReadUrl/);
});

test('la allowlist de medios privados admite solo las dos rutas firmadas del proyecto', () => {
  const path = 'letters/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.webp';
  const original = `https://tiqbmuubpbmxqvtkcdhq.supabase.co/storage/v1/object/sign/private-media/${path}?token=read`;
  const transformed = `https://tiqbmuubpbmxqvtkcdhq.supabase.co/storage/v1/render/image/sign/private-media/${path}?token=read`;
  assert.equal(getPrivateMediaReadUrl(original), original);
  assert.equal(getPrivateMediaReadUrl(transformed), transformed);
  assert.equal(getPrivateMediaOriginalReadUrl(original), original);
  assert.equal(getPrivateMediaOriginalReadUrl(transformed), '');
  assert.equal(isPrivateMediaTransformUrl(transformed), true);
  assert.equal(isPrivateMediaTransformUrl(original), false);
  assert.equal(getPrivateMediaReadUrl(transformed.replace('https://', 'http://')), '');
  assert.equal(getPrivateMediaReadUrl(transformed.replace('tiqbmuubpbmxqvtkcdhq.supabase.co', 'attacker.example')), '');
  assert.equal(getPrivateMediaReadUrl(transformed.replace('/storage/v1/render/image/sign/private-media/', '/storage/v1/object/upload/sign/private-media/')), '');
  assert.equal(getPrivateMediaReadUrl(transformed.replace('?token=read', '#fragment')), '');
});

test('los iconos decorativos de navegación y Configuración se ocultan sin quitar el nombre de sus controles', async () => {
  const appView = await read('../assets/js/views/app-view.js');
  const settings = await read('../assets/js/views/settings-view.js');
  assert.match(appView, /<span class="nav-icon" aria-hidden="true">/);
  assert.match(appView, /data-action="open-notifications" aria-label="Notificaciones"/);
  assert.match(settings, /setting-card-icon[\s\S]*?aria-hidden="true"/);
  assert.match(settings, /session-device-icon" aria-hidden="true"/);
  assert.match(settings, /<button[^>]*data-action="revoke-session"[^>]*>Revocar<\/button>/);
});
