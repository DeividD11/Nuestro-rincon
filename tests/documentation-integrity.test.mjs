import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('el inventario de pgTAP del ejecutor coincide con README y archivos SQL reales', async () => {
  const runner = await read('../scripts/run-db-tests.mjs');
  const readme = await read('../README.md');
  const suitePaths = [...runner.matchAll(/'((?:supabase\/tests)\/[a-z0-9_-]+\.test\.sql)'/g)].map(match => match[1]);
  assert.equal(suitePaths.length, 10, 'El ejecutor debe enumerar las diez suites pgTAP actuales.');
  assert.equal(new Set(suitePaths).size, suitePaths.length, 'No debe haber suites duplicadas.');
  for (const path of suitePaths) {
    await readFile(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.ok(readme.includes(path.split('/').at(-1)), `README no documenta ${path}`);
  }
  assert.match(readme, /diez archivos pgTAP/);
});

test('el inventario local de migraciones coincide con el ZIP y se separa del ledger remoto', async () => {
  const base = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(base)).filter(name => name.endsWith('.sql')).sort();
  const hashes = new Set();
  for (const name of files) hashes.add(createHash('sha256').update(await readFile(new URL(name, base))).digest('hex'));
  const readme = await read('../README.md');
  const baseline = await read('../docs/REMOTE_BASELINE.md');
  const inventory = await read('../docs/MIGRATION_RECONCILIATION_2026-12.md');
  const rebuild = await read('../docs/DB_REBUILD.md');
  assert.equal(files.length, 37, 'El ZIP debe contener 37 archivos SQL locales.');
  assert.equal(hashes.size, 34, 'Los 37 archivos deben corresponder a 34 contenidos SQL distintos.');
  assert.match(inventory, /37 archivos `\.sql`/);
  assert.match(inventory, /34 contenidos byte a byte distintos/);
  assert.match(inventory, /tres pares duplicados exactos/);
  assert.match(baseline, /El ledger remoto contiene \*\*30 entradas\*\*/);
  assert.match(readme, /inventario local de SQL[\s\S]*MIGRATION_RECONCILIATION_2026-12\.md/);
  assert.match(readme, /REMOTE_BASELINE\.md/);
  assert.doesNotMatch(readme, /25 migraciones|31 archivos SQL|33 archivos SQL/);
  assert.match(rebuild, /MIGRATION_RECONCILIATION_2026-12\.md/);
  assert.match(rebuild, /REMOTE_BASELINE\.md/);
});

test('la documentación y el ejecutor declaran explícitamente la matriz accesible vigente', async () => {
  const spec = await read('../tests/e2e/accessibility.spec.mjs');
  const guide = await read('../docs/ACCESSIBILITY.md');
  const ciPolicy = await read('../docs/CI_RELEASE_POLICY.md');
  assert.match(spec, /'trash', 'letter'/);
  assert.match(spec, /'recovery-code'/);
  assert.match(spec, /delete-account-form/);
  assert.match(spec, /showConfirmDialog/);
  assert.match(spec, /\[640, 320\]/);
  assert.match(guide, /NVDA \+ Firefox/);
  assert.match(guide, /VoiceOver \+ Safari/);
  assert.match(guide, /TalkBack \+ Chrome/);
  assert.match(guide, /Pendiente manual/);
  assert.match(guide, /no se han ejecutado NVDA, VoiceOver ni TalkBack/);
  assert.match(ciPolicy, /nueve vistas y dos temas/);
});

test('la guía de contraste no conserva el recuento antiguo de 22 combinaciones', async () => {
  const docs = [
    await read('../README.md'),
    await read('../docs/ACCESSIBILITY.md'),
    await read('../docs/CI_RELEASE_POLICY.md'),
    await read('../docs/CONTROLLER_ARCHITECTURE.md')
  ].join('\n');
  assert.doesNotMatch(docs, /22 combinaciones/);
  assert.match(docs, /24 combinaciones/);
});
