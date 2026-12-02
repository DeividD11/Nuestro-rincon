import { uploadPrivateMedia } from './private-media-upload.js';

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const error = new Error('La operación fue cancelada.');
    error.name = 'AbortError';
    error.code = 'MEDIA_UPLOAD_ABORTED';
    throw error;
  }
}

/**
 * Caso de uso de avatar: prepara el archivo, solicita permiso efímero,
 * transfiere el Blob y confirma la ruta. No modifica estado de presentación.
 */
export async function saveProfileAvatar(repository, file, { signal } = {}) {
  if (!file) throw new TypeError('AVATAR_FILE_REQUIRED');
  const { prepareImageFile } = await import('./image-processing.js');
  throwIfAborted(signal);
  const image = await prepareImageFile(file, { maxDimension: 512, maxBytes: 512 * 1024 });
  throwIfAborted(signal);
  const media = await repository.prepareMediaUpload({ kind: 'avatar', mimeType: image.type, fileSize: image.size }, { signal });
  throwIfAborted(signal);
  await uploadPrivateMedia(media.uploadUrl, image, { signal });
  throwIfAborted(signal);
  const result = await repository.setAvatar(media.path, { signal });
  return {
    image,
    path: media.path,
    profile: result.profile || { avatarPath: media.path, avatarUrl: null }
  };
}

/** El servicio devuelve el perfil confirmado; el controlador decide cómo renderizarlo. */
export async function removeProfileAvatar(repository, { signal } = {}) {
  return repository.removeAvatar({ signal });
}
