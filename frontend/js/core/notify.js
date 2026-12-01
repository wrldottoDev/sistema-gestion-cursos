// Avisos breves (toast de Bootstrap) anunciados a lectores de pantalla (RNF-030).
/* global bootstrap */

const ICONS = Object.freeze({
  success: { id: 'i-circle-check', tone: 'text-success' },
  error: { id: 'i-circle-alert', tone: 'text-danger' },
  info: { id: 'i-info', tone: 'text-primary' },
});
const SVG_NS = 'http://www.w3.org/2000/svg';

function getContainer() {
  let container = document.querySelector('[data-notices]');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container position-fixed top-0 end-0 p-3';
    container.dataset.notices = '';
    document.body.append(container);
  }
  return container;
}

function createIcon({ id, tone }) {
  const wrapper = document.createElement('span');
  wrapper.className = tone;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `/img/icons.svg#${id}`);
  svg.append(use);
  wrapper.append(svg);
  return wrapper;
}

/**
 * Muestra un aviso temporal. El texto ya debe venir traducido con t().
 * @param {'success' | 'error' | 'info'} type
 * @param {string} message
 * @param {{ closeLabel?: string }} [options]
 */
export function showNotice(type, message, { closeLabel = '' } = {}) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  toast.setAttribute('aria-atomic', 'true');

  const body = document.createElement('div');
  body.className = 'toast-body';
  const text = document.createElement('p');
  text.className = 'mb-0 flex-grow-1';
  text.textContent = message;
  const close = document.createElement('button');
  close.className = 'btn-close';
  close.type = 'button';
  close.dataset.bsDismiss = 'toast';
  close.setAttribute('aria-label', closeLabel);
  body.append(createIcon(ICONS[type] ?? ICONS.info), text, close);
  toast.append(body);

  getContainer().append(toast);
  toast.addEventListener('hidden.bs.toast', () => toast.remove());
  bootstrap.Toast.getOrCreateInstance(toast, { delay: type === 'error' ? 8000 : 5000 }).show();
}

const PENDING_KEY = 'sgc.pendingNotice';

/** Guarda un aviso para mostrarlo en la siguiente página (por ejemplo, tras guardar y redirigir). */
export function queueNotice(type, messageKey) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ type, messageKey }));
  } catch {
    // Sin almacenamiento de sesión el aviso se pierde; la operación ya fue confirmada por el servidor.
  }
}

/** Devuelve y borra el aviso pendiente: { type, messageKey } o null. */
export function takeQueuedNotice() {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
