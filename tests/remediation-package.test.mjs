import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('la migración de permisos es fail-closed y no revoca los grants de service_role', async () => {
  const sql = await read('../supabase/migrations/20261201170000_harden_default_privileges_and_rls_fail_closed.sql');
  assert.match(sql, /REVOKE ALL ON TABLES FROM anon, authenticated/i);
  assert.match(sql, /REVOKE ALL ON SEQUENCES FROM anon, authenticated/i);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTIONS FROM public/i);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated/i);
  assert.match(sql, /WHEN OTHERS THEN[\s\S]*RAISE LOG[\s\S]*RAISE;/i);
  assert.doesNotMatch(sql, /FORCE ROW LEVEL SECURITY/);
});

test('el recolector solo considera rutas privadas conocidas y aplica 30 días de gracia', async () => {
  const sql = await read('../supabase/migrations/20261201171000_schedule_safe_private_media_orphan_cleanup.sql');
  const worker = await read('../supabase/functions/media-cleanup-worker/index.ts');
  const workflow = await read('../.github/workflows/media-cleanup.yml');
  assert.match(sql, /o\.bucket_id = 'private-media'/);
  assert.match(sql, /interval '30 days'/);
  assert.match(sql, /letters\/.*avatars/);
  assert.match(sql, /letter_versions/);
  assert.match(sql, /user_profiles/);
  assert.match(sql, /FOR UPDATE SKIP LOCKED/i);
  assert.match(sql, /after update of body on public\.letters/i);
  assert.match(sql, /after delete on public\.letter_versions/i);
  assert.match(sql, /no se borra ningún objeto Storage/i);
  assert.match(worker, /NR_MEDIA_CLEANUP_TOKEN/);
  assert.match(worker, /const objectPath = job\?\.object_path;/);
  assert.match(worker, /!isAllowedCleanupObjectPath\(objectPath\)[\s\S]*?deletePrivateObject\(baseUrl, credential, objectPath\)/);
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /NR_MEDIA_CLEANUP_TOKEN/);
});

test('el runner de pgTAP no expone la URL ni contraseña en argv de psql', async () => {
  const runner = await read('../scripts/run-db-tests.mjs');
  assert.match(runner, /PGPASSFILE: pgpassFile/);
  assert.match(runner, /chmodSync\(pgpassFile, 0o600\)/);
  assert.match(runner, /delete childEnv\.NR_TEST_DATABASE_URL/);
  assert.doesNotMatch(runner, /psql\([^)]*databaseUrl|--dbname[\s\S]{0,50}databaseUrl/);
  assert.match(runner, /finally[\s\S]*rmSync\(pgpassDir/);
});

test('la política JWT aparentemente heredada se conserva y se documenta', async () => {
  const policy = await read('../docs/USER_SESSIONS_POLICY.md');
  assert.match(policy, /No se elimina en esta remediación/);
  assert.match(policy, /issuer/);
});
