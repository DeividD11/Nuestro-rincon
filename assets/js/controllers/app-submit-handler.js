import { putLocalDraft, getLocalDraft, deleteLocalDraft, deleteLocalDraftsForUserStrict } from '../services/local-drafts.js';
import { ApiError } from '../services/api-client.js';
import { plainTextFromHtml, sanitizeRichHtml, showToast, showConfirmDialog, escapeHtml, beginActionToast } from '../utils/dom.js';
import { readPendingRecovery, createPendingRegistration, clearPendingRecovery, markPendingRecoveryConfirmed, isUncertainRequestError } from '../services/recovery-handoff.js';
import { encryptRecoveryVault, decryptRecoveryVault, downloadRecoveryVault } from '../services/recovery-vault.js';
import { captureSessionSnapshot, hasSameSessionIdentity, isCurrentSession } from '../utils/session-context.js';
import { normalizeWhatsAppPhone } from '../services/whatsapp-notice.js';

export async function handleSubmit(event) {
const form = event.target;
if (!(form instanceof HTMLFormElement)) return;
event.preventDefault();
const data = Object.fromEntries(new FormData(form).entries());
const button = form.querySelector('button[type="submit"]');
if (button) { button.disabled = true; button.dataset.originalText = button.textContent; button.textContent = 'Un momento…'; }
const actionFeedbackMessages = {
  'login-form': 'Iniciando sesión…',
  'register-form': 'Creando tu cuenta…',
  'settings-form': 'Guardando las preferencias…',
  'recovery-form': 'Actualizando la contraseña…',
  'recovery-vault-import-form': 'Desbloqueando la copia de recuperación…',
  'recovery-vault-export-form': 'Protegiendo los códigos de recuperación…',
  'profile-form': 'Actualizando tu nombre…',
  'whatsapp-contact-form': 'Guardando tu número de WhatsApp…',
  'account-form': 'Actualizando los datos de tu cuenta…',
  'password-form': 'Actualizando tu contraseña…',
  'recovery-code-form': 'Renovando los códigos de recuperación…'
};
let actionFeedback = actionFeedbackMessages[form.id] ? beginActionToast(actionFeedbackMessages[form.id]) : null;
const sessionScopedForm = new Set(['settings-form', 'profile-form', 'whatsapp-contact-form', 'account-form', 'password-form', 'delete-account-form', 'recovery-code-form']).has(form.id);
const sessionOwner = sessionScopedForm ? captureSessionSnapshot(this.session) : null;
const sessionIsCurrent = () => !sessionScopedForm || isCurrentSession(this.session, sessionOwner);
const assertSessionCurrent = () => {
  if (!sessionIsCurrent()) {
    const error = new Error('La sesión cambió mientras se procesaba la operación. No se aplicaron sus resultados a la cuenta actual.');
    error.code = 'SESSION_CONTEXT_CHANGED';
    error.silent = true;
    throw error;
  }
};
try {
  if (form.id === 'login-form') {
    await this.session.login(data.identifier, data.password);
    this.setupSessionLifecycle?.();
    actionFeedback?.update('Acceso verificado. Preparando tu espacio privado…');
    this.resetPrivateSessionState(this.session.user);
    this.applyTheme(this.readCachedTheme() || 'system');
    this.loadPreferencesInBackground();
    actionFeedback?.update('Cargando tus cartas y sincronizando notificaciones…');
    await this.openRoute('home');
    this.startNotificationPolling();
    this.startSessionRefreshPolling();
    actionFeedback?.success('Sesión iniciada. Tu rincón ya está actualizado.');
  } else if (form.id === 'register-form') {
    const pending = this.getRegistrationRecoveryHandoff(data);
    const registrationCodes = Array.isArray(pending.recoveryCodes) ? pending.recoveryCodes : [pending.recoveryCode];
    this._lastRecoveryCodes = registrationCodes;
    this._lastRecoveryCode = registrationCodes.join('\n');
    this._recoveryContinueRoute = 'home';
    const result = await this.session.register({
      ...data,
      invitationCode: pending.invitationCode,
      displayName: pending.displayName,
      username: pending.username,
      requestId: pending.requestId,
      ...(pending.purpose === 'registration_bundle' ? { recoveryCodes: registrationCodes } : { recoveryCode: pending.recoveryCode })
    });
    data.password = '';
    history.replaceState(null, '', location.pathname);
    if (result.recoveryCodeCurrent === false) {
      this._lastRecoveryCode = '';
      this._lastRecoveryCodes = [];
      clearPendingRecovery();
      this.state.user = this.session.user;
      this._recoveryContinueRoute = 'home';
      this.view.renderRecoveryCode('', {
        codeCurrent: false,
        message: result.message || 'La cuenta ya existe, pero el código de este intento fue sustituido. Inicia sesión y genera uno nuevo desde Configuración → Seguridad.',
        continueLabel: this.session.user ? 'Continuar a la aplicación' : 'Ir al inicio de sesión'
      });
      if (this.session.user) this.startSessionRefreshPolling();
      actionFeedback?.info(result.message || 'La cuenta ya está creada. Inicia sesión para continuar.');
      return;
    }
    if (result.recoveryCodeCurrent === true) markPendingRecoveryConfirmed();
    this.resetPrivateSessionState(this.session.user);
    if (this.session.user) {
      this.localDraftKey = this.localDraftKeyFor('new');
      this.applyTheme(this.readCachedTheme() || 'system');
      // No iniciar renovaciones periódicas mientras el código recién
      // emitido está visible. La persona debe poder copiarlo sin que una
      // comprobación de sesión reemplace esta pantalla. El polling se
      // reanuda al pulsar «Ya lo guardé».
      this.stopSessionRefreshPolling();
      this.stopNotificationPolling();
    }
    const registrationBundle = pending.purpose === 'registration_bundle';
    this.view.renderRecoveryCode(registrationBundle ? registrationCodes : registrationCodes[0], {
      bundle: registrationBundle,
      message: result.authenticated === false
        ? `La cuenta se creó y ${registrationBundle ? 'los diez códigos quedaron registrados' : 'el código quedó registrado'}, pero no se pudo abrir la sesión. Guarda ${registrationBundle ? 'los códigos' : 'el código'}; después inicia sesión con tu usuario y contraseña. Si hace falta, puedes reintentar el mismo registro sin gastar otra invitación.`
        : `Guarda ${registrationBundle ? 'los diez códigos' : 'el código'} fuera de este dispositivo y no los compartas. Se conservan temporalmente en este navegador hasta que confirmes que ya los guardaste.`,
      retryAvailable: result.authenticated === false,
      retryLabel: 'Reintentar el registro',
      continueLabel: this.session.user ? (registrationBundle ? 'Ya guardé los diez códigos' : 'Ya lo guardé') : (registrationBundle ? 'Ya guardé los diez códigos; ir al acceso' : 'Ya lo guardé; ir al acceso')
    });
    actionFeedback?.success(result.authenticated === false
      ? 'La cuenta se creó. Guarda los códigos de recuperación e inicia sesión.'
      : 'La cuenta se creó correctamente. Guarda los códigos de recuperación antes de continuar.');
  } else if (form.id === 'recovery-form') {
    await this.session.api.auth('recover-with-code', {
      username: data.username,
      recoveryCode: data.recoveryCode,
      password: data.password
    });
    actionFeedback?.success('La contraseña fue actualizada. Por seguridad se invalidaron los demás códigos de respaldo. Inicia sesión y genera un conjunto nuevo.');
    this.view.renderLogin();
  } else if (form.id === 'recovery-vault-import-form') {
    const file = data.vaultFile;
    if (!file || typeof file.text !== 'function' || file.size > 100_000) throw new Error('Selecciona una copia JSON válida de Nuestro Rincón.');
    const codes = await decryptRecoveryVault(await file.text(), data.passphrase);
    const select = this.root.querySelector('#recovery-vault-code-select');
    const selectField = this.root.querySelector('#recovery-vault-code-field');
    const input = this.root.querySelector('#recovery-code');
    const status = this.root.querySelector('#recovery-vault-import-status');
    if (!select || !selectField || !input || !status) throw new Error('No se encontró el formulario de recuperación para cargar los códigos.');
    select.replaceChildren(...codes.map((code, index) => {
      const option = document.createElement('option');
      option.value = code;
      option.textContent = `Código de respaldo ${index + 1}`;
      return option;
    }));
    selectField.hidden = false;
    input.value = codes[0];
    status.textContent = 'Copia desbloqueada. Se encontraron diez códigos; elige uno que no hayas utilizado.';
    actionFeedback?.success('La copia protegida se abrió. Selecciona un código disponible.');
    form.reset();
  } else if (form.id === 'recovery-vault-export-form') {
    if (data.passphrase !== data.confirmPassphrase) throw new Error('Las frases secretas no coinciden.');
    const codes = this._lastRecoveryCodes;
    if (!Array.isArray(codes) || codes.length !== 10) throw new Error('No hay diez códigos disponibles para proteger.');
    const vault = await encryptRecoveryVault(codes, data.passphrase);
    downloadRecoveryVault(vault);
    actionFeedback?.success('La copia cifrada se descargó. Conserva también su frase secreta.');
    form.reset();
  } else if (form.id === 'profile-form') {
    assertSessionCurrent();
    const result = await this.repository.renameProfile(data.displayName.trim());
    assertSessionCurrent();
    this.session.user = { ...this.session.user, ...result.user };
    this.state.user = this.session.user;
    actionFeedback?.success('Tu nombre se actualizó correctamente.');
    this.render();
  } else if (form.id === 'whatsapp-contact-form') {
    assertSessionCurrent();
    const rawPhone = String(data.phoneNumber || '').trim();
    const phoneNumber = normalizeWhatsAppPhone(rawPhone);
    const shareWithPartner = data.shareWithPartner === 'on';
    if (rawPhone && !phoneNumber) throw new Error('Introduce un número válido en formato internacional, por ejemplo +573001234567.');
    if (shareWithPartner && !phoneNumber) throw new Error('Añade tu número antes de compartirlo con la otra cuenta.');
    const result = await this.repository.updateWhatsAppContact({ phoneNumber, shareWithPartner });
    assertSessionCurrent();
    if (!result?.profile || typeof result.profile.whatsappPhoneShared !== 'boolean') {
      throw new Error('El servidor no confirmó la actualización de tu número y permiso de compartir.');
    }
    this.state.profile = { ...(this.state.profile || {}), ...result.profile };
    actionFeedback?.success('Tu número y preferencia de privacidad se guardaron correctamente.');
    this.render();
  } else if (form.id === 'account-form') {
    assertSessionCurrent();
    const result = await this.session.api.auth('account:update', {
      username: data.username,
      email: data.email,
      currentPassword: data.currentPassword
    });
    assertSessionCurrent();
    this.session.user = { ...this.session.user, ...result.user };
    this.state.user = this.session.user;
    actionFeedback?.success('Los datos de tu cuenta se actualizaron correctamente.');
    this.render();
  } else if (form.id === 'password-form') {
    assertSessionCurrent();
    if (data.newPassword !== data.confirmPassword) throw new Error('La confirmación de la nueva contraseña no coincide.');
    await this.session.api.auth('password:update', {
      currentPassword: data.currentPassword,
      newPassword: data.newPassword
    });
    assertSessionCurrent();
    await this.repository.sessions().then(result => {
      if (sessionIsCurrent()) this.state.sessions = result.sessions || [];
    }).catch(() => {});
    assertSessionCurrent();
    actionFeedback?.success('La contraseña se actualizó y las demás sesiones se cerraron.');
    this.render();
  } else if (form.id === 'recovery-code-form') {
    const pending = this.getRotationRecoveryHandoff();
    this._recoveryContinueRoute = 'settings';
    this.stopSessionRefreshPolling();
    this.stopNotificationPolling();
    if (pending.purpose === 'rotation') {
      // Compatibilidad: no descartar una rotación de un solo código creada antes de esta versión.
      this._lastRecoveryCode = pending.recoveryCode;
      this._lastRecoveryCodes = [pending.recoveryCode];
      assertSessionCurrent();
      const result = await this.session.api.auth('recovery-code:rotate', {
        currentPassword: data.currentPassword,
        recoveryCode: pending.recoveryCode,
        requestId: pending.requestId
      });
      assertSessionCurrent();
      markPendingRecoveryConfirmed();
      this.view.renderRecoveryCode(pending.recoveryCode, {
        message: result.alreadyRotated
          ? 'La renovación anterior ya se había completado. Este es el mismo código; guárdalo fuera de este dispositivo.'
          : 'El código nuevo ya está activo y el anterior quedó invalidado. Guárdalo fuera de este dispositivo.',
        retryAvailable: true,
        retryLabel: 'Volver a Seguridad',
        continueLabel: 'Ya guardé el nuevo código'
      });
    } else {
      this._lastRecoveryCodes = pending.recoveryCodes;
      this._lastRecoveryCode = pending.recoveryCodes.join('\n');
      assertSessionCurrent();
      const result = await this.session.api.auth('recovery-codes:rotate', {
        currentPassword: data.currentPassword,
        recoveryCodes: pending.recoveryCodes,
        requestId: pending.requestId
      });
      assertSessionCurrent();
      markPendingRecoveryConfirmed();
      this.view.renderRecoveryCode(pending.recoveryCodes, {
        bundle: true,
        message: result.alreadyRotated
          ? 'Este conjunto de diez códigos ya se había activado. Es la misma operación; guárdalo o descarga la copia cifrada.'
          : 'Los diez códigos están activos. Cada uno se puede usar una sola vez. Los códigos anteriores quedaron invalidados.',
        retryAvailable: true,
        retryLabel: 'Volver a Seguridad',
        continueLabel: 'Ya guardé los diez códigos'
      });
    }
    actionFeedback?.success('Los códigos de recuperación se renovaron correctamente. Guárdalos fuera de este dispositivo.');
  } else if (form.id === 'delete-account-form') {
    if (data.confirmation !== 'ELIMINAR') throw new Error('Escribe exactamente ELIMINAR para confirmar la eliminación de tu cuenta.');
    const approved = await showConfirmDialog({
      tone: 'danger',
      title: 'Eliminar tu cuenta',
      message: 'Esta acción eliminará tu perfil, preferencias, sesiones y borradores.',
      detail: 'Las cartas ya enviadas pueden permanecer en el buzón de la otra persona con el nombre “Cuenta eliminada”. Esta operación no se puede deshacer.',
      confirmLabel: 'Eliminar cuenta',
      cancelLabel: 'Conservar cuenta'
    });
    if (!approved) return;
    assertSessionCurrent();
    actionFeedback = beginActionToast('Eliminando tu cuenta de manera segura…');
    const userId = sessionOwner.userId;
    const result = await this.session.api.auth('account:delete', {
      currentPassword: data.currentPassword,
      confirmation: data.confirmation
    });
    if (!result.deleted) throw new Error('La cuenta no pudo eliminarse.');
    let localCleanupError = null;
    const stillOwnsDeletedAccount = hasSameSessionIdentity(this.session, sessionOwner);
    try {
      if (stillOwnsDeletedAccount) {
        // Invalidar antes de esperar IndexedDB: cualquier respuesta asíncrona de
        // la cuenta eliminada deja de ser válida y no puede volver a escribir.
        this.invalidateSessionOperations?.('account-deleted');
        this.stopNotificationPolling();
        this.stopSessionRefreshPolling();
        this.sessionChannel?.postMessage({ type: 'session-revoked', sessionId: sessionOwner.sessionId });
        this.closeSessionLifecycle?.();
        this.session.clearSession();
        this.resetPrivateSessionState(null);
        this.state.editor = null;
      }
      await deleteLocalDraftsForUserStrict(userId);
    } catch (error) {
      localCleanupError = error;
    } finally {
      // Siempre se intenta retirar el respaldo sensible local, incluso si
      // IndexedDB está bloqueado. No se toca una sesión nueva iniciada después.
      for (const key of [`nuestro-rincon:theme:${userId}`, `nuestro-rincon:draft-emergency:${userId}`]) {
        try { localStorage.removeItem(key); }
        catch (error) { localCleanupError ||= error; }
      }
      if (!this.session?.user?.id) {
        this.stopNotificationPolling();
        this.stopSessionRefreshPolling();
        this.operationRegistry?.abortAll?.('account-deleted-finally');
        this.closeSessionLifecycle?.();
      }
    }
    if (!stillOwnsDeletedAccount) {
      actionFeedback?.dismiss?.();
      return;
    }
    if (localCleanupError) {
      const warning = 'La cuenta se eliminó en el servidor y la sesión se cerró, pero no se pudo confirmar la limpieza de todos los datos locales de este navegador. Cierra las demás pestañas de Nuestro Rincón y vuelve a abrir el sitio para completar la limpieza.';
      this.view.renderLogin('', warning);
      const cleanupError = new Error(warning);
      cleanupError.code = 'LOCAL_CLEANUP_INCOMPLETE';
      cleanupError.cause = localCleanupError;
      throw cleanupError;
    }
    this.view.renderLogin('', 'Tu cuenta se eliminó correctamente. Las cartas ya enviadas se conservaron para la otra persona.');
    actionFeedback.success('Tu cuenta se eliminó correctamente.');
  } else if (form.id === 'settings-form') {
    const formData = new FormData(form);
    const themeVersion = this._themePreferenceVersion || 0;
    const payload = {
      theme: formData.get('theme') || 'system',
      timeZone: formData.get('timeZone'),
      notificationsEnabled: formData.get('notifications') === 'on'
    };
    assertSessionCurrent();
    const result = await this.repository.saveSettings(payload);
    assertSessionCurrent();
    const themeChangedWhileSaving = themeVersion !== (this._themePreferenceVersion || 0);
    const currentTheme = this.state.settings.theme;
    const savedTheme = ['light', 'dark', 'system'].includes(result.settings?.theme)
      ? result.settings.theme : payload.theme;
    this._savedThemePreference = savedTheme;
    this.state.settings = {
      ...this.state.settings,
      ...(result.settings || {}),
      theme: themeChangedWhileSaving ? currentTheme : savedTheme
    };
    if (!themeChangedWhileSaving) this._themePreferenceDirty = false;
    this.cacheTheme(savedTheme);
    this.applyTheme(this.state.settings.theme, { cache: !themeChangedWhileSaving });
    this.invalidateRouteCache();
    this.render();
    actionFeedback?.success('Las preferencias se guardaron correctamente.');
  }
} catch (error) {
  if (error?.code === 'SESSION_CONTEXT_CHANGED' || (sessionScopedForm && !isCurrentSession(this.session, sessionOwner) && error?.code !== 'LOCAL_CLEANUP_INCOMPLETE')) {
    actionFeedback?.dismiss?.();
    return;
  }
  if (actionFeedback) {
    actionFeedback.error(error.message || 'No se pudo completar la acción.');
    error.actionFeedbackShown = true;
  }
  if (form.id === 'login-form') this.view.renderLogin(error.message);
  else if (form.id === 'register-form') {
    const pending = readPendingRecovery();
    if (['registration', 'registration_bundle'].includes(pending?.purpose)
      && (isUncertainRequestError(error) || error?.code === 'REGISTRATION_RETRY_CREDENTIALS_INVALID')) {
      const pendingCodes = Array.isArray(pending.recoveryCodes) ? pending.recoveryCodes : [pending.recoveryCode];
      const bundle = pending.purpose === 'registration_bundle';
      this._lastRecoveryCodes = pendingCodes;
      this._lastRecoveryCode = pendingCodes.join('\n');
      this._recoveryContinueRoute = 'home';
      const credentialsMismatch = error?.code === 'REGISTRATION_RETRY_CREDENTIALS_INVALID';
      this.view.renderRecoveryCode(bundle ? pendingCodes : pendingCodes[0], {
        bundle,
        codePending: true,
        message: credentialsMismatch
          ? 'El servidor reconoce que este intento pudo crear la cuenta, pero la contraseña introducida no coincide. No podemos confirmar desde este intento si el conjunto sigue activo o fue sustituido. Conserva esta copia, inicia sesión con la contraseña vigente y, si hace falta, genera un conjunto nuevo desde Configuración → Seguridad.'
          : `No recibimos confirmación del servidor. Por seguridad conservamos ${bundle ? 'los diez códigos' : 'el mismo código'} y la clave del intento en este navegador. El registro pudo haberse completado o quizá no llegó a ejecutarse: reintenta con la misma invitación, usuario y contraseña para que el servidor confirme o complete el alta sin consumir otra invitación.`,
        retryAvailable: true,
        retryLabel: 'Reintentar registro',
        continueLabel: bundle ? 'Ya guardé los diez códigos; ir al acceso' : 'Ya guardé el código; ir al acceso'
      });
    } else {
      // Un rechazo definitivo significa que el RPC no confirmó el alta.
      // No mostrar un código temporal como si ya estuviera activo.
      clearPendingRecovery();
      this._lastRecoveryCode = '';
      this.view.renderRegister(error.message);
    }
  }
  else if (form.id === 'recovery-form') this.view.renderRecovery(error.message);
  else if (form.id === 'recovery-code-form') {
    const pending = readPendingRecovery();
    if (['rotation', 'rotation_bundle'].includes(pending?.purpose) && isUncertainRequestError(error)) {
      const bundle = pending.purpose === 'rotation_bundle';
      const codes = bundle ? pending.recoveryCodes : [pending.recoveryCode];
      this._lastRecoveryCodes = codes;
      this._lastRecoveryCode = codes.join('\n');
      this._recoveryContinueRoute = 'settings';
      this.stopSessionRefreshPolling();
      this.stopNotificationPolling();
      this.view.renderRecoveryCode(bundle ? codes : codes[0], {
        bundle,
        codePending: true,
        message: bundle
          ? 'No recibimos confirmación de Supabase. Los diez códigos permanecen temporalmente en este navegador. Vuelve a Seguridad y repite exactamente la operación con tu contraseña actual; el servidor reconocerá la misma solicitud.'
          : 'No recibimos confirmación de Supabase. El código permanece temporalmente en este navegador. Repite exactamente la misma operación para confirmar el resultado.',
        retryAvailable: Boolean(this.session.user),
        retryLabel: 'Volver a Seguridad',
        continueLabel: bundle ? 'Ya guardé los diez códigos; continuar' : 'Ya guardé el código; continuar'
      });
    } else {
      // Un rechazo definitivo de la rotación no activa el código nuevo.
      clearPendingRecovery();
      this._lastRecoveryCode = '';
      this._lastRecoveryCodes = [];
      if (!error?.actionFeedbackShown) showToast(error.message || 'No se pudo renovar los códigos.', 'error');
      if (this.session.user) {
        await this.openRoute('settings');
        this.loadPreferencesInBackground();
        this.startNotificationPolling();
        this.startSessionRefreshPolling();
      } else {
        this.view.renderLogin('Tu sesión terminó. Inicia sesión para gestionar tu código de recuperación.');
      }
    }
  }
  else if (!error?.actionFeedbackShown) showToast(error.message || 'No se pudo completar la operación.', 'error');
} finally {
  if (button?.isConnected) { button.disabled = false; button.textContent = button.dataset.originalText || 'Continuar'; }
}
}
