import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workflow = await readFile(new URL('../.github/workflows/media-cleanup.yml', import.meta.url), 'utf8');
const releaseWorkflow = await readFile(new URL('../.github/workflows/release-media-cleanup-worker.yml', import.meta.url), 'utf8');
const worker = await readFile(new URL('../supabase/functions/media-cleanup-worker/index.ts', import.meta.url), 'utf8');

test('la limpieza programada queda desactivada hasta una habilitación explícita', () => {
  assert.ok(workflow.includes("vars.NR_MEDIA_CLEANUP_ENABLED == 'true'"));
  assert.ok(workflow.includes('workflow_dispatch:'));
  assert.ok(workflow.includes("cron: '11 8 * * *'"));
});

test('el worker solo puede operar contra el proyecto Nuestro Rincón esperado', () => {
  assert.ok(workflow.includes('NR_MEDIA_CLEANUP_PROJECT_REF'));
  assert.ok(workflow.includes('tiqbmuubpbmxqvtkcdhq'));
  assert.ok(workflow.includes('expected_url="https://${NR_MEDIA_CLEANUP_PROJECT_REF}.supabase.co"'));
});

test('el workflow usa un token de operación dedicado y no contiene una service-role key', () => {
  assert.ok(workflow.includes('secrets.NR_MEDIA_CLEANUP_TOKEN'));
  assert.ok(workflow.includes('Authorization: Bearer'));
  assert.doesNotMatch(workflow, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(workflow, /service_role_key\s*=/i);
});

test('el workflow verifica la respuesta de la limpieza sin imprimir credenciales', () => {
  assert.ok(workflow.includes('result?.ok !== true'));
  assert.ok(workflow.includes('Limpieza confirmada:'));
  assert.doesNotMatch(workflow, /echo\s+\$NR_MEDIA_CLEANUP_TOKEN/);
  assert.doesNotMatch(workflow, /echo\s+\$SUPABASE_PUBLISHABLE_KEY/);
});

test('el despliegue del worker es manual, opt-in y no publica las Edge Functions de la aplicación', () => {
  assert.ok(releaseWorkflow.includes('workflow_dispatch:'));
  assert.ok(releaseWorkflow.includes('default: NO'));
  assert.ok(releaseWorkflow.includes("confirm_worker_release == 'YES'"));
  assert.ok(releaseWorkflow.includes('NR_SUPABASE_ACCESS_TOKEN'));
  assert.ok(releaseWorkflow.includes('NR_MEDIA_CLEANUP_TOKEN'));
  assert.ok(releaseWorkflow.includes('supabase functions deploy media-cleanup-worker --project-ref "$PROJECT_REF" --no-verify-jwt'));
  assert.doesNotMatch(releaseWorkflow, /supabase functions deploy (?:auth-api|letters-api)/);
});


test('el worker limita la carga por invocación y procesa lotes pequeños en paralelo', () => {
  assert.match(worker, /const CLAIM_LIMIT = 12;/);
  assert.match(worker, /const CLAIM_BATCH_SIZE = 4;/);
  assert.match(worker, /Promise\.all\(jobs\.slice\(start, start \+ CLAIM_BATCH_SIZE\)/);
});
