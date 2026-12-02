import { getLocalDraftsForUserStrict } from './local-drafts.js';
import { sanitizeRichHtml, escapeHtml, beginActionToast, getPrivateMediaReadUrl } from '../utils/dom.js';
import { draftContentFingerprint } from '../utils/draft-identity.js';
import { resolveTimeZone } from '../utils/format.js';
import { startBlobDownload } from '../utils/blob-download.js';

const MAX_DRAFT_PAGES = 200;
const PAGE_SIZE = 100;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 18 * 1024 * 1024;

function timestamp(value) {
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function requestIdentity(item) {
  return String(item?.creation_request_id || item?.creationRequestId || '').trim();
}

function localIdentity(item) {
  const requestId = requestIdentity(item);
  if (item?.parentLetterId) return `reply:${item.parentLetterId}:${requestId || item.key || item.id || ''}`;
  return `letter:${item?.letterId || requestId || item?.key || item?.id || ''}`;
}

/**
 * Fusiona copias remotas y locales sin convertir un buffer de edición de una
 * carta enviada en un borrador ni exportar dos veces el mismo intento.
 */
export function deduplicateDraftRecords(remoteItems = [], localItems = []) {
  const remoteById = new Map();
  const remoteRequestIds = new Set();
  const remoteContent = new Set();

  for (const item of remoteItems) {
    if (!item || item.status !== 'draft' || !item.id) continue;
    const id = String(item.id);
    const previous = remoteById.get(id);
    if (!previous || timestamp(item.updated_at) >= timestamp(previous.updated_at)) remoteById.set(id, item);
    const requestId = requestIdentity(item);
    if (requestId) remoteRequestIds.add(requestId);
    const fingerprint = draftContentFingerprint(item);
    if (fingerprint) remoteContent.add(fingerprint);
  }

  const localsByIdentity = new Map();
  for (const item of localItems) {
    if (!item || item.editingSent === true || !String(item.body || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').trim()) continue;
    const id = String(item.letterId || '');
    const requestId = requestIdentity(item);
    if ((id && remoteById.has(id)) || (requestId && remoteRequestIds.has(requestId))) continue;
    const identity = localIdentity(item);
    const fingerprint = draftContentFingerprint({ ...item, status: 'draft' });
    if (fingerprint && remoteContent.has(fingerprint)) continue;
    if (!identity || identity.endsWith(':')) continue;
    const previous = localsByIdentity.get(identity);
    if (!previous || timestamp(item.savedAt || item.updated_at) >= timestamp(previous.savedAt || previous.updated_at)) {
      localsByIdentity.set(identity, item);
    }
  }

  const remoteSorted = [...remoteById.values()].sort((a, b) => timestamp(b.updated_at || b.created_at) - timestamp(a.updated_at || a.created_at));
  const seenRemoteContent = new Set();
  const remote = remoteSorted.filter(item => {
    const fingerprint = draftContentFingerprint(item);
    if (!fingerprint) return true;
    if (seenRemoteContent.has(fingerprint)) return false;
    seenRemoteContent.add(fingerprint);
    return true;
  });
  const local = [...localsByIdentity.values()].map(item => ({
    ...item,
    id: item.letterId || `local:${requestIdentity(item) || item.key}`,
    status: 'draft',
    title: item.title || (item.parentLetterId ? 'Respuesta sin título' : 'Carta sin título'),
    created_at: item.created_at || item.savedAt || item.updated_at || new Date().toISOString(),
    updated_at: item.savedAt || item.updated_at || item.created_at || new Date().toISOString(),
    localOnly: !item.letterId || item.localOnly === true
  }));

  // Un registro local con letterId duplicado se excluye incluso si el servidor
  // cambió el creation_request_id durante una recuperación idempotente.
  const remoteIds = new Set(remote.map(item => String(item.id)));
  const seenLocalContent = new Set();
  const filteredLocal = local.filter(item => {
    if (item.letterId && remoteIds.has(String(item.letterId))) return false;
    const fingerprint = draftContentFingerprint(item);
    if (fingerprint && (remoteContent.has(fingerprint) || seenLocalContent.has(fingerprint))) return false;
    if (fingerprint) seenLocalContent.add(fingerprint);
    return true;
  });
  return [...remote, ...filteredLocal].sort((a, b) => timestamp(b.updated_at || b.created_at) - timestamp(a.updated_at || a.created_at));
}

function safeFilenameDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function formatDate(value, timeZone = 'America/Bogota') {
  const date = new Date(value || 0);
  if (!Number.isFinite(date.getTime())) return 'Fecha no disponible';
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'long', timeStyle: 'short', timeZone: resolveTimeZone(timeZone)
  }).format(date);
}

function dateTimeMarkup(value, timeZone) {
  const label = escapeHtml(formatDate(value, timeZone));
  const parsed = value ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return `<span>${label}</span>`;
  return `<time datetime="${escapeHtml(parsed.toISOString())}">${label}</time>`;
}

function imagePathIsValid(path) {
  return /^letters\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp)$/i.test(String(path || ''));
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function freshSignedUrl(controller, draft, path) {
  if (!imagePathIsValid(path)) return '';
  const baseId = String(draft.parentLetterId || draft.reply_to_letter_id || draft.letterId || draft.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(baseId)) return '';
  const payload = draft.parentLetterId || draft.reply_to_letter_id
    ? { parentLetterId: baseId, path }
    : { letterId: baseId, path };
  try {
    const signed = await controller.repository.signLetterImage(payload);
    return typeof signed?.signedUrl === 'string' ? signed.signedUrl : '';
  } catch {
    return '';
  }
}

async function embedDraftImages(controller, draft, body, imageBudget) {
  const clean = sanitizeRichHtml(body || '');
  const parsed = new DOMParser().parseFromString(`<body>${clean}</body>`, 'text/html');
  const images = [...parsed.body.querySelectorAll('img[data-image-path]')];
  for (const img of images) {
    const path = img.getAttribute('data-image-path') || '';
    let source = img.getAttribute('src') || '';
    const signed = await freshSignedUrl(controller, draft, path);
    if (signed) source = signed;
    if (!source) {
      img.replaceWith(parsed.createTextNode('[Imagen adjunta no disponible para exportar]'));
      continue;
    }
    try {
      const safeSource = getPrivateMediaReadUrl(source);
      if (!safeSource) throw new Error('IMAGE_URL_NOT_ALLOWED');
      if (imageBudget.total >= MAX_TOTAL_IMAGE_BYTES) throw new Error('IMAGE_EXPORT_BUDGET_EXCEEDED');
      const response = await fetch(safeSource, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw new Error('IMAGE_DOWNLOAD_FAILED');
      const mimeType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) throw new Error('IMAGE_MIME_NOT_ALLOWED');
      const buffer = await response.arrayBuffer();
      if (!buffer.byteLength || buffer.byteLength > MAX_IMAGE_BYTES
        || imageBudget.total + buffer.byteLength > MAX_TOTAL_IMAGE_BYTES) throw new Error('IMAGE_SIZE_LIMIT');
      imageBudget.total += buffer.byteLength;
      img.setAttribute('src', `data:${mimeType};base64,${arrayBufferToBase64(buffer)}`);
      img.removeAttribute('loading');
      img.removeAttribute('decoding');
      // La alternativa validada por sanitizeRichHtml se conserva también en la exportación.
    } catch {
      // La exportación de texto debe continuar aunque un objeto privado ya no
      // esté disponible o el navegador bloquee su descarga por CORS.
      img.replaceWith(parsed.createTextNode('[Imagen adjunta: no se pudo incluir el archivo]'));
    }
  }
  return parsed.body.innerHTML;
}

async function collectRemoteDrafts(controller, onProgress) {
  const byId = new Map();
  const visitedCursors = new Set();
  let cursor = null;
  let pageNumber = 0;
  let hasMore = true;

  while (hasMore) {
    if (++pageNumber > MAX_DRAFT_PAGES) throw new Error('Hay demasiados borradores para reunirlos en una sola descarga. Reduce la lista e inténtalo de nuevo.');
    const page = await controller.repository.list('drafts', '', cursor, PAGE_SIZE);
    if (!page || !Array.isArray(page.items)) throw new Error('No se pudo leer la lista completa de borradores.');
    for (const item of page.items) {
      if (item?.status === 'draft' && item.id) byId.set(String(item.id), item);
    }
    hasMore = page.hasMore === true;
    cursor = page.nextCursor || null;
    if (hasMore) {
      if (!cursor) throw new Error('La lista de borradores no devolvió un cursor de continuación válido.');
      const cursorKey = `${cursor.sortAt || ''}:${cursor.id || ''}`;
      if (visitedCursors.has(cursorKey)) throw new Error('La paginación de borradores devolvió un cursor repetido.');
      visitedCursors.add(cursorKey);
    }
    onProgress?.(`Reuniendo borradores del servidor · ${byId.size} encontrados…`);
  }
  return [...byId.values()];
}

async function hydrateRemoteDraft(controller, item) {
  try {
    const data = await controller.repository.get(String(item.id));
    return data?.letter?.id ? { ...item, ...data.letter } : item;
  } catch {
    return item;
  }
}

export function buildDraftArchiveHtml(drafts, generatedAt = new Date(), options = {}) {
  const timeZone = options.timeZone || 'America/Bogota';
  const entries = drafts.map((draft, index) => {
    const title = escapeHtml(draft.title || (draft.parentLetterId ? 'Respuesta sin título' : 'Carta sin título'));
    const date = dateTimeMarkup(draft.updated_at || draft.savedAt || draft.created_at, timeZone);
    const body = draft.exportBody != null ? String(draft.exportBody) : sanitizeRichHtml(draft.body ?? '');
    const kind = draft.parentLetterId || draft.reply_to_letter_id ? 'Respuesta en borrador' : 'Carta en borrador';
    const availability = draft.localOnly ? '<span class="local">Copia guardada en este dispositivo</span>' : '';
    return `<article class="draft"><div class="draft-index">Borrador ${index + 1} de ${drafts.length}</div><h2>${title}</h2><div class="meta"><span>${kind}</span>${date}${availability}</div><div class="body">${body || '<p>Este borrador todavía no tiene contenido.</p>'}</div></article>`;
  }).join('');
  const generatedLabel = escapeHtml(formatDate(generatedAt.toISOString(), timeZone));
  const generated = `<time datetime="${escapeHtml(generatedAt.toISOString())}">${generatedLabel}</time>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Nuestro Rincón · Borradores</title><style>
    *{box-sizing:border-box}body{margin:0;padding:34px 18px;background:#f3eee8;color:#3d332e;font:16px/1.8 Georgia,'Times New Roman',serif}.cover{max-width:820px;margin:0 auto 24px;padding:28px 32px;background:#fffdf9;border:1px solid #e8ddd2;border-radius:14px}.cover h1{margin:0 0 8px;font-size:30px;font-weight:500}.cover p{margin:0;color:#786b62;font:12px/1.6 Arial,sans-serif}.draft{max-width:820px;margin:0 auto 24px;padding:42px 48px;background:#fffdf9;border:1px solid #e8ddd2;border-radius:14px;break-inside:avoid-page;page-break-inside:avoid}.draft-index,.meta{color:#81736a;font:11px/1.6 Arial,sans-serif}.draft-index{text-transform:uppercase;letter-spacing:.12em}.draft h2{margin:9px 0 14px;font-size:27px;line-height:1.25;font-weight:500;overflow-wrap:anywhere}.meta{display:flex;gap:8px 16px;flex-wrap:wrap;padding-bottom:15px;border-bottom:1px solid #e9dfd6}.local{color:#7d5948}.body{margin-top:22px;overflow-wrap:anywhere}.body p{margin:.5em 0}.body blockquote{margin:18px 0;padding-left:16px;border-left:2px solid #c69f8c;color:#765d52}.body img{display:block;width:auto;height:auto;max-width:100%;max-height:420px;object-fit:contain;margin:18px auto;border-radius:8px}.body ul,.body ol{padding-left:26px}@media(max-width:560px){body{padding:12px 8px}.cover,.draft{padding:25px 20px;border-radius:10px}.draft h2{font-size:23px}}@media print{@page{size:A4;margin:17mm}body{padding:0;background:#fff}.cover,.draft{max-width:none;margin:0 0 12mm;padding:0;border:0;border-radius:0;box-shadow:none}.draft{break-before:page;page-break-before:always;break-inside:auto;page-break-inside:auto}.draft:first-of-type{break-before:auto;page-break-before:auto}.body img{max-height:115mm;max-width:100%}.meta{break-after:avoid-page;page-break-after:avoid}.body p,.body li{orphans:3;widows:3}}
  </style></head><body><header class="cover"><h1>Nuestro Rincón · Borradores</h1><p>${drafts.length} borradores · Generado el ${generated}</p><p>Este archivo reúne las cartas y respuestas que todavía no han sido enviadas.</p></header><main>${entries}</main></body></html>`;
}

export async function collectAllDraftsForExport(controller, onProgress = () => {}) {
  const userId = String(controller.session?.user?.id || '');
  if (!userId) throw new Error('Inicia sesión para descargar tus borradores.');
  const [remoteItems, localItems] = await Promise.all([
    collectRemoteDrafts(controller, onProgress),
    getLocalDraftsForUserStrict(userId)
  ]);
  const merged = deduplicateDraftRecords(remoteItems, localItems);
  const remote = merged.filter(item => !String(item.id || '').startsWith('local:'));
  let hydrated = 0;
  const remoteById = new Map(remote.map(item => [String(item.id), item]));
  const ids = [...remoteById.keys()];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, ids.length) }, async () => {
    while (cursor < ids.length) {
      const id = ids[cursor++];
      const item = remoteById.get(id);
      remoteById.set(id, await hydrateRemoteDraft(controller, item));
      hydrated++;
      onProgress(`Preparando el contenido · ${hydrated} de ${ids.length} cartas del servidor…`);
    }
  });
  await Promise.all(workers);

  const prepared = [];
  const imageBudget = { total: 0 };
  for (const item of merged) {
    const body = await embedDraftImages(controller, item, remoteById.get(String(item.id))?.body || item.body || '', imageBudget);
    prepared.push({ ...item, exportBody: body });
  }
  return prepared;
}

export async function downloadAllDrafts(controller) {
  const feedback = beginActionToast('Reuniendo todos tus borradores…');
  try {
    const drafts = await collectAllDraftsForExport(controller, message => feedback?.update?.(message));
    if (!drafts.length) {
      feedback?.info?.('No tienes borradores para descargar.');
      return { status: 'empty', count: 0 };
    }
    const html = buildDraftArchiveHtml(drafts, new Date(), { timeZone: controller.state?.settings?.time_zone });
    const blob = new Blob([`\ufeff${html}`], { type: 'text/html;charset=utf-8' });
    const filename = `nuestro-rincon-borradores-${safeFilenameDate()}.html`;
    startBlobDownload(blob, filename, { revokeDelayMs: 15_000 });
    feedback?.success?.(`Se descargó un archivo con ${drafts.length} borradores. Puedes abrirlo o imprimirlo como PDF.`);
    return { status: 'downloaded', count: drafts.length, filename };
  } catch (error) {
    feedback?.error?.(error.message || 'No se pudieron descargar todos los borradores.');
    error.actionFeedbackShown = true;
    throw error;
  }
}
