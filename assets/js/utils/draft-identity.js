/** Fingerprint estable para ocultar duplicados heredados de una sincronización. */
export function draftContentFingerprint(item) {
  if (!item || item.status && item.status !== 'draft') return '';
  const title = String(item.title || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
  let body = String(item.body || '').normalize('NFKC');
  // La URL firmada cambia al volver a abrir la carta; la ruta privada es la
  // identidad estable del objeto y se conserva en data-image-path.
  body = body.replace(/\s+src=(['"]).*?\1/gi, '').replace(/\s+(?:loading|decoding|fetchpriority)=(['"]).*?\1/gi, '');
  body = body.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
  if (!title && !body) return '';
  const context = item?.parentLetterId || item?.reply_to_letter_id
    ? `reply:${item.parentLetterId || item.reply_to_letter_id}` : 'letter';
  return `${context}\u0000${title}\u0000${body}`;
}
