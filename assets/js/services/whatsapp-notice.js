/** Normaliza un teléfono compartido al formato internacional E.164. */
export function normalizeWhatsAppPhone(value) {
  const phone = String(value || '').trim().replace(/[\s().-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : '';
}

/** Genera un enlace wa.me sin incluir títulos ni contenido privado de la carta. */
export function createWhatsAppNoticeUrl(phone, kind = 'letter') {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return '';
  const message = kind === 'reply'
    ? 'Hola, acabo de responder tu carta en Nuestro Rincón. Cuando puedas, entra a leerla. 💌'
    : 'Hola, te acabo de escribir una carta en Nuestro Rincón. Cuando puedas, entra a leerla. 💌';
  return `https://wa.me/${normalized.slice(1)}?text=${encodeURIComponent(message)}`;
}
