import { rpc } from '../_shared/core.ts';
import { deletePrivateObject } from '../_shared/storage.ts';

type CleanupJob = { id: string; object_path: string; attempts: number };
const ALLOWED_OBJECT_PATH = /^(?:letters\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}|[0-9a-f-]{36}\/avatars\/[0-9a-f-]{36})\.(?:jpg|jpeg|png|webp)$/i;

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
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
    if (!Array.isArray(jobs)) throw new Error('MEDIA_CLEANUP_CLAIM_RESPONSE_INVALID');

    let deleted = 0;
    let retries = 0;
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
