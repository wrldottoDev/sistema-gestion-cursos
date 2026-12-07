// K-02 a K-08 · Listado de un catálogo y modales de eliminación (RF-010, RF-014, RF-015, RF-016): solo DOM.
import { cloneTemplate, setFieldText } from '../../core/dom.js';
import { applyTranslations, t, tPlural } from '../../core/i18n.js';
import { hideModal, showModal } from './modal.js';

const card = document.querySelector('[data-catalog-card]');
const rowsBody = card.querySelector('[data-catalog-rows]');
const liveStatus = document.querySelector('[data-list-status]');
const deleteModal = document.querySelector('[data-modal="delete-item"]');
const blockedModal = document.querySelector('[data-modal="item-in-use"]');

const ROW_ACTION_LABELS = Object.freeze({
  'edit-item': 'catalogs.list.editItem',
  'delete-item': 'catalogs.list.deleteItem',
});

let isDeleteModalOpen = false;

const countLabel = (total) => tPlural('catalogs.count', total);

/** Nombre visible: el elemento de sistema "No tiene" se traduce; el resto son datos del usuario (I18N-07). */
export function displayNameOf(item) {
  return item.systemKey ? t(`domain.certification.${item.systemKey}`) : item.name;
}

function cellText(column, item, schoolNames) {
  if (column === 'name') return displayNameOf(item);
  if (column === 'school') return schoolNames.get(item.schoolId);
  return item[column];
}

function createRow(item, { columns, schoolNames }) {
  // RF-013 CA3: el elemento de sistema usa una fila sin acciones (el servidor responde 405).
  const row = cloneTemplate(item.systemKey ? 'catalog-system-row' : 'catalog-row');
  for (const column of columns) setFieldText(row, column, cellText(column, item, schoolNames));
  const noDescription = row.querySelector('[data-no-description]');
  if (noDescription) noDescription.hidden = Boolean(item.description);

  const name = displayNameOf(item);
  for (const button of row.querySelectorAll('button[data-action]')) {
    button.dataset.itemId = item.id;
    button.setAttribute('aria-label', t(ROW_ACTION_LABELS[button.dataset.action], { name }));
  }
  applyTranslations(row); // textos fijos de la plantilla (el <template> no se traduce solo)
  return row;
}

function renderPagination({ page, totalPages }) {
  setFieldText(card, 'page', t('common.pagination', { page, totalPages }));
  const limits = { 'previous-page': page <= 1, 'next-page': page >= totalPages };
  for (const [action, isDisabled] of Object.entries(limits)) {
    const button = card.querySelector(`[data-action="${action}"]`);
    button.disabled = isDisabled;
    button.parentElement.classList.toggle('disabled', isDisabled);
  }
}

/** El total acompaña al subtítulo; un total nulo (aún sin datos) lo deja vacío. */
export function renderTotal(total) {
  setFieldText(document, 'total', total === null ? '' : ` · ${countLabel(total)}`);
}

/**
 * Dibuja las filas, el resumen y la paginación del servidor (RF-010 CA1).
 * @param {{ items: object[], meta: { page: number, pageSize: number, total: number, totalPages: number } }} list
 * @param {{ columns: string[], schoolNames: Map<string, string> }} options
 */
export function renderItems({ items, meta }, options) {
  rowsBody.replaceChildren(...items.map((item) => createRow(item, options)));
  const from = (meta.page - 1) * meta.pageSize + 1;
  setFieldText(
    card,
    'summary',
    t('catalogs.list.summary', {
      from,
      to: from + items.length - 1,
      total: countLabel(meta.total),
    }),
  );
  renderPagination(meta);
  renderTotal(meta.total);
  liveStatus.textContent = countLabel(meta.total); // A11Y-26
}

/**
 * Catálogo fijo: cada valor se muestra con su etiqueta traducida y sin acciones (RF-014, RF-015 CA4).
 * @param {{ id: string, value: string }[]} values
 * @param {string} domainPrefix Por ejemplo 'domain.courseStatus'.
 */
