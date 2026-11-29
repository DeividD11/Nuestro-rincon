/** Adds an accessible, non-submitting visibility control to every password field. */
export function enhancePasswordInputs(root) {
  if (!root?.querySelectorAll) return 0;
  let enhanced = 0;
  for (const input of root.querySelectorAll('input[type="password"]')) {
    const existingWrapper = input.closest('.password-control');
    if (existingWrapper) {
      // Re-renders and repeated enhancement must leave exactly one app control.
      const controls = [...existingWrapper.querySelectorAll('.password-visibility-toggle')];
      for (const duplicate of controls.slice(1)) duplicate.remove();
      if (controls.length) continue;
    }
    const parent = input.parentNode;
    if (!parent) continue;

    const wrapper = existingWrapper || document.createElement('span');
    wrapper.className = 'password-control';
    if (!existingWrapper) {
      parent.insertBefore(wrapper, input);
      wrapper.append(input);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'password-visibility-toggle';
    button.dataset.action = 'toggle-password';
    button.setAttribute('aria-label', 'Mostrar contraseña');
    button.setAttribute('aria-pressed', 'false');
    button.title = 'Mostrar contraseña';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg><span>Mostrar</span>';
    wrapper.append(button);
    enhanced++;
  }
  return enhanced;
}
