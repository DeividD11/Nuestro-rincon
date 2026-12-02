import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { escapeHtml } from '../assets/js/utils/dom.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('escapeHtml codifica los cinco caracteres que pueden romper un contexto HTML', () => {
  assert.equal(escapeHtml(`<tag attr="'x'">&`), '&lt;tag attr=&quot;&#39;x&#39;&quot;&gt;&amp;');
});

test('la frontera única sanitizeRichHtml aplica lista blanca de tags, rutas y estilos', async () => {
  const dom = await read('assets/js/utils/dom.js');
  assert.match(dom, /const ALLOWED_TAGS = new Set\(\['P', 'DIV', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'IMG'\]\)/);
  assert.match(dom, /const ALLOWED_ALIGN = new Set\(\['left', 'center', 'right', 'justify'\]\)/);
  assert.match(dom, /letters\\\/\[0-9a-f-\]\{36\}\\\/\[0-9a-f-\]\{36\}\\\/\[0-9a-f-\]\{36\}/);
  assert.doesNotMatch(dom, /ALLOWED_TAGS[^\n]*SCRIPT/);
  assert.doesNotMatch(dom, /node\.attributes\.forEach|\.attributes\]\s*\)/);
});

test('los sinks de plantillas de cartas reciben contenido escapado o saneado antes de renderizar', async () => {
  const correspondence = await read('assets/js/views/correspondence-view.js');
  const appView = await read('assets/js/views/app-view.js');
  const authView = await read('assets/js/views/auth-view.js');
  const letter = await read('assets/js/controllers/letter-controller.js');
  const drafts = await read('assets/js/controllers/draft-controller.js');
  const exportService = await read('assets/js/services/draft-export-service.js');
  assert.match(correspondence, /container\.innerHTML = view\.renderLetterContent\(state\)/);
  assert.match(correspondence, /sanitizeRichHtml/);
  assert.match(appView, /escapeHtml/);
  assert.match(authView, /escapeHtml/);
  assert.match(letter, /escapeHtml\(editor\.title/);
  assert.match(letter, /renderLetterBodyHtml\(/);
  assert.match(drafts, /sanitizeRichHtml\(this\.root\.querySelector\('#letter-editor'\)/);
  assert.match(exportService, /sanitizeRichHtml\(/);
});

test('no se introduce innerHTML con contenido de usuario sin una frontera de escape/saneamiento', async () => {
  const sources = [
    'assets/js/views/app-view.js',
    'assets/js/views/auth-view.js',
    'assets/js/views/correspondence-view.js',
    'assets/js/controllers/navigation-controller.js',
    'assets/js/controllers/letter-controller.js',
    'assets/js/controllers/draft-controller.js',
    'assets/js/services/draft-export-service.js',
    'assets/js/utils/dom.js',
    'assets/js/utils/letter-images.js'
  ];
  const contents = await Promise.all(sources.map(read));
  assert.equal(contents.some(source => /insertAdjacentHTML\s*\(/.test(source)), false);
  assert.equal(contents.some(source => /eval\s*\(|new Function\s*\(/.test(source)), false);
});
