<<<<<<< HEAD
import { rpc } from '../_shared/core.ts';
import { deletePrivateObject } from '../_shared/storage.ts';

type CleanupJob = { id: string; object_path: string; attempts: number };
const ALLOWED_OBJECT_PATH = /^(?:letters\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}|[0-9a-f-]{36}\/avatars\/[0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i;

function constantTimeEqual(left: string, right: string): boolean {
=======
type CleanupJob = { id: string; object_path: string; attempts: number };

type ServiceCredential = { key: string; legacyJwt: boolean };

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,256}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_PATH_PATTERN = /^(?:letters\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}|[0-9a-f-]{36}\/avatars\/[0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i;
const REQUEST_TIMEOUT_MS = 12_000;
const DISCOVERY_LIMIT = 500;
const CLAIM_LIMIT = 12;
const CLAIM_BATCH_SIZE = 4;

export function constantTimeEqual(left: string, right: string): boolean {
>>>>>>> 8baf78c772e55395b1dc9334885d83a50ae102b3
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
<<<<<<< HEAD
  for (let i = 0; i < length; i++) difference |= (a[i] || 0) ^ (b[i] || 0);
  return difference === 0;
}

function response(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return response({ ok: false, code: 'METHOD_NOT_ALLOWED' }, 405);

  const expectedToken = Deno.env.get('NR_MEDIA_CLEANUP_TOKEN') || '';
  const authorization = req.headers.get('Authorization') || '';
  const suppliedToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!/^[A-Za-z0-9_-]{40,256}$/.test(expectedToken)
    || !/^[A-Za-z0-9_-]{40,256}$/.test(suppliedToken)
    || !constantTimeEqual(suppliedToken, expectedToken)) {
    return response({ ok: false, code: 'UNAUTHORIZED' }, 401);
  }

  try {
    const now = new Date().toISOString();
    // Descubre objetos de más de treinta días no referenciados por cartas,
    // versiones o avatares; el SQL vuelve a verificar las referencias al reclamar.
    const enqueued = await rpc<number>('enqueue_stale_private_media_cleanup_jobs', {
      p_limit: 500,
      p_now: now
    });
    const jobs = await rpc<CleanupJob[]>('claim_private_media_cleanup_jobs', {
      p_limit: 40,
      p_now: new Date().toISOString()
    });
=======
  for (let index = 0; index < length; index++) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

export function isValidCleanupToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function isAllowedCleanupObjectPath(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_PATH_PATTERN.test(value);
}

export function isValidCleanupJobId(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function isAuthorizedCleanupRequest(request: Request, expectedToken: string): boolean {
  const authorization = request.headers.get('Authorization') || '';
  const suppliedToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  return isValidCleanupToken(expectedToken)
    && isValidCleanupToken(suppliedToken)
    && constantTimeEqual(suppliedToken, expectedToken);
}

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function projectUrl(): URL {
  const raw = Deno.env.get('SUPABASE_URL') || '';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('MEDIA_CLEANUP_PROJECT_URL_INVALID');
  }
  if (url.protocol !== 'https:'
    || !/^[a-z0-9]{20}\.supabase\.co$/i.test(url.hostname)
    || url.port !== ''
    || url.pathname !== '/'
    || url.search !== ''
    || url.hash !== ''
    || url.username !== ''
    || url.password !== '') {
    throw new Error('MEDIA_CLEANUP_PROJECT_URL_INVALID');
  }
  return url;
}

function serviceCredential(): ServiceCredential {
  const rawKeys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (rawKeys) {
    let keys: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawKeys);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('MEDIA_CLEANUP_SECRET_CONFIGURATION_INVALID');
      }
      keys = parsed as Record<string, unknown>;
    } catch {
      throw new Error('MEDIA_CLEANUP_SECRET_CONFIGURATION_INVALID');
    }
    if (typeof keys.default === 'string' && keys.default.length > 0) {
      return { key: keys.default, legacyJwt: false };
    }
  }

  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (legacy) return { key: legacy, legacyJwt: true };
  throw new Error('MEDIA_CLEANUP_SERVER_CREDENTIAL_MISSING');
}

