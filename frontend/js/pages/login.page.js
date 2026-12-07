// A-01 a A-05 · Inicio de sesión local (RF-002) y con Google (RF-001).
import { ApiError, apiGet } from '../core/api-client.js';
import { clearFieldErrors, setBusy, showFieldErrors } from '../core/dom.js';
import { getLanguage, initI18n, onLanguageChange, setLanguage, t } from '../core/i18n.js';
import { login } from '../features/auth/auth.api.js';
import { mountGoogleSignIn } from '../features/auth/google-sign-in.js';
import { showNotice, takeQueuedNotice } from '../core/notify.js';
import { validateLoginInput } from '/shared/validation/user-rules.js';

const form = document.querySelector('[data-form="login"]');
const submitButton = form.querySelector('[type="submit"]');
const alertBox = document.querySelector('[data-login-alert]');
const googleContainer = document.querySelector('[data-google-signin]');
const googleUnavailable = document.querySelector('[data-google-unavailable]');

// Estado de la vista: se guarda como códigos para volver a traducirlo al cambiar de idioma (I18N-05).
let fieldErrors = [];
let alertCode = null;

/** Solo se aceptan rutas internas: evita redirecciones abiertas hacia otros sitios. */
function resolveNextPath(homePath) {
  const next = new URLSearchParams(window.location.search).get('next');
  const isInternal = next?.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\');
  return isInternal ? next : homePath;
}

function goToApp(homePath) {
  window.location.assign(resolveNextPath(homePath));
}

function renderAlert() {
  alertBox.hidden = alertCode === null;
  if (alertCode === null) return;
  alertBox.querySelector('[data-field="title"]').textContent = t(`auth.alerts.${alertCode}.title`);
  alertBox.querySelector('[data-field="description"]').textContent = t(
    `auth.alerts.${alertCode}.description`,
  );
}

function showAlert(code) {
  alertCode = code;
  renderAlert();
}

/** Traduce el error de la API a uno de los estados de la pantalla (A-03, A-04, A-05). */
function alertCodeFor(error) {
  const known = [
    'invalid_credentials',
    'account_not_authorized',
    'invalid_google_token',
    'too_many_requests',
  ];
  if (error instanceof ApiError && known.includes(error.code)) return error.code;
  return 'unavailable';
}

async function handleSubmit(event) {
  event.preventDefault();
  const credentials = {
    email: form.elements.email.value.trim(),
    password: form.elements.password.value,
  };
  showAlert(null);
  fieldErrors = validateLoginInput(credentials); // RF-002 CA3: no se intenta autenticar
  showFieldErrors(form, fieldErrors);
  if (fieldErrors.length > 0) return;

  setBusy(submitButton, true);
  try {
    const { data } = await login(credentials);
    goToApp(data.homePath);
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      fieldErrors = error.errors;
      showFieldErrors(form, fieldErrors);
    } else {
      showAlert(alertCodeFor(error)); // el correo digitado se conserva (RNF-023)
    }
    setBusy(submitButton, false);
  }
}

function handleTogglePassword(event) {
  const button = event.target.closest('[data-action="toggle-password"]');
  if (!button) return;
  const input = form.elements.password;
  const isVisible = input.type === 'text';
  input.type = isVisible ? 'password' : 'text';
  button.setAttribute('aria-pressed', String(!isVisible));
  button.setAttribute(
    'aria-label',
    t(isVisible ? 'auth.login.showPassword' : 'auth.login.hidePassword'),
  );
}

function handleLanguageClick(event) {
  const button = event.target.closest('[data-action="set-language"]');
  if (button && button.dataset.language !== getLanguage()) setLanguage(button.dataset.language);
}

async function setUpGoogle() {
  try {
    await mountGoogleSignIn(googleContainer, {
      onSuccess: goToApp,
      onError: (error) => showAlert(alertCodeFor(error)),
    });
  } catch {
    // Sin configuración (503) o sin respuesta de Google: el inicio local sigue disponible (RF-001 CA4).
    googleUnavailable.dataset.i18n = 'auth.login.googleUnavailable';
    googleUnavailable.textContent = t('auth.login.googleUnavailable');
    googleUnavailable.hidden = false;
  }
}

/** Si ya hay sesión, la pantalla de inicio de sesión lleva directo a la aplicación. */
async function redirectIfSignedIn() {
  try {
    const { data } = await apiGet('/auth/me');
    goToApp(data.homePath);
    return true;
  } catch {
    return false; // sin sesión: se muestra el formulario
  }
}

await initI18n();
if (!(await redirectIfSignedIn())) {
  // Aviso de la página anterior: sesión cerrada o vencida por inactividad.
  const notice = takeQueuedNotice();
  if (notice)
    showNotice(notice.type, t(notice.messageKey), { closeLabel: t('common.closeNotice') });
  form.addEventListener('submit', handleSubmit);
  form.addEventListener('click', handleTogglePassword);
  form.addEventListener('input', () => clearFieldErrors(form));
  document.addEventListener('click', handleLanguageClick);
  onLanguageChange(() => {
    showFieldErrors(form, fieldErrors);
    renderAlert();
  });
  await setUpGoogle();
}
