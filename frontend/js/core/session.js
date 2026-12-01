// Sesión del usuario en el navegador: consulta /auth/me al cargar cada página y decide redirecciones.
// Ocultar acciones por permiso es solo experiencia de usuario; el servidor decide siempre (AUTH-18).
import { ApiError, apiGet, NetworkError } from './api-client.js';
import { showFieldErrors } from './dom.js';
import { hasTranslation, initI18n, t, translateError } from './i18n.js';
import { showNotice, takeQueuedNotice } from './notify.js';
import { initShell } from './shell.js';

const LOGIN_PATH = '/';
const ACCESS_DENIED_PATH = '/pages/access-denied.html';

let currentUser = null;

/** Usuario cargado por requireSession: { id, firstName, lastName, email, role, schoolId, permissions, homePath }. */
export function getUser() {
  return currentUser;
}

/** Indica si el usuario actual tiene el permiso (matriz de /auth/me, AUTH-11). */
export function can(permission) {
  return currentUser?.permissions.includes(permission) ?? false;
}

function redirectToLogin() {
  const next = `${window.location.pathname}${window.location.search}`;
  window.location.assign(`${LOGIN_PATH}?next=${encodeURIComponent(next)}`);
}

/** Oculta lo marcado con data-requires-permission="permiso" si el usuario no lo tiene (RF-008 CA3). */
export function applyPermissions(root = document) {
  for (const element of root.querySelectorAll('[data-requires-permission]')) {
    element.hidden = !can(element.dataset.requiresPermission);
  }
}

/**
 * Exige una sesión activa antes de mostrar la página. Sin sesión redirige al inicio de sesión
 * conservando la ruta; sin el permiso indicado redirige a acceso denegado (RF-008 CA4).
 * También aplica el idioma preferido, arma el menú por rol y muestra el aviso pendiente.
 * @param {{ permission?: string }} [options]
 * @returns {Promise<object>} Usuario autenticado. No resuelve si hubo redirección.
 */
export async function requireSession({ permission } = {}) {
  try {
    const { data } = await apiGet('/auth/me');
    currentUser = data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin();
      return new Promise(() => {}); // la página se abandona: no continúa la carga
    }
    throw error;
  }
  if (permission && !can(permission)) {
    window.location.replace(ACCESS_DENIED_PATH);
    return new Promise(() => {});
  }
  await initI18n(currentUser.preferredLanguage);
  initShell(currentUser);
  applyPermissions();
  const notice = takeQueuedNotice();
  if (notice)
    showNotice(notice.type, t(notice.messageKey), { closeLabel: t('common.closeNotice') });
  return currentUser;
}

/**
 * Manejo común de errores de la API (I18N-08): 401 redirige al inicio de sesión, los errores de campo
 * se muestran junto a cada control y el resto como aviso traducido por su código. Nunca borra lo digitado.
 * @param {unknown} error
 * @param {{ form?: HTMLFormElement }} [options]
 */
export function handleApiError(error, { form } = {}) {
  if (error?.name === 'AbortError') return; // la reemplazó una petición más reciente
  const closeLabel = t('common.closeNotice');
  if (error instanceof NetworkError || error?.name === 'TimeoutError') {
    showNotice('error', t('errors.network_error'), { closeLabel });
    return;
  }
  if (!(error instanceof ApiError)) throw error;
  if (error.status === 401 && error.code === 'unauthenticated') {
    redirectToLogin();
    return;
  }
  const unmatched = form ? showFieldErrors(form, error.errors) : error.errors;
  const hasFieldMessages = form && unmatched.length < error.errors.length;
  if (hasFieldMessages && error.code === 'validation_failed') {
    showNotice('error', t('errors.validation_failed'), { closeLabel });
    return;
  }
  const detail =
    unmatched[0] && hasTranslation(`errors.${unmatched[0].code}`) ? unmatched[0] : error;
  showNotice('error', translateError(detail), { closeLabel });
}
