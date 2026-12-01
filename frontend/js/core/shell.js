// Marco común de las páginas internas: menú según permisos, identidad del usuario, idioma, cierre de
// sesión, aviso de expiración y avisos de cursos enviados (RF-008, RF-037, RF-044, AUTH-08, AUTH-20).
/* global bootstrap */
import { API_ACTIVITY_EVENT, ApiError, apiGet, apiPatch, apiPost, apiUrl } from './api-client.js';
import { createIcon, setBusy } from './dom.js';
import { getLanguage, onLanguageChange, setLanguage, t } from './i18n.js';
import { queueNotice, showNotice } from './notify.js';
import {
  addNotification,
  clearNotifications,
  markAllNotificationsRead,
  readNotifications,
} from '../features/notifications/notifications.store.js';
import {
  renderBells,
  renderNotificationList,
} from '../features/notifications/notifications.view.js';

// Cada entrada se muestra si el usuario tiene el permiso; `unless` la oculta cuando aplica otra más específica.
const NAV_ITEMS = Object.freeze([
  { permission: 'users:manage', href: '/pages/users.html', icon: 'i-user', key: 'nav.users' },
  {
    permission: 'catalogs:manage',
    href: '/pages/catalogs.html',
    icon: 'i-layers',
    key: 'nav.catalogs',
  },
  {
    permission: 'catalogs:manage',
    href: '/pages/csv-import.html',
    icon: 'i-upload',
    key: 'nav.csvImport',
  },
  {
    permission: 'courses:review',
    href: '/pages/review-inbox.html',
    icon: 'i-inbox',
    key: 'nav.reviewInbox',
  },
  {
    permission: 'courses:create',
    href: '/pages/my-courses.html',
    icon: 'i-book-open',
    key: 'nav.myCourses',
  },
  {
    permission: 'courses:read',
    unless: 'courses:create',
    href: '/pages/courses.html',
    icon: 'i-book-open',
    key: 'nav.courses',
  },
  {
    permission: 'reports:production:read',
    href: '/pages/report-production.html',
    icon: 'i-chart-column',
    key: 'nav.reports',
  },
]);
/** Tablero de inicio de cada rol (P-01 a P-05). La vista inicial tras el login sigue RF-002 CA1. */
const DASHBOARD_PAGES = Object.freeze({
  admin: '/pages/home-admin.html',
  curriculum_development: '/pages/home-curriculum.html',
  school_director: '/pages/home-director.html',
  rector: '/pages/home-rector.html',
  vice_rector: '/pages/home-vice-rector.html',
});
const NOTIFICATIONS_ITEM = Object.freeze({
  href: '/pages/notifications.html',
  icon: 'i-bell',
  key: 'notifications.page.title',
});
const BOTTOM_NAV_SLOTS = 3; // la barra inferior móvil muestra 3 entradas + Avisos (MB-09)
const SESSION_IDLE_MS = 30 * 60 * 1000; // PV-03
const SESSION_WARNING_MS = 60 * 1000; // aviso 60 s antes (WCAG 2.2.1)
const LOGIN_PATH = '/';

function createNavLink(item, className) {
  const listItem = document.createElement('li');
  const link = document.createElement('a');
  link.className = className;
  link.href = item.href;
  if (window.location.pathname === item.href) link.setAttribute('aria-current', 'page');
  const label = document.createElement('span');
  label.dataset.i18n = item.key;
  label.textContent = t(item.key);
  let icon = createIcon(item.icon);
  if (className === 'app-bottomnav__link') {
    icon = document.createElement('span');
    icon.className = 'app-bottomnav__icon';
    icon.append(createIcon(item.icon));
  }
  link.append(icon, label);
  listItem.append(link);
  return listItem;
}

