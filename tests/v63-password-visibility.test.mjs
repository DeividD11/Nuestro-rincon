import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderPasswordVisibilityButton, togglePasswordVisibility, togglePasswordVisibilityForControl } from '../assets/js/utils/password-visibility.js';
import { renderLogin, renderRegister, renderRecovery, renderRecoveryCode } from '../assets/js/views/auth-view.js';
import { renderSettings } from '../assets/js/views/settings-view.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

function makeView() {
  return { root: { innerHTML: '' }, avatarNodeCache: { hasSettingsPreview: () => false } };
}

function getSettingsMarkup() {
  return renderSettings(makeView(), {
    settings: {}, pushNotifications: {}, sessions: [], user: { username: 'persona' }, profile: null
  });
}

test('cada campo de contraseña de acceso, recuperación y configuración tiene un botón propio', () => {
  const view = makeView();
  renderLogin(view);
  const login = view.root.innerHTML;
  renderRegister(view);
  const register = view.root.innerHTML;
  renderRecovery(view);
  const recovery = view.root.innerHTML;
  renderRecoveryCode(view, Array.from({ length: 10 }, (_, i) => `codigo-${i}`), { bundle: true });
  const exportRecovery = view.root.innerHTML;
  const settings = getSettingsMarkup();
  const allMarkup = [login, register, recovery, exportRecovery, settings].join('\n');
  const passwordInputs = [...allMarkup.matchAll(/<input\b(?=[^>]*\btype="password")[^>]*>/g)];
  const controls = [...allMarkup.matchAll(/data-action="toggle-password-visibility"/g)];
  assert.equal(passwordInputs.length, 12, 'todos los campos conocidos de contraseña deben quedar cubiertos');
  assert.equal(controls.length, passwordInputs.length, 'cada campo debe tener exactamente un botón');
  const normalizedMarkup = allMarkup.replace(/>\s+</g, '><');
  for (const match of passwordInputs) {
    const inputMarkup = match[0];
    const id = inputMarkup.match(/\bid="([^"]+)"/)?.[1];
    assert.ok(id, 'cada input de contraseña debe conservar su id');
    const wrapper = `<span class="password-input-wrap">${inputMarkup}<button class="password-visibility-toggle"`;
    const start = normalizedMarkup.indexOf(wrapper);
    assert.notEqual(start, -1, `El campo ${id} debe estar dentro de su wrapper`);
    const buttonMarkup = normalizedMarkup.slice(start, start + 700);
    assert.ok(buttonMarkup.includes(`aria-controls="${id}"`), `El botón debe controlar ${id}`);
  }

});

test('el botón se genera con nombre accesible, relación de control y estado inicial oculto', () => {
  const markup = renderPasswordVisibilityButton('password-new');
  assert.match(markup, /type="button"/);
  assert.match(markup, /data-action="toggle-password-visibility"/);
  assert.match(markup, /aria-controls="password-new"/);
  assert.match(markup, /aria-label="Mostrar contraseña"/);
  assert.match(markup, /aria-pressed="false"/);
  assert.match(markup, /password-visibility-icon-show/);
  assert.match(markup, /password-visibility-icon-hide/);
  assert.equal(renderPasswordVisibilityButton(''), '');
  assert.match(renderPasswordVisibilityButton('field&\"<'), /aria-controls=\"field&amp;&quot;&lt;\"/);
});

test('mostrar y ocultar se puede repetir sin borrar ni modificar el valor del campo', () => {
  const input = { type: 'password', value: 'Contraseña-super-segura-2026' };
  const attributes = new Map();
  const button = { setAttribute(name, value) { attributes.set(name, value); } };
  assert.equal(togglePasswordVisibility(input, button), true);
  assert.equal(input.type, 'text');
  assert.equal(input.value, 'Contraseña-super-segura-2026');
  assert.equal(attributes.get('aria-pressed'), 'true');
  assert.equal(attributes.get('aria-label'), 'Ocultar contraseña');
  assert.equal(togglePasswordVisibility(input, button), false);
  assert.equal(input.type, 'password');
  assert.equal(input.value, 'Contraseña-super-segura-2026');
  assert.equal(attributes.get('aria-pressed'), 'false');
  assert.equal(attributes.get('aria-label'), 'Mostrar contraseña');
  assert.equal(togglePasswordVisibility(input, button), true);
  assert.equal(input.type, 'text');
});

test('el conmutador resuelve el input mediante aria-controls y admite clics repetidos', () => {
  const input = { id: 'login-password', type: 'password', value: 'mi-valor' };
  const attributes = new Map([['aria-controls', 'login-password']]);
  const button = { getAttribute: name => attributes.get(name) || null, setAttribute: (name, value) => attributes.set(name, value) };
  const root = { querySelectorAll: selector => selector === 'input' ? [input] : [] };
  assert.equal(togglePasswordVisibilityForControl(root, button), true);
  assert.equal(input.type, 'text');
  assert.equal(togglePasswordVisibilityForControl(root, button), false);
  assert.equal(input.type, 'password');
  assert.equal(togglePasswordVisibilityForControl(root, button), true);
  assert.equal(input.type, 'text');
  assert.equal(input.value, 'mi-valor');
});

test('el conmutador no falla con controles sin destino o con inputs incompatibles', () => {
  const button = { getAttribute: name => name === 'aria-controls' ? 'missing-field' : null, setAttribute() {} };
  assert.equal(togglePasswordVisibilityForControl(null, button), false);
  assert.equal(togglePasswordVisibilityForControl({ querySelectorAll: () => [] }, button), false);
  assert.equal(togglePasswordVisibilityForControl({ querySelectorAll: () => [{ id: 'missing-field', type: 'email' }] }, button), false);
  assert.equal(togglePasswordVisibility(null, button), false);
  assert.equal(togglePasswordVisibility({ type: 'email' }, button), false);
});

test('el controlador delegado entrega el clic del botón al conmutador reutilizable', async () => {
  const handler = await read('../assets/js/controllers/app-click-handler.js');
  assert.match(handler, /case 'toggle-password-visibility':[\s\S]*?togglePasswordVisibilityForControl\(this\.root, actionTarget\)/);
});

test('los controles tienen un área de toque y foco visible en escritorio y móvil', async () => {
  const css = await read('../assets/css/password-visibility.css');
  const index = await read('../index.html');
  const handler = await read('../assets/js/controllers/app-click-handler.js');
  assert.match(css, /\.password-visibility-toggle\s*\{[\s\S]*?width:\s*38px;[\s\S]*?height:\s*38px/);
  assert.match(css, /@media\s*\(max-width:\s*720px\)[\s\S]*?width:\s*40px;[\s\S]*?height:\s*40px/);
  assert.match(css, /\.password-visibility-toggle:focus-visible/);
  assert.match(css, /aria-pressed="true"/);
  assert.match(index, /assets\/css\/password-visibility\.css/);
  assert.match(handler, /case 'toggle-password-visibility'/);
});