export function renderFixedValues(values, domainPrefix) {
  const rows = values.map(({ value }) => {
    const row = cloneTemplate('fixed-row');
    setFieldText(row, 'name', t(`${domainPrefix}.${value}`));
    applyTranslations(row);
    return row;
  });
  rowsBody.replaceChildren(...rows);
  renderTotal(values.length);
}

/**
 * Muestra uno de los estados de la vista (JS-14, A11Y-13). `empty` es un catálogo sin elementos y
 * `no-results` una búsqueda sin coincidencias (RF-016 CA3).
 * @param {'loading' | 'empty' | 'no-results' | 'error' | 'ready'} state
 */
export function showListState(state) {
  card.setAttribute('aria-busy', String(state === 'loading'));
  // Al buscar se conservan las filas visibles; el panel de carga solo aparece si no hay filas.
  const hasRows = !card.querySelector('[data-state-panel="ready"]').hidden;
  const visible = state === 'loading' && hasRows ? 'ready' : state;
  for (const panel of card.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== visible;
  }
  if (state !== 'ready' && state !== 'loading') liveStatus.textContent = ''; // el panel se anuncia solo
}

/** Paginación, reintentar, limpiar búsqueda y acciones por fila: delegación en la tarjeta (JS-11). */
export function onListAction(handler) {
  card.addEventListener('click', (event) => {
    const control = event.target.closest('button[data-action]');
    if (control) handler(control.dataset.action, control.dataset.itemId);
  });
}

/** Devuelve el foco al botón de la fila que abrió un modal o, si ya no existe, a Registrar (A11Y-11). */
export function focusRowAction(action, itemId) {
  const target =
    rowsBody.querySelector(`[data-action="${action}"][data-item-id="${itemId}"]`) ??
    document.querySelector('[data-action="create-item"]');
  target?.focus();
}

function renderItemSummary(modal, item) {
  setFieldText(modal, 'name', displayNameOf(item));
  const codeLine = modal.querySelector('[data-field="code"]');
  codeLine.textContent = item.code ? t('catalogs.delete.codeLine', { code: item.code }) : '';
  codeLine.hidden = !item.code;
}

export function renderDeleteModal(item) {
  setFieldText(deleteModal, 'title', t('catalogs.delete.title', { name: displayNameOf(item) }));
  renderItemSummary(deleteModal, item);
}

/** RF-015 CA2: indica cuántos registros usan el elemento. @param {number} count `params.count` del 409. */
export function renderBlockedModal(item, count) {
  setFieldText(
    blockedModal,
    'title',
    t('catalogs.delete.blockedTitle', { name: displayNameOf(item) }),
  );
  renderItemSummary(blockedModal, item);
  setFieldText(blockedModal, 'usage', tPlural('catalogs.delete.inUse', count));
}

export function showDeleteModal(item) {
  renderDeleteModal(item);
  showModal(deleteModal);
}

export function closeDeleteModal() {
  hideModal(deleteModal);
}

/**
 * Eventos del modal de confirmación: `onConfirm(button)` al pulsar Eliminar y `onClosed()` al cerrarse
 * por cualquier vía (RF-015 CA3: cancelar no elimina nada).
 */
export function onDeleteModal({ onConfirm, onClosed }) {
  const button = deleteModal.querySelector('[data-action="confirm-delete"]');
  button.addEventListener('click', () => onConfirm(button));
  deleteModal.addEventListener('show.bs.modal', () => {
    isDeleteModalOpen = true;
  });
  deleteModal.addEventListener('shown.bs.modal', () => {
    deleteModal.querySelector('[data-initial-focus]').focus(); // A11Y-11: foco inicial en Cancelar
  });
  deleteModal.addEventListener('hidden.bs.modal', () => {
    isDeleteModalOpen = false;
    onClosed();
  });
}

/** Sustituye la confirmación por el modal de bloqueo; `onClosed()` se llama al cerrarlo. */
export function showBlockedModal(onClosed) {
  const show = () => showModal(blockedModal);
  blockedModal.addEventListener('hidden.bs.modal', onClosed, { once: true });
  if (!isDeleteModalOpen) {
    show();
    return;
  }
  // Bootstrap no admite dos modales a la vez: se espera a que termine de cerrarse el primero.
  deleteModal.addEventListener('hidden.bs.modal', show, { once: true });
  closeDeleteModal();
}
