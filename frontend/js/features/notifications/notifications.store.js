// Avisos recibidos dentro de la aplicación durante la sesión del navegador (RF-037).
// ponytail: se guardan en sessionStorage de la pestaña; un historial en el servidor necesita un
// endpoint que la ERS no define (pendiente de validación).
const STORAGE_KEY = 'sgc.notifications';
const MAX_ITEMS = 20;

/** @returns {{ type: string, courseId: string, code: string | null, name: string, read: boolean, receivedAt: string }[]} */
export function readNotifications() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) ?? [];
  } catch {
    return [];
  }
}

function save(items) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Sin almacenamiento el aviso solo se ve como toast y notificación de escritorio.
  }
  return items;
}

export function addNotification(notification) {
  const item = { ...notification, read: false, receivedAt: new Date().toISOString() };
  return save([item, ...readNotifications()].slice(0, MAX_ITEMS));
}

export function markAllNotificationsRead() {
  return save(readNotifications().map((item) => ({ ...item, read: true })));
}

export function clearNotifications() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nada que limpiar.
  }
}
