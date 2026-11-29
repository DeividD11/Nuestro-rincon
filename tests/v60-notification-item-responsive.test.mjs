import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('las miniaturas de notificación usan las mismas dimensiones responsive que letter-card', async () => {
  const themeCss = await read('../assets/css/theme-light-polish.css');
  const appCss = await read('../assets/css/app.css');
  const componentCss = await read('../assets/css/app-components.css');

  // Escritorio y tablet: .letter-stamp de letter-card mide 42 × 42 px.
  assert.match(appCss, /\.letter-stamp\{[^}]*width:42px;height:42px/);
  assert.match(themeCss, /\.notification-item > \.notification-type-icon\s*\{[^}]*flex:\s*0 0 42px;[^}]*width:\s*42px;[^}]*height:\s*42px;/);

  // En móvil, letter-card fija el sello a 38 × 38 px y las notificaciones hacen lo mismo.
  assert.match(componentCss, /@media \(max-width: 720px\)[\s\S]*?\.letter-card:not\(\.compact\) > \.letter-stamp[^}]*width: 38px; height: 38px;/);
  assert.match(themeCss, /@media \(max-width: 720px\)[\s\S]*?\.notification-item > \.notification-type-icon\s*\{[^}]*flex-basis:\s*38px;[^}]*width:\s*38px;[^}]*height:\s*38px;/);
});

test('el texto flexible de una notificación ya no puede expandir el sello de imagen', async () => {
  const appCss = await read('../assets/css/app.css');
  const themeCss = await read('../assets/css/theme-light-polish.css');

  assert.match(appCss, /\.notification-item>\.notification-content\{min-width:0;flex:1 1 180px\}/);
  assert.doesNotMatch(appCss, /\.notification-item>div\{min-width:0;flex:1 1 180px\}/);
  assert.match(themeCss, /\.notification-item > \.notification-type-icon\s*\{[^}]*min-width:\s*42px;[^}]*max-width:\s*42px/);
  assert.match(themeCss, /@media \(max-width: 720px\)[\s\S]*?\.notification-item > \.notification-type-icon\s*\{[^}]*min-width:\s*38px;[^}]*max-width:\s*38px/);
});
