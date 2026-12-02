import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const lintScript = join(projectRoot, 'tools/js-quality-lint.mjs');

test('el linter detecta referencias indefinidas y promesas async ignoradas', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nr-js-lint-'));
  const fixture = join(directory, 'fixture.mjs');
  try {
    await writeFile(fixture, `async function persistCurrentDraft() { return true; }\nfunction invalidCaller() { persistCurrentDraft(); missingIdentifier; }\n`);
    const result = spawnSync(process.execPath, [lintScript, fixture], { encoding: 'utf8' });
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /no-undef.*missingIdentifier/);
    assert.match(result.stdout, /no-floating-promise\?.*persistCurrentDraft/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
