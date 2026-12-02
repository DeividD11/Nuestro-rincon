/**
 * Inicia una descarga y conserva el object URL durante una ventana de gracia.
 * Los navegadores no exponen un evento interoperable que confirme que el
 * gestor de descargas terminó de consumir el Blob; por eso se revoca después
 * del click síncrono y de una ventana segura, nunca antes de iniciar la acción.
 */
export function startBlobDownload(blob, filename, {
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  revokeDelayMs = 15_000
} = {}) {
  if (!(blob instanceof Blob)) throw new TypeError('DOWNLOAD_BLOB_REQUIRED');
  if (!documentRef?.createElement || !documentRef?.body) throw new Error('DOWNLOAD_DOCUMENT_UNAVAILABLE');
  const url = URL.createObjectURL(blob);
  let anchor = null;
  let downloadName = String(filename || 'descarga');
  try {
    anchor = documentRef.createElement('a');
    anchor.href = url;
    anchor.download = downloadName;
    anchor.hidden = true;
    documentRef.body.append(anchor);
    anchor.click();
    downloadName = anchor.download;
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally {
    anchor?.remove?.();
  }
  const delay = Math.max(1000, Math.min(60_000, Number(revokeDelayMs) || 15_000));
  const revoke = () => URL.revokeObjectURL(url);
  if (typeof windowRef?.setTimeout === 'function') windowRef.setTimeout(revoke, delay);
  else globalThis.setTimeout(revoke, delay);
  return { status: 'started', filename: downloadName };
}
