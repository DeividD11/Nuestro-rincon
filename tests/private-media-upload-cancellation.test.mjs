import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadPrivateMedia } from '../assets/js/services/private-media-upload.js';
import { APP_CONFIG } from '../assets/js/config/app-config.js';

test('la subida privada cancela la transferencia mediante AbortSignal y propaga MEDIA_UPLOAD_ABORTED', async t => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
    if (options.signal.aborted) reject(new DOMException('Aborted', 'AbortError'));
    else options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });
  t.after(() => { globalThis.fetch = previousFetch; });
  const abort = new AbortController();
  const blob = new Blob(['image'], { type: 'image/png' });
  const uploadUrl = `${APP_CONFIG.supabaseUrl}/storage/v1/object/upload/sign/private-media/letters/123`;
  const pending = uploadPrivateMedia(uploadUrl, blob, { signal: abort.signal, timeoutMs: 5000 });
  abort.abort('account-changed');
  await assert.rejects(pending, error => error.code === 'MEDIA_UPLOAD_ABORTED');
});

test('la subida privada rechaza URLs externas antes de llamar a fetch', async t => {
  const previousFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => { requests++; return new Response(null, { status: 200 }); };
  t.after(() => { globalThis.fetch = previousFetch; });
  await assert.rejects(
    uploadPrivateMedia('https://attacker.example/storage/v1/object/upload/sign/private-media/file', new Blob(['image'], { type: 'image/png' })),
    error => error.code === 'MEDIA_UPLOAD_URL_INVALID'
  );
  assert.equal(requests, 0);
});


test('la subida privada distingue el timeout del usuario cancelador', async t => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });
  t.after(() => { globalThis.fetch = previousFetch; });
  const blob = new Blob(['image'], { type: 'image/png' });
  const uploadUrl = `${APP_CONFIG.supabaseUrl}/storage/v1/object/upload/sign/private-media/letters/123`;
  await assert.rejects(
    uploadPrivateMedia(uploadUrl, blob, { timeoutMs: 1000 }),
    error => error.code === 'MEDIA_UPLOAD_TIMEOUT'
  );
});
