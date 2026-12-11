import { APP_CONFIG } from '../config/app-config.js';

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.trim().length > 0;

function invalid(code, message) {
  const error = new Error(message || 'El servidor devolvió una respuesta incompleta o inesperada.');
  error.name = 'ApiContractError';
  error.code = code;
  return error;
}

/**
 * Contrato mínimo de una sesión autenticada. Los tokens se validan como cadenas
 * no vacías, sin asumir un formato JWT concreto: el backend puede rotar su
 * formato firmado sin obligar a la capa de presentación a conocerlo.
 */
export function assertSessionPayload(payload) {
  if (!isRecord(payload) || payload.ok === false || payload.authenticated === false
    || !isText(payload.sessionId) || !isText(payload.accessToken) || !isText(payload.refreshToken)
    || !isRecord(payload.user) || !isText(payload.user.id)) {
    throw invalid('SESSION_RESPONSE_INVALID', 'No se pudo establecer una sesión válida. Vuelve a iniciar sesión.');
  }
  return payload;
}

/** Respuesta settings:get. Los campos opcionales se validan cuando existen. */
export function assertSettingsResponse(payload) {
  if (!isRecord(payload) || !isRecord(payload.settings)) {
    throw invalid('SETTINGS_RESPONSE_INVALID', 'No se pudieron validar tus preferencias. Vuelve a cargar la sección.');
  }
  const value = payload.settings;
  if (value.theme !== undefined && !['light', 'dark', 'system'].includes(value.theme)) {
    throw invalid('SETTINGS_RESPONSE_INVALID');
  }
  if (value.time_zone !== undefined && !isText(value.time_zone)) throw invalid('SETTINGS_RESPONSE_INVALID');
  if (value.locale !== undefined && !isText(value.locale)) throw invalid('SETTINGS_RESPONSE_INVALID');
  if (value.in_app_notifications_enabled !== undefined && typeof value.in_app_notifications_enabled !== 'boolean') {
    throw invalid('SETTINGS_RESPONSE_INVALID');
  }
  if (payload.profile !== undefined && payload.profile !== null) {
    if (!isRecord(payload.profile)) throw invalid('SETTINGS_RESPONSE_INVALID');
    const profile = payload.profile;
    if (profile.whatsappPhone !== undefined && typeof profile.whatsappPhone !== 'string') throw invalid('SETTINGS_RESPONSE_INVALID');
    if (profile.whatsappPhoneShared !== undefined && typeof profile.whatsappPhoneShared !== 'boolean') throw invalid('SETTINGS_RESPONSE_INVALID');
    if (profile.partnerWhatsAppPhone !== undefined && profile.partnerWhatsAppPhone !== null && typeof profile.partnerWhatsAppPhone !== 'string') throw invalid('SETTINGS_RESPONSE_INVALID');
  }
  return payload;
}

/** Respuesta de profile:contact:update; solo el teléfono propio y el consentimiento son editables. */
export function assertWhatsAppContactResponse(payload) {
  if (!isRecord(payload) || !isRecord(payload.profile)
    || typeof payload.profile.whatsappPhone !== 'string'
    || typeof payload.profile.whatsappPhoneShared !== 'boolean'
    || !(payload.profile.partnerWhatsAppPhone === null || typeof payload.profile.partnerWhatsAppPhone === 'string')) {
    throw invalid('WHATSAPP_CONTACT_RESPONSE_INVALID', 'No se pudo confirmar la configuración de avisos por WhatsApp.');
  }
  if (payload.profile.whatsappPhone && !/^\+[1-9]\d{7,14}$/.test(payload.profile.whatsappPhone)) throw invalid('WHATSAPP_CONTACT_RESPONSE_INVALID');
  if (payload.profile.partnerWhatsAppPhone && !/^\+[1-9]\d{7,14}$/.test(payload.profile.partnerWhatsAppPhone)) throw invalid('WHATSAPP_CONTACT_RESPONSE_INVALID');
  return payload;
}

