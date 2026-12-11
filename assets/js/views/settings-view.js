import { escapeHtml } from '../utils/dom.js';
import { formatDate } from '../utils/format.js';
import { renderPasswordVisibilityButton } from '../utils/password-visibility.js';

function renderDateTime(value, state = {}) {
  const label = escapeHtml(formatDate(value, { timeZone: state.settings?.time_zone }));
  const parsed = value ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return label;
  return `<time datetime="${escapeHtml(parsed.toISOString())}">${label}</time>`;
}

function renderSettingHeading(icon, title, description, extra = '', iconClass = '', headingClass = '') {
  return `
    <div class="setting-card-heading${headingClass ? ` ${headingClass}` : ''}">
      <span class="setting-card-icon${iconClass ? ` ${iconClass}` : ''}" aria-hidden="true">${icon}</span>
      <div>
        <h3>${title}</h3>
        <p>${description}</p>
      </div>
      ${extra}
    </div>`;
}

export function renderSettings(view, state) {
  const settings = state.settings || {};
  const push = state.pushNotifications || {};
  const sessions = state.sessions || [];
  const displayName = state.user?.displayName || '';
  const avatarUrl = state.profile?.avatarUrl || '';
  const avatarPreviewUrl = state.profile?.previewUrl || avatarUrl;
  const avatarInitials = (displayName || state.user?.username || 'NR')
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0] || '')
    .join('')
    .toUpperCase();
  const hasReusablePreview = Boolean(view.avatarNodeCache?.hasSettingsPreview?.(state.profile));
  const avatarPreview = hasReusablePreview
    ? ''
    : `
      <span class="avatar-preview-placeholder" aria-hidden="true">${escapeHtml(avatarInitials)}</span>
      ${avatarPreviewUrl ? `
        <img
          src="${escapeHtml(avatarPreviewUrl)}"
          alt=""
          width="256"
          height="256"
          loading="eager"
          decoding="async"
          fetchpriority="high"
          referrerpolicy="no-referrer">` : ''}`;
  const username = state.user?.username || '';
  const storedEmail = String(state.user?.email || '');
  const contactEmail = storedEmail.endsWith('@accounts.nuestro-rincon.invalid') ? '' : storedEmail;
  const invitation = state.invitation || {};

  let invitationContent = '';
  if (invitation.revealedCode) {
    invitationContent = `
      <div class="invitation-reveal">
        <span class="invitation-code-label">Código de un solo uso</span>
        <code class="invitation-code">${escapeHtml(invitation.revealedCode)}</code>
        <p>Este código solo se muestra ahora y no puede recuperarse desde el servidor. Compártelo en privado y guárdalo antes de salir de esta pantalla.</p>
        <div class="invitation-actions">
          <button class="btn btn-primary" type="button" data-action="copy-invitation">Copiar código</button>
          <button class="btn btn-soft" type="button" data-action="dismiss-invitation-code">Ya lo guardé</button>
        </div>
      </div>`;
  } else if (invitation.pending) {
    invitationContent = `
      <div class="invitation-status">
        <span class="status-pill pending-invitation">Invitación pendiente</span>
        <p>Hay un código vigente${invitation.expiresAt ? ` hasta el <strong>${renderDateTime(invitation.expiresAt, state)}</strong>` : ''}. Por seguridad, solo se conserva su hash y no es posible volver a mostrarlo.</p>
        <p>Si no guardaste o compartiste el código, revoca esta invitación y genera otra.</p>
        <button class="btn btn-danger btn-small" type="button" data-action="revoke-invitation">Revocar invitación</button>
      </div>`;
  } else if (invitation.canCreate) {
    invitationContent = `
      <p>Genera un código privado para la segunda cuenta. Será aleatorio, válido durante siete días y solo podrá utilizarse una vez.</p>
      <button class="btn btn-primary" type="button" data-action="create-invitation">Generar invitación privada</button>`;
  } else if (Number(invitation.accountCount || 0) >= 2) {
    invitationContent = '<p>Las dos cuentas de este espacio ya están ocupadas. No se pueden generar más invitaciones.</p>';
  } else {
    invitationContent = '<p>La invitación no está disponible en este momento. Actualiza la sección o inténtalo de nuevo más tarde.</p>';
  }

  const pushContent = push.supported === false
    ? '<p role="status">Este navegador o contexto no admite Web Push. La aplicación seguirá mostrando las notificaciones dentro de la página.</p>'
    : push.configured
      ? push.subscribed
        ? `
          <span class="status-pill current-session">Notificaciones activadas en este dispositivo</span>
          <button class="btn btn-soft" type="button" data-action="disable-push-notifications">Desactivar avisos externos</button>`
        : `
          <p>${push.permission === 'denied'
            ? 'El navegador bloqueó los avisos. Cambia el permiso desde la configuración del navegador y vuelve a intentarlo.'
            : 'La activación solicitará permiso al navegador únicamente cuando pulses el botón.'}</p>
          <button class="btn btn-primary" type="button" data-action="enable-push-notifications" ${push.permission === 'denied' ? 'disabled' : ''}>Activar avisos externos en este dispositivo</button>`
      : '<p>La función está preparada en la aplicación, pero el servidor aún no tiene configuradas las claves de envío. Por ahora seguirás recibiendo avisos al entrar en la página.</p>';

  const revokeOtherSessions = sessions.some(item => !item.isCurrent)
    ? '<button type="button" class="btn btn-danger btn-small revoke-other-sessions" data-action="revoke-other-sessions">Revocar todas las demás sesiones</button>'
    : '';
  const sessionRows = sessions.length
    ? `
      <div class="session-list">
        ${sessions.map(item => `
          <article class="session-row ${item.isCurrent ? 'is-current' : ''}">
            <span class="session-device-icon" aria-hidden="true">${/mobile|android|iphone|ipad/i.test(item.device_label || item.user_agent || '') ? '▯' : '▣'}</span>
            <div class="session-info">
              <div class="session-title">
                <strong>${escapeHtml(item.device_label || 'Navegador')}</strong>
                ${item.isCurrent ? '<span class="status-pill current-session">Este dispositivo</span>' : ''}
              </div>
              <small>Última actividad: ${renderDateTime(item.last_seen_at, state)}</small>
              <small>Sesión iniciada: ${renderDateTime(item.created_at, state)}</small>
            </div>
            <div class="session-actions">
              ${item.isCurrent
                ? '<span class="session-current-label">Sesión actual</span>'
                : `<button type="button" class="btn btn-danger btn-small" data-action="revoke-session" data-session-id="${escapeHtml(item.id)}">Revocar</button>`}
            </div>
          </article>`).join('')}
      </div>`
    : '<div class="empty-sessions"><span aria-hidden="true">▣</span><p>No se encontraron sesiones activas.</p></div>';

  return `
    <div class="page-heading">
      <div>
        <span class="eyebrow">Tu espacio privado</span>
        <h2>Configuración</h2>
        <p>Personaliza tu perfil, seguridad y preferencias de visualización.</p>
      </div>
    </div>

    <div class="settings-grid">
      <section class="setting-card profile-card">
        ${renderSettingHeading('◎', 'Perfil personal', 'El nombre y la imagen que aparecen dentro de la aplicación.')}
        <div class="profile-avatar-editor">
          <div class="profile-avatar-preview ${avatarPreviewUrl ? 'has-image is-loading' : ''}" role="img" aria-label="Vista previa del avatar" aria-live="polite">
            ${avatarPreview}
          </div>
          <div class="profile-avatar-controls">
            <label class="btn btn-soft" for="profile-avatar-input">${avatarPreviewUrl ? 'Cambiar avatar' : 'Agregar avatar'}</label>
            <input id="profile-avatar-input" class="visually-hidden profile-avatar-input" type="file" accept="image/jpeg,image/png,image/webp" tabindex="0">
            ${avatarUrl ? '<button class="btn btn-ghost btn-small" type="button" data-action="remove-profile-avatar">Quitar avatar</button>' : ''}
            <small class="muted">JPG, PNG o WebP. Se optimiza automáticamente y se conserva de forma privada.</small>
          </div>
        </div>
        <form id="profile-form" method="post">
          <div class="field">
            <label for="profile-name">Nombre para mostrar</label>
            <input id="profile-name" name="displayName" value="${escapeHtml(displayName)}" maxlength="80" autocomplete="name" required>
          </div>
          <button class="btn btn-primary" type="submit">Guardar nombre</button>
        </form>
      </section>

      <section class="setting-card whatsapp-contact-card">
        ${renderSettingHeading('☏', 'Avisos por WhatsApp', 'Comparte tu número de forma voluntaria para que la otra cuenta pueda avisarte cuando te escriba. No se envían mensajes automáticamente.')}
        <form id="whatsapp-contact-form" method="post">
          <div class="field">
            <label for="whatsapp-phone">Tu número de WhatsApp</label>
            <input id="whatsapp-phone" name="phoneNumber" type="tel" inputmode="tel" autocomplete="tel" value="${escapeHtml(state.profile?.whatsappPhone || '')}" placeholder="+573001234567" maxlength="24" aria-describedby="whatsapp-phone-help">
            <small class="muted" id="whatsapp-phone-help">Incluye el signo +, el código de país y tu número. Ejemplo: +573001234567.</small>
          </div>
          <div class="field setting-toggle-field">
            <label class="setting-toggle" for="whatsapp-phone-share">
              <span class="setting-toggle-copy"><strong>Compartir mi número con la otra cuenta</strong><small>La otra persona podrá abrir WhatsApp para avisarte cuando te envíe una carta o respuesta.</small></span>
              <input id="whatsapp-phone-share" class="toggle-input" type="checkbox" name="shareWithPartner" ${state.profile?.whatsappPhoneShared === true ? 'checked' : ''}>
              <span class="toggle-track" aria-hidden="true"></span>
            </label>
          </div>
          <p class="muted">${state.profile?.partnerWhatsAppPhone ? 'La otra persona ya compartió su número contigo. Podrás usarlo para preparar avisos después de enviar cartas.' : 'Para que los avisos funcionen en ambos sentidos, la otra persona también debe guardar su número y activar la opción de compartirlo.'}</p>
          <button class="btn btn-primary" type="submit">Guardar número y permiso</button>
        </form>
      </section>

      <section class="setting-card account-card">
        ${renderSettingHeading('＠', 'Datos de la cuenta', 'Actualiza tu usuario o tu correo de contacto. Se requiere tu contraseña actual para confirmar.')}
        <form id="account-form" method="post">
          <div class="field">
            <label for="account-username">Nombre de usuario</label>
            <input id="account-username" name="username" value="${escapeHtml(username)}" minlength="3" maxlength="48" autocomplete="username" autocapitalize="none" spellcheck="false" required>
            <small class="muted">Letras, acentos, números y . _ @ + - (sin espacios).</small>
          </div>
          <div class="field">
            <label for="account-email">Correo electrónico de contacto</label>
            <input id="account-email" name="email" type="email" value="${escapeHtml(contactEmail)}" maxlength="254" autocomplete="email" placeholder="tucorreo@ejemplo.com">
            <small class="muted">Es informativo: este proyecto no envía correos ni usa el correo para iniciar sesión o recuperar la cuenta.</small>
          </div>
          <div class="field">
            <label for="account-current-password">Contraseña actual</label>
            <span class="password-input-wrap">
              <input id="account-current-password" name="currentPassword" type="password" autocomplete="current-password" minlength="12" maxlength="128" required>
              ${renderPasswordVisibilityButton('account-current-password')}
            </span>
          </div>
          <button class="btn btn-primary" type="submit">Guardar datos de cuenta</button>
        </form>
      </section>

      <section class="setting-card invitation-card">
        ${renderSettingHeading('⌑', 'Invitación privada', 'Controla quién puede ocupar la segunda cuenta de Nuestro Rincón.')}
        ${invitationContent}
      </section>

      <section class="setting-card security-card">
        ${renderSettingHeading('⌑', 'Seguridad', 'Cambia tu contraseña. Se cerrarán las demás sesiones activas y este dispositivo seguirá conectado.')}
        <form id="password-form" method="post">
          <div class="field">
            <label for="password-current">Contraseña actual</label>
            <span class="password-input-wrap">
              <input id="password-current" name="currentPassword" type="password" autocomplete="current-password" minlength="12" maxlength="128" required>
              ${renderPasswordVisibilityButton('password-current')}
            </span>
          </div>
          <div class="field">
            <label for="password-new">Nueva contraseña</label>
            <span class="password-input-wrap">
              <input id="password-new" name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
              ${renderPasswordVisibilityButton('password-new')}
            </span>
            <small class="muted">Utiliza entre 12 y 128 caracteres y evita reutilizar una contraseña anterior.</small>
          </div>
          <div class="field">
            <label for="password-confirm">Confirmar nueva contraseña</label>
            <span class="password-input-wrap">
              <input id="password-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
              ${renderPasswordVisibilityButton('password-confirm')}
            </span>
          </div>
          <button class="btn btn-primary" type="submit">Actualizar contraseña</button>
        </form>
      </section>

      <section class="setting-card recovery-code-card">
        ${renderSettingHeading('⌑', 'Códigos de respaldo', 'Genera diez códigos independientes de un solo uso. Esta operación invalida todos los códigos anteriores.')}
        <form id="recovery-code-form" method="post">
          <div class="field">
            <label for="recovery-rotate-password">Confirma tu contraseña actual</label>
            <span class="password-input-wrap">
              <input id="recovery-rotate-password" name="currentPassword" type="password" autocomplete="current-password" minlength="12" maxlength="128" required>
              ${renderPasswordVisibilityButton('recovery-rotate-password')}
            </span>
          </div>
          <button class="btn btn-soft" type="submit">Generar diez códigos de respaldo</button>
          <small class="muted">Se mostrarán una sola vez. Puedes copiarlos o descargar un archivo cifrado protegido por una frase secreta que solo tú conocerás.</small>
        </form>
      </section>

      <section class="setting-card preferences-card">
        ${renderSettingHeading('◐', 'Preferencias', 'El tema se muestra como vista previa y solo se conserva al pulsar Guardar preferencias. La zona horaria y las notificaciones también se guardan con este botón.')}
        <form id="settings-form" method="post">
          <div class="field">
            <label for="settings-theme">Tema de la aplicación</label>
            <select id="settings-theme" name="theme">
              <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Claro</option>
              <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Oscuro</option>
              <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>Sistema (seguir dispositivo)</option>
            </select>
            <small class="muted">Puedes probar otro tema; si sales de Configuración sin guardar, volverá el último tema guardado. Sistema sigue la apariencia de tu dispositivo.</small>
          </div>
          <div class="field">
            <label for="settings-timezone">Zona horaria</label>
            <select id="settings-timezone" name="timeZone">
              <option value="America/Bogota" ${settings.time_zone === 'America/Bogota' ? 'selected' : ''}>Bogotá (Colombia)</option>
              <option value="UTC" ${settings.time_zone === 'UTC' ? 'selected' : ''}>UTC</option>
              <option value="America/Mexico_City" ${settings.time_zone === 'America/Mexico_City' ? 'selected' : ''}>Ciudad de México</option>
              <option value="Europe/Madrid" ${settings.time_zone === 'Europe/Madrid' ? 'selected' : ''}>Madrid</option>
            </select>
          </div>
          <div class="field setting-toggle-field">
            <label class="setting-toggle" for="settings-notifications">
              <span class="setting-toggle-copy">
                <strong>Notificaciones dentro de la aplicación</strong>
                <small>Mostrar avisos de cartas y respuestas nuevas.</small>
              </span>
              <input id="settings-notifications" class="toggle-input" type="checkbox" name="notifications" ${settings.in_app_notifications_enabled ? 'checked' : ''}>
              <span class="toggle-track" aria-hidden="true"></span>
            </label>
          </div>
          <button class="btn btn-primary" type="submit">Guardar preferencias</button>
        </form>
      </section>

      <section class="setting-card push-notifications-card">
        ${renderSettingHeading('♢', 'Avisos fuera de la aplicación', 'Recibe un aviso del dispositivo cuando llegue una carta o una respuesta, incluso con la página cerrada.')}
        <p class="muted">El aviso solo dirá que tienes una nueva carta. No incluye el título, el remitente ni el contenido. La entrega depende del navegador, del sistema operativo y de la conexión.</p>
        ${pushContent}
      </section>

      <section class="setting-card sessions-card">
        ${renderSettingHeading('▣', 'Sesiones y dispositivos', 'Sesiones activas de tu cuenta. Puedes cerrar las que ya no reconozcas.', revokeOtherSessions, '', 'sessions-card-heading')}
        <div class="sessions-card-body">
          ${sessionRows}
        </div>
      </section>

      <section class="setting-card danger-zone-card">
        ${renderSettingHeading('!', 'Eliminar mi cuenta', 'Acción permanente: no podrás volver a iniciar sesión con esta cuenta.', '', 'danger-icon')}
        <div class="danger-explainer">
          <p>Se eliminarán tu perfil, preferencias, sesiones, avisos y borradores privados. Las cartas que ya enviaste podrán permanecer en el buzón de la otra persona, identificadas como <strong>Cuenta eliminada</strong>.</p>
          <p>Para continuar, confirma tu contraseña actual y escribe <strong>ELIMINAR</strong>.</p>
        </div>
        <form id="delete-account-form" class="delete-account-form" method="post">
          <div class="field">
            <label for="delete-account-password">Contraseña actual</label>
            <span class="password-input-wrap">
              <input id="delete-account-password" name="currentPassword" type="password" autocomplete="current-password" minlength="12" maxlength="128" required>
              ${renderPasswordVisibilityButton('delete-account-password')}
            </span>
          </div>
          <div class="field">
            <label for="delete-account-confirmation">Escribe ELIMINAR para confirmar</label>
            <input id="delete-account-confirmation" name="confirmation" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="ELIMINAR" required>
          </div>
          <button class="btn btn-danger" type="submit">Eliminar mi cuenta permanentemente</button>
        </form>
      </section>
    </div>`;
}
