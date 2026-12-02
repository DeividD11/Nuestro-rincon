import { access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const productionProjectRef = 'tiqbmuubpbmxqvtkcdhq';
const projectRef = String(process.env.NR_DB_TEST_PROJECT_REF || '').trim();
const databaseUrl = String(process.env.NR_TEST_DATABASE_URL || '').trim();

if (process.env.NR_TEST_CONFIRM_ISOLATED !== 'YES') {
  throw new Error('Bloqueado: define NR_TEST_CONFIRM_ISOLATED=YES después de verificar que el destino es desechable.');
}
if (!/^[a-z0-9]{20}$/.test(projectRef) || projectRef === productionProjectRef) {
  throw new Error('Bloqueado: NR_DB_TEST_PROJECT_REF debe ser una referencia aislada válida y distinta de producción.');
}
if (!databaseUrl) throw new Error('Falta NR_TEST_DATABASE_URL.');

let target;
try { target = new URL(databaseUrl); }
catch { throw new Error('NR_TEST_DATABASE_URL no es una URL PostgreSQL válida.'); }
if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
  throw new Error('NR_TEST_DATABASE_URL debe usar postgres:// o postgresql://.');
}
const directHost = target.hostname === `db.${projectRef}.supabase.co`;
const poolerHost = /^[a-z0-9-]+\.pooler\.supabase\.com$/i.test(target.hostname)
  && decodeURIComponent(target.username) === `postgres.${projectRef}`;
if (!directHost && !poolerHost) {
  throw new Error('La URL de pruebas no coincide con el ref indicado; usa conexión directa o Session Pooler del mismo proyecto.');
}
if (!target.password) throw new Error('NR_TEST_DATABASE_URL debe incluir contraseña PostgreSQL.');

// Libpq recibe las credenciales mediante un archivo temporal 0600.
// La URL completa nunca se pasa como argumento de proceso ni se hereda por psql.
function escapePgpass(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/[\r\n]/g, '');
}

const pgpassDir = mkdtempSync(join(tmpdir(), 'nr-pgtap-'));
const pgpassFile = join(pgpassDir, 'pgpass');
const passwordLine = [
  target.hostname,
  target.port || '5432',
  decodeURIComponent(target.pathname.replace(/^\//, '')),
  decodeURIComponent(target.username),
  decodeURIComponent(target.password)
].map(escapePgpass).join(':') + '\n';
writeFileSync(pgpassFile, passwordLine, { mode: 0o600, flag: 'wx' });
chmodSync(pgpassFile, 0o600);

const childEnv = { ...process.env };
delete childEnv.NR_TEST_DATABASE_URL;
delete childEnv.PGPASSWORD;
Object.assign(childEnv, {
  PGPASSFILE: pgpassFile,
  PGHOST: target.hostname,
  PGPORT: target.port || '5432',
  PGUSER: decodeURIComponent(target.username),
  PGDATABASE: decodeURIComponent(target.pathname.replace(/^\//, '')),
  PGSSLMODE: target.searchParams.get('sslmode') || 'require',
  PGAPPNAME: 'nuestro-rincon-pgtap',
  PGCONNECT_TIMEOUT: process.env.PGCONNECT_TIMEOUT || '15'
});
const psqlArgs = ['--no-password', '--no-psqlrc', '--set=ON_ERROR_STOP=1'];

const files = [
  'supabase/tests/auth_rate_limits.test.sql',
  'supabase/tests/shared_letter_purge.test.sql',
  'supabase/tests/profile_rename_transaction.test.sql',
  'supabase/tests/recovery_code_bundles.test.sql',
  'supabase/tests/cursor_pagination.test.sql',
  'supabase/tests/api_rate_limits_and_push.test.sql',
  'supabase/tests/search_semantics.test.sql',
  'supabase/tests/private_media_cleanup_queue.test.sql',
  'supabase/tests/remediation_security.test.sql',
  'supabase/tests/media_cleanup_orphan_discovery.test.sql'
];

try {
  const psql = spawnSync('psql', ['--version'], {
    encoding: 'utf8',
    env: childEnv
  });
  if (psql.error || psql.status !== 0) throw new Error('Falta psql; instala el cliente PostgreSQL antes de ejecutar pgTAP.');

  // pgTAP se activa solo después de verificar un ref aislado y con el password
  // oculto en PGPASSFILE, nunca como argumento visible en ps.
  const extensionSetup = spawnSync('psql', [
    ...psqlArgs,
    '--command', 'CREATE SCHEMA IF NOT EXISTS extensions',
    '--command', 'CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions'
  ], { encoding: 'utf8', env: childEnv });
  if (extensionSetup.error || extensionSetup.status !== 0) {
    throw new Error(`No se pudo habilitar pgTAP en la base aislada: ${extensionSetup.stderr || extensionSetup.error?.message || 'error SQL'}`);
  }

  console.log(`Destino pgTAP: ${projectRef} (aislado). La contraseña se entrega mediante PGPASSFILE temporal 0600.`);
  for (const relativePath of files) {
    const file = resolve(root, relativePath);
    await access(file);
    console.log(`\n▶ ${relativePath}`);
    const result = spawnSync('psql', [
      ...psqlArgs,
      '--no-align',
      '--tuples-only',
      '--quiet',
      '--command', 'SET search_path TO extensions, public',
      '--file', file
    ], {
      cwd: root,
      encoding: 'utf8',
      env: childEnv,
      maxBuffer: 8 * 1024 * 1024
    });

    const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
    if (output) process.stdout.write(`${output}\n`);
    if (result.error) throw new Error(`No se pudo ejecutar psql para ${relativePath}: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`pgTAP/SQL falló en ${relativePath} (código ${result.status}).`);

    const lines = (result.stdout || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const plans = lines.filter(line => /^1\.\.\d+$/.test(line));
    const passes = lines.filter(line => /^ok\s+\d+(?:\s|$)/.test(line));
    const failures = lines.filter(line => /^not ok\s+\d+(?:\s|$)/.test(line) || /^Bail out!/.test(line));
    if (plans.length !== 1) throw new Error(`No se encontró un único plan TAP en ${relativePath}.`);
    const planned = Number(plans[0].slice(3));
    if (failures.length || passes.length !== planned) {
      throw new Error(`Resultado TAP incompleto en ${relativePath}: plan ${planned}, ok ${passes.length}, fallos ${failures.length}.`);
    }
    console.log(`PASS: ${passes.length}/${planned} aserciones.`);
  }

  console.log('\nTodas las pruebas pgTAP terminaron correctamente en la base aislada.');
} finally {
  rmSync(pgpassDir, { recursive: true, force: true });
}
