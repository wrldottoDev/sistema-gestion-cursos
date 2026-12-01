// Lista de avisos (panel lateral y página de avisos) y contador de las campanas.
import { createIcon } from '../../core/dom.js';
import { formatDateTime, t, tPlural } from '../../core/i18n.js';

function createItem(notification) {
  const item = document.createElement('li');
  item.className = 'notification-item';
  item.classList.toggle('notification-item--unread', !notification.read);

  const iconCircle = document.createElement('span');
  iconCircle.className = 'icon-circle icon-circle--success';
  iconCircle.append(createIcon('i-inbox'));

  const content = document.createElement('div');
  content.className = 'min-w-0';
  const title = document.createElement('p');
  title.className = 'notification-item__title';
  const link = document.createElement('a');
  link.className = 'stretched-link text-reset text-decoration-none';
  link.href = `/pages/course-review.html?id=${encodeURIComponent(notification.courseId)}`;
  if (!notification.read) {
    const unread = document.createElement('span');
    unread.className = 'visually-hidden';
    unread.textContent = t('notifications.panel.unread');
    link.append(unread);
  }
  link.append(t('notifications.courseSubmitted.title'));
  title.append(link);

  const meta = document.createElement('p');
  meta.className = 'notification-item__meta';
  meta.textContent = `${notification.code ?? t('courses.codePending')} · ${notification.name}`;
  const time = document.createElement('p');
  time.className = 'notification-item__time';
  time.textContent = formatDateTime(notification.receivedAt);

  content.append(title, meta, time);
  item.append(iconCircle, content);
  return item;
}

/** Pinta la lista o el estado vacío dentro de `root` (marcas data-notification-list / data-notifications-empty). */
export function renderNotificationList(root, notifications) {
  const list = root.querySelector('[data-notification-list]');
  const empty = root.querySelector('[data-notifications-empty]');
  if (!list) return;
  list.replaceChildren(...notifications.map(createItem));
  list.hidden = notifications.length === 0;
  if (empty) empty.hidden = notifications.length > 0;
}

/** Actualiza la etiqueta accesible y el contador de cada campana. */
export function renderBells(notifications) {
  const unread = notifications.filter((item) => !item.read).length;
  for (const bell of document.querySelectorAll('[data-notifications-toggle]')) {
    bell.setAttribute(
      'aria-label',
      unread === 0
        ? t('notifications.panel.bellNone')
        : tPlural('notifications.panel.bell', unread),
    );
    let badge = bell.querySelector('.icon-button__badge');
    if (unread === 0) {
      badge?.remove();
      continue;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'icon-button__badge';
      badge.setAttribute('aria-hidden', 'true');
      bell.append(badge);
    }
    badge.textContent = unread > 9 ? '9+' : String(unread);
  }
}
