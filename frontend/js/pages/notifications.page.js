// Avisos (N-01, MB-08): lista de los avisos recibidos en esta sesión del navegador (RF-037).
import { onLanguageChange, t } from '../core/i18n.js';
import { requireSession } from '../core/session.js';
import { readNotifications } from '../features/notifications/notifications.store.js';
import { renderNotificationList } from '../features/notifications/notifications.view.js';

const main = document.querySelector('#main');

function render(notifications = readNotifications()) {
  document.title = t('notifications.page.documentTitle');
  renderNotificationList(main, notifications);
}

await requireSession();
render();
onLanguageChange(() => render());
// El marco marca los avisos como leídos; aquí solo se vuelve a pintar la lista principal.
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-action="mark-all-notifications-read"]')) render();
});
