import test from 'node:test';
import { readAppViewSource } from './helpers/view-source.mjs';
import assert from 'node:assert/strict';
import { readCssBundle } from './helpers/style-source.mjs';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('el saludo utiliza una ilustración adaptable sin depender de un glifo de fuente', async () => {
  const view = await readAppViewSource();
  const css = await readCssBundle();
  const start = view.indexOf('class="greeting-card"');
  const end = view.indexOf('</section>', start);
  const markup = view.slice(start, end);
  assert.match(markup, /class="greeting-art" aria-hidden="true"/);
  assert.match(markup, /greeting-art-envelope/);
  assert.match(markup, /greeting-art-paper/);
  assert.doesNotMatch(markup, />✉<\/div>/);
  assert.match(css, /\.greeting-card\s*\{[\s\S]*display:\s*grid/);
  assert.match(css, /\.greeting-art\s*\{[\s\S]*position:\s*relative/);
  assert.match(css, /\.greeting-art-envelope::after/);
});

test('el diseño define ajustes explícitos para móvil estrecho, móvil ancho, tablet y escritorio', async () => {
  const css = await readCssBundle();
  for (const query of [
    '@media (max-width: 360px)',
    '@media (max-width: 399px)',
    '@media (max-width: 720px)',
    '@media (min-width: 721px) and (max-width: 1024px)',
    '@media (min-width: 1200px) and (max-width: 1439px)',
    '@media (min-width: 1440px) and (max-width: 2199px)',
    '@media (min-width: 2200px)'
  ]) assert.ok(css.includes(query), `Falta el breakpoint ${query}`);
  assert.match(css, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(84px,\s*27%\)/);
  assert.match(css, /html\[data-theme="dark"\] \.greeting-art-envelope/);
});

test('los controles y superficies tienen estados de foco visibles y adaptación táctil', async () => {
  const css = await readCssBundle();
  assert.match(css, /button:focus-visible[\s\S]*outline:/);
  assert.match(css, /@media \(hover: none\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.letter-card:not\(\.compact\) \{[\s\S]*display:\s*grid/);
});


test('el botón Imagen usa columnas internas para contener icono y etiqueta en cualquier ancho', async () => {
  const css = await readCssBundle();
  assert.match(css, /\.app-shell \.editor-toolbar > \.image-tool-btn\s*\{[\s\S]*box-sizing:\s*border-box[\s\S]*display:\s*grid !important[\s\S]*grid-template-columns:\s*18px minmax\(0, 1fr\)[\s\S]*width:\s*100px[\s\S]*flex:\s*0 0 100px[\s\S]*overflow:\s*hidden/);
  assert.match(css, /\.app-shell \.editor-toolbar > \.image-tool-btn > \.image-tool-icon\s*\{[\s\S]*grid-column:\s*1[\s\S]*width:\s*18px[\s\S]*max-width:\s*18px/);
  assert.match(css, /\.app-shell \.editor-toolbar > \.image-tool-btn > span\s*\{[\s\S]*grid-column:\s*2[\s\S]*display:\s*block !important[\s\S]*min-width:\s*0[\s\S]*overflow:\s*hidden[\s\S]*white-space:\s*nowrap/);
  assert.match(css, /@media \(max-width: 440px\)[\s\S]*\.app-shell \.editor-toolbar > \.image-tool-btn > span\s*\{ display: block !important; \}/);
  assert.doesNotMatch(css, /@media \(max-width: 440px\)[\s\S]*\.app-shell \.image-tool-btn > span \{ display:none !important; \}/);
});
