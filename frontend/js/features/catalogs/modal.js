// Apertura y cierre programático de los modales de Bootstrap de catálogos (A11Y-11).
/* global bootstrap */

const opening = new WeakSet();

export function showModal(element) {
  opening.add(element);
  element.addEventListener('shown.bs.modal', () => opening.delete(element), { once: true });
  bootstrap.Modal.getOrCreateInstance(element).show();
}

/** Bootstrap ignora hide() mientras el modal termina de abrirse: en ese caso se cierra al terminar. */
export function hideModal(element) {
  const hide = () => bootstrap.Modal.getOrCreateInstance(element).hide();
  if (opening.has(element)) element.addEventListener('shown.bs.modal', hide, { once: true });
  else hide();
}