function serviceHeaders(credential: ServiceCredential, extra: HeadersInit = {}): Headers {
  const headers = new Headers(extra);
  headers.set('apikey', credential.key);
  headers.delete('Authorization');
  if (credential.legacyJwt) headers.set('Authorization', `Bearer ${credential.key}`);
  headers.set('Cache-Control', 'no-store');
  return headers;
}

async function databaseRpc<T>(
  baseUrl: URL,
  credential: ServiceCredential,
  name: string,
  payload: Record<string, unknown>
): Promise<T> {
  const headers = serviceHeaders(credential, { 'Content-Type': 'application/json' });
  let response: Response;
  try {
    response = await fetch(new URL(`/rest/v1/rpc/${encodeURIComponent(name)}`, baseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new Error('MEDIA_CLEANUP_DATABASE_NETWORK_ERROR');
  }
  const raw = await response.text();
  if (!response.ok) throw new Error(`MEDIA_CLEANUP_DATABASE_HTTP_${response.status}`);
  if (!raw) return null as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('MEDIA_CLEANUP_DATABASE_RESPONSE_INVALID');
  }
}

function encodeObjectPath(path: string): string {
  return path.split('/').map(segment => encodeURIComponent(segment)).join('/');
}

async function deletePrivateObject(
  baseUrl: URL,
  credential: ServiceCredential,
  objectPath: string
): Promise<void> {
  if (!isAllowedCleanupObjectPath(objectPath)) throw new Error('MEDIA_CLEANUP_PATH_INVALID');
  let response: Response;
  try {
    response = await fetch(
      new URL(`/storage/v1/object/private-media/${encodeObjectPath(objectPath)}`, baseUrl),
      {
        method: 'DELETE',
        headers: serviceHeaders(credential),
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      }
    );
  } catch {
    throw new Error('MEDIA_CLEANUP_STORAGE_NETWORK_ERROR');
  }
  // La operación es idempotente: 404 significa que el objeto ya no existe.
  if (response.status === 404) return;
  if (!response.ok) throw new Error(`MEDIA_CLEANUP_STORAGE_HTTP_${response.status}`);
}

async function finishJob(
  baseUrl: URL,
  credential: ServiceCredential,
  jobId: string,
  success: boolean,
  errorCode: string | null
): Promise<string> {
  const result = await databaseRpc<Record<string, unknown>>(
    baseUrl,
    credential,
    'finish_private_media_cleanup_job',
    {
      p_job_id: jobId,
      p_success: success,
      p_error_code: errorCode,
      p_now: new Date().toISOString()
    }
  );
  const status = typeof result?.status === 'string' ? result.status : '';
  if (!status) throw new Error('MEDIA_CLEANUP_FINISH_RESPONSE_INVALID');
  return status;
}

function safeErrorCode(error: unknown): string {
  const candidate = error instanceof Error ? error.message.split(':')[0] : '';
  return /^[A-Z0-9_-]{1,80}$/i.test(candidate) ? candidate : 'MEDIA_CLEANUP_STORAGE_FAILED';
}

export async function handleCleanupRequest(request: Request): Promise<Response> {
  if (request.method !== 'POST') return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED' }, 405);

  const expectedToken = Deno.env.get('NR_MEDIA_CLEANUP_TOKEN') || '';
  if (!isAuthorizedCleanupRequest(request, expectedToken)) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED' }, 401);
  }

  try {
    const baseUrl = projectUrl();
    const credential = serviceCredential();
    const now = new Date().toISOString();
    const discoveredResult = await databaseRpc<unknown>(
      baseUrl,
      credential,
      'enqueue_stale_private_media_cleanup_jobs',
      { p_limit: DISCOVERY_LIMIT, p_now: now }
    );
    const jobs = await databaseRpc<unknown>(
      baseUrl,
      credential,
      'claim_private_media_cleanup_jobs',
      { p_limit: CLAIM_LIMIT, p_now: new Date().toISOString() }
    );
>>>>>>> 8baf78c772e55395b1dc9334885d83a50ae102b3
    if (!Array.isArray(jobs)) throw new Error('MEDIA_CLEANUP_CLAIM_RESPONSE_INVALID');

    let deleted = 0;
    let retries = 0;
<<<<<<< HEAD
    for (const job of jobs) {
      if (!job?.id || !ALLOWED_OBJECT_PATH.test(String(job.object_path || ''))) {
        if (job?.id) {
          try {
            await rpc('finish_private_media_cleanup_job', {
              p_job_id: job.id,
              p_success: false,
              p_error_code: 'MEDIA_CLEANUP_PATH_INVALID',
              p_now: new Date().toISOString()
            });
          } catch { /* El job volverá a reclamarse al vencer el lock. */ }
        }
        retries++;
        continue;
      }

      try {
        await deletePrivateObject(job.object_path);
        const finished = await rpc<Record<string, unknown>>('finish_private_media_cleanup_job', {
          p_job_id: job.id,
          p_success: true,
          p_error_code: null,
          p_now: new Date().toISOString()
        });
        if (finished?.status !== 'completed') throw new Error('MEDIA_CLEANUP_FINISH_FAILED');
        deleted++;
      } catch (error) {
        const diagnostic = error instanceof Error ? error.message.split(':')[0] : 'STORAGE_DELETE_FAILED';
        try {
          await rpc('finish_private_media_cleanup_job', {
            p_job_id: job.id,
            p_success: false,
            p_error_code: /^[A-Z0-9_-]{1,80}$/i.test(diagnostic) ? diagnostic : 'STORAGE_DELETE_FAILED',
            p_now: new Date().toISOString()
          });
        } catch { /* El lock expirará y el job será recuperable. */ }
        retries++;
      }
    }

    return response({
      ok: true,
      discovered: Number.isSafeInteger(enqueued) ? enqueued : 0,
      processed: jobs.length,
      deleted,
      retries
    });
  } catch (error) {
    const diagnostic = error instanceof Error ? error.message.split(':')[0] : 'MEDIA_CLEANUP_WORKER_FAILED';
    console.error('media cleanup worker failed', /^[A-Z0-9_-]{1,80}$/i.test(diagnostic) ? diagnostic : 'MEDIA_CLEANUP_WORKER_FAILED');
    return response({ ok: false, code: 'MEDIA_CLEANUP_WORKER_FAILED' }, 500);
  }
});
=======
    for (let start = 0; start < jobs.length; start += CLAIM_BATCH_SIZE) {
      const batch = await Promise.all(jobs.slice(start, start + CLAIM_BATCH_SIZE).map(async candidate => {
        const job = candidate as Partial<CleanupJob> | null;
        const jobId = job?.id;
        const objectPath = job?.object_path;
        if (!isValidCleanupJobId(jobId) || !isAllowedCleanupObjectPath(objectPath)) {
          if (isValidCleanupJobId(jobId)) {
            try {
              await finishJob(baseUrl, credential, jobId, false, 'MEDIA_CLEANUP_PATH_INVALID');
            } catch {
              // El bloqueo expira y el job puede recuperarse en la siguiente pasada.
            }
          }
          return 'retry' as const;
        }

        try {
          await deletePrivateObject(baseUrl, credential, objectPath);
          const status = await finishJob(baseUrl, credential, jobId, true, null);
          if (status !== 'completed') throw new Error('MEDIA_CLEANUP_FINISH_FAILED');
          return 'deleted' as const;
        } catch (error) {
          try {
            await finishJob(baseUrl, credential, jobId, false, safeErrorCode(error));
          } catch {
            // El bloqueo expira y el job puede recuperarse; no se pierde el objeto.
          }
          return 'retry' as const;
        }
      }));
      for (const result of batch) {
        if (result === 'deleted') deleted++;
        else retries++;
      }
    }

    const processed = jobs.length;
    const discovered = typeof discoveredResult === 'number' && Number.isSafeInteger(discoveredResult)
      ? discoveredResult
      : 0;
    return jsonResponse({ ok: true, discovered, processed, deleted, retries });
  } catch (error) {
    console.error('media cleanup worker failed', safeErrorCode(error));
    return jsonResponse({ ok: false, code: 'MEDIA_CLEANUP_WORKER_FAILED' }, 500);
  }
}

if (import.meta.main) Deno.serve(handleCleanupRequest);
>>>>>>> 8baf78c772e55395b1dc9334885d83a50ae102b3