function renderNavigation(user) {
  const home = {
    href: DASHBOARD_PAGES[user.role] ?? user.homePath,
    icon: 'i-layout-dashboard',
    key: 'nav.home',
  };
  const items = [
    home,
    ...NAV_ITEMS.filter(
      (item) =>
        user.permissions.includes(item.permission) &&
        !(item.unless && user.permissions.includes(item.unless)),
    ),
  ];
  const lists = [
    ['.app-sidebar__list', 'app-sidebar__link', items],
    ['.app-rail__list', 'app-rail__link', items],
    [
      '.app-bottomnav__list',
      'app-bottomnav__link',
      [...items.slice(0, BOTTOM_NAV_SLOTS), NOTIFICATIONS_ITEM],
    ],
  ];
  for (const [selector, className, entries] of lists) {
    document
      .querySelector(selector)
      ?.replaceChildren(...entries.map((item) => createNavLink(item, className)));
  }
  for (const homeLink of document.querySelectorAll(
    '.app-sidebar__brand, .breadcrumb a[data-i18n="nav.home"]',
  )) {
    homeLink.href = home.href;
  }
}

function setText(selector, text) {
  for (const element of document.querySelectorAll(selector)) element.textContent = text;
}

function renderIdentity(user) {
  const fullName = `${user.firstName} ${user.lastName}`;
  const role = t(`domain.role.${user.role}`);
  setText('.user-menu__name', fullName);
  setText('.user-menu__email', user.email);
  setText('.user-menu__role', role);
  setText('.user-menu__details dd', role);
  setText('.app-sidebar__user', `${fullName} · ${role}`);
  setText('.avatar', `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase());
}

async function changeLanguage(language) {
  await setLanguage(language);
  // RF-044 CA3: la preferencia se recuerda en el perfil; si falla, el cambio visual se conserva.
  await apiPatch('/me/preferences', { preferredLanguage: language }).catch(() => {});
}

function bindLanguageControls() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="set-language"]');
    if (button && button.dataset.language !== getLanguage())
      changeLanguage(button.dataset.language);
  });
  document.addEventListener('change', (event) => {
    if (event.target.matches('input[name="userLanguage"]')) changeLanguage(event.target.value);
  });
}

/** AUTH-20: cierra la sesión en el servidor y vuelve a la pantalla de inicio de sesión. */
async function logout(button) {
  setBusy(button, true);
  try {
    await apiPost('/auth/logout');
  } catch (error) {
    // Un 401 indica que la sesión ya había terminado: se continúa igual.
    if (!(error instanceof ApiError && error.status === 401)) {
      setBusy(button, false);
      showNotice('error', t('errors.network_error'), { closeLabel: t('common.closeNotice') });
      return;
    }
  }
  clearNotifications();
  queueNotice('success', 'session.loggedOut');
  window.location.assign(LOGIN_PATH);
}

function createExpiryDialog() {
  const dialog = document.createElement('div');
  dialog.className = 'modal fade';
  dialog.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', 'session-expiry-title');
  dialog.setAttribute('aria-describedby', 'session-expiry-description');
  dialog.dataset.bsBackdrop = 'static';
  dialog.dataset.bsKeyboard = 'false';

  const translated = (tag, className, key) => {
    const element = document.createElement(tag);
    element.className = className;
    element.dataset.i18n = key;
    element.textContent = t(key);
    return element;
  };
  const title = translated('h2', 'modal-title', 'session.expiryTitle');
  title.id = 'session-expiry-title';
  const description = translated('p', 'modal-description', 'session.expiryWarning');
  description.id = 'session-expiry-description';
  const logoutButton = translated('button', 'btn btn-outline-secondary', 'session.logout');
  logoutButton.type = 'button';
  logoutButton.dataset.action = 'logout';
  const extendButton = translated('button', 'btn btn-primary', 'session.extend');
  extendButton.type = 'button';
  extendButton.dataset.action = 'extend-session';

  const header = document.createElement('div');
  header.className = 'modal-header';
  header.append(title);
  const body = document.createElement('div');
  body.className = 'modal-body';
  body.append(description);
  const footer = document.createElement('div');
  footer.className = 'modal-footer';
  footer.append(logoutButton, extendButton);
  const content = document.createElement('div');
  content.className = 'modal-content';
  content.append(header, body, footer);
  const wrapper = document.createElement('div');
  wrapper.className = 'modal-dialog modal-dialog-centered';
  wrapper.append(content);
  dialog.append(wrapper);
  document.body.append(dialog);
  return dialog;
}

/**
 * AUTH-08, A11Y-14: la inactividad la mide el servidor desde la última petición, así que el reloj se
 * reinicia con cada respuesta de la API. Un minuto antes avisa con un diálogo que permite extenderla.
 */
function watchSessionExpiry() {
  let dialog = null;
  let warningTimer;
  let expiryTimer;
  const redirectToLogin = () => {
    queueNotice('info', 'session.expired');
    const next = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`${LOGIN_PATH}?next=${encodeURIComponent(next)}`);
  };
  // Otra pestaña pudo mantener viva la sesión: se confirma con el servidor antes de salir.
  const expire = () => apiGet('/auth/me').catch(redirectToLogin);
  const showWarning = () => {
    dialog ??= createExpiryDialog();
    bootstrap.Modal.getOrCreateInstance(dialog).show();
  };
  const schedule = () => {
    if (dialog) bootstrap.Modal.getInstance(dialog)?.hide(); // hubo actividad: la sesión sigue
    clearTimeout(warningTimer);
    clearTimeout(expiryTimer);
    warningTimer = setTimeout(showWarning, SESSION_IDLE_MS - SESSION_WARNING_MS);
    expiryTimer = setTimeout(expire, SESSION_IDLE_MS);
  };
  document.addEventListener('click', (event) => {
    // Si la sesión sigue activa, la respuesta reinicia el reloj y cierra el diálogo (API_ACTIVITY_EVENT).
    if (event.target.closest('[data-action="extend-session"]')) expire();
  });
  window.addEventListener(API_ACTIVITY_EVENT, schedule);
  schedule();
}

/** Pinta las campanas y el panel lateral de avisos. */
function renderNotifications(notifications = readNotifications()) {
  renderBells(notifications);
  const panel = document.querySelector('#notifications-panel');
  if (panel) renderNotificationList(panel, notifications);
}

/** Evento en window al recibir un curso enviado: las vistas que lo listan se actualizan solas. */
export const COURSE_SUBMITTED_EVENT = 'sgc:course-submitted';

/** RF-037: Desarrollo Curricular recibe por SSE los cursos enviados y los muestra como notificación. */
function listenForSubmittedCourses() {
  const source = new EventSource(apiUrl('/notifications/stream'));
  source.addEventListener('course_submitted', (event) => {
    const { courseId, code, name } = JSON.parse(event.data);
    renderNotifications(addNotification({ type: 'course_submitted', courseId, code, name }));
    window.dispatchEvent(new Event(COURSE_SUBMITTED_EVENT));
    const body = t('notifications.courseSubmitted.body', {
      code: code ?? t('courses.codePending'),
      name,
    });
    showNotice('info', body, { closeLabel: t('common.closeNotice') });
    if (!('Notification' in window) || Notification.permission !== 'granted') return; // CA2
    const notification = new Notification(t('notifications.courseSubmitted.title'), { body });
    notification.addEventListener('click', () => {
      window.focus();
      window.location.assign(`/pages/course-review.html?id=${encodeURIComponent(courseId)}`); // CA3
    });
  });
  if ('Notification' in window && Notification.permission === 'default') {
    document.addEventListener('click', () => Notification.requestPermission(), { once: true });
  }
}

/** Al cerrar el panel o abrir uno de sus avisos, los mostrados quedan como leídos. */
function bindNotificationsPanel() {
  const panel = document.querySelector('#notifications-panel');
  panel?.addEventListener('hidden.bs.offcanvas', () =>
    renderNotifications(markAllNotificationsRead()),
  );
  panel?.addEventListener('click', (event) => {
    if (event.target.closest('[data-notification-list] a')) markAllNotificationsRead();
  });
}

/**
 * Prepara el marco de la página para el usuario autenticado. Lo llama requireSession.
 * @param {{ firstName: string, lastName: string, email: string, role: string, permissions: string[], homePath: string }} user
 */
export function initShell(user) {
  renderNavigation(user);
  renderIdentity(user);
  renderNotifications();
  onLanguageChange(() => {
    renderIdentity(user);
    renderNotifications();
  });
  bindLanguageControls();
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="logout"]');
    if (button) logout(button);
    if (event.target.closest('[data-action="mark-all-notifications-read"]')) {
      renderNotifications(markAllNotificationsRead());
    }
  });
  bindNotificationsPanel();
  watchSessionExpiry();
  if (user.permissions.includes('courses:review')) listenForSubmittedCourses();
}