/** Contrato mínimo de paginación del endpoint list. */
export function assertLetterPageResponse(payload) {
  if (!isRecord(payload) || !Array.isArray(payload.items)
    || typeof payload.hasMore !== 'boolean'
    || !Number.isSafeInteger(payload.limit) || payload.limit < 1 || payload.limit > 100) {
    throw invalid('LETTER_PAGE_RESPONSE_INVALID', 'La lista de cartas devolvió una página incompleta. Actualiza la sección.');
  }
  for (const item of payload.items) {
    if (!isRecord(item) || !isText(item.id) || !['draft', 'sent'].includes(String(item.status || ''))) {
      throw invalid('LETTER_PAGE_RESPONSE_INVALID', 'Una carta de la lista tiene datos incompletos.');
    }
  }
  const cursor = payload.nextCursor;
  if (payload.hasMore) {
    if (!isRecord(cursor) || !isText(cursor.sortAt) || !Number.isFinite(Date.parse(cursor.sortAt)) || !isText(cursor.id)) {
      throw invalid('LETTER_PAGE_RESPONSE_INVALID', 'La paginación no devolvió un cursor válido.');
    }
  } else if (cursor !== null && cursor !== undefined && !isRecord(cursor)) {
    throw invalid('LETTER_PAGE_RESPONSE_INVALID');
  }
  if (payload.loaded !== undefined && (!Number.isSafeInteger(payload.loaded) || payload.loaded < 0)) {
    throw invalid('LETTER_PAGE_RESPONSE_INVALID');
  }
  return { ...payload, loaded: payload.loaded ?? payload.items.length };
}

export function assertSessionsResponse(payload) {
  if (!isRecord(payload) || !Array.isArray(payload.sessions)) {
    throw invalid('SESSIONS_RESPONSE_INVALID', 'No se pudo validar la lista de sesiones.');
  }
  for (const session of payload.sessions) {
    if (!isRecord(session) || !isText(session.id) || typeof session.isCurrent !== 'boolean') {
      throw invalid('SESSIONS_RESPONSE_INVALID');
    }
  }
  return payload;
}

/** La URL temporal debe pertenecer al proyecto y al bucket privado esperado. */
export function assertMediaUploadResponse(payload, kind = '') {
  if (!isRecord(payload) || !isText(payload.path) || !isText(payload.uploadUrl)
    || payload.bucket !== 'private-media') {
    throw invalid('MEDIA_UPLOAD_RESPONSE_INVALID', 'El servidor no devolvió los datos necesarios para cargar la imagen.');
  }
  let url;
  try { url = new URL(payload.uploadUrl); } catch { throw invalid('MEDIA_UPLOAD_RESPONSE_INVALID'); }
  let expectedOrigin;
  try { expectedOrigin = new URL(APP_CONFIG.supabaseUrl).origin; } catch { expectedOrigin = ''; }
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const pathValid = kind === 'avatar'
    ? new RegExp(`^${uuid}/avatars/${uuid}\\.(?:jpg|png|webp)$`, 'i').test(payload.path)
    : kind === 'letter-image'
      ? new RegExp(`^letters/${uuid}/${uuid}/${uuid}\\.(?:jpg|png|webp)$`, 'i').test(payload.path)
      : new RegExp(`^(?:${uuid}/avatars/${uuid}\\.(?:jpg|png|webp)|letters/${uuid}/${uuid}/${uuid}\\.(?:jpg|png|webp))$`, 'i').test(payload.path);
  const uploadPrefix = '/storage/v1/object/upload/sign/private-media/';
  let urlPath = '';
  try { urlPath = decodeURIComponent(url.pathname.slice(uploadPrefix.length)); } catch { urlPath = ''; }
  if (!pathValid || url.protocol !== 'https:' || url.origin !== expectedOrigin
    || url.username || url.password || url.hash
    || !url.pathname.startsWith(uploadPrefix) || urlPath !== payload.path
    || !isText(url.searchParams.get('token'))) {
    throw invalid('MEDIA_UPLOAD_RESPONSE_INVALID', 'La ruta de carga no corresponde al almacenamiento privado esperado.');
  }
  return payload;
}
