const escapeAttribute = value => String(value ?? '').replace(/[&"<>']/g, character => ({
  '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;', "'": '&#39;'
})[character]);

/** Renderiza un control accesible de mostrar/ocultar para un input de contraseña. */
export function renderPasswordVisibilityButton(inputId) {
  const id = String(inputId || '').trim();
  if (!id) return '';
  return `<button class="password-visibility-toggle" type="button" data-action="toggle-password-visibility" aria-controls="${escapeAttribute(id)}" aria-label="Mostrar contraseña" title="Mostrar contraseña" aria-pressed="false">
    <svg class="password-visibility-icon password-visibility-icon-show" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"></path><circle cx="12" cy="12" r="2.6"></circle></svg>
    <svg class="password-visibility-icon password-visibility-icon-hide" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 3l18 18M10.6 6.2A10.9 10.9 0 0 1 12 6c6.5 0 10 6 10 6a15.4 15.4 0 0 1-3.1 3.8M6.2 6.3C3.5 8.1 2 12 2 12s3.5 6 10 6c1 0 2-.2 2.8-.5"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path></svg>
  </button>`;
}

/** Cambia solo el tipo del campo y el estado accesible del control; nunca modifica su valor. */
export function togglePasswordVisibility(input, button) {
  if (!input || !button || !['password', 'text'].includes(input.type)) return false;
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  const label = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', label);
  button.setAttribute('title', label);
  return visible;
}

/** Resuelve el input asociado al botón sin construir selectores a partir de atributos. */
export function togglePasswordVisibilityForControl(root, button) {
  const inputId = String(button?.getAttribute?.('aria-controls') || '');
  if (!inputId || typeof root?.querySelectorAll !== 'function') return false;
  const input = Array.from(root.querySelectorAll('input')).find(candidate => candidate.id === inputId);
  if (!input) return false;
  return togglePasswordVisibility(input, button);
}
