// U-01, U-06, U-07 · Listado de usuarios y modales de eliminación (RF-005, RF-006, RF-007): solo DOM.
/* global bootstrap */
import { cloneTemplate, setFieldText } from '../../core/dom.js';
import { applyTranslations, t, tPlural, translateError } from '../../core/i18n.js';

const card = document.querySelector('[data-users-card]');
const rowsBody = card.querySelector('[data-user-rows]');
const liveStatus = document.querySelector('[data-list-status]');
const deleteModal = document.querySelector('[data-modal="delete-user"]');
const blockedModal = document.querySelector('[data-modal="delete-user-blocked"]');

// Variante visual de la etiqueta por rol, tal como la define el maquetado U-01.
const ROLE_TAG_MODIFIER = Object.freeze({
  admin: 'tag--info',
  curriculum_development: 'tag--info',
  rector: 'tag--outline',
  vice_rector: 'tag--outline',
});

let isDeleteModalOpen = false;

const fullNameOf = (user) => `${user.firstName} ${user.lastName}`;
const roleLabelOf = (user) => t(`domain.role.${user.role}`);
const countLabel = (total) => tPlural('users.list.count', total);

function createRow(user, schoolNames) {
  const row = cloneTemplate('user-row');
  const fullName = fullNameOf(user);
  const schoolName = schoolNames.get(user.schoolId);

  setFieldText(
    row,
    'initials',
    `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase(),
  );
  setFieldText(row, 'fullName', fullName);
  setFieldText(row, 'emailSecondary', user.email);
  setFieldText(row, 'nationalId', user.nationalId);
  setFieldText(row, 'email', user.email);
  setFieldText(row, 'age', String(user.age));
  setFieldText(row, 'school', schoolName);
  row.querySelector('[data-field="school"]').hidden = !schoolName;
  row.querySelector('[data-no-school]').hidden = Boolean(schoolName);

  const roleTag = row.querySelector('[data-field="role"]');
  roleTag.textContent = roleLabelOf(user);
  if (ROLE_TAG_MODIFIER[user.role]) roleTag.classList.add(ROLE_TAG_MODIFIER[user.role]);

  const editLink = row.querySelector('[data-action="edit"]');
  editLink.href = `/pages/user-edit.html?id=${encodeURIComponent(user.id)}`;
  editLink.setAttribute('aria-label', t('users.list.editUser', { name: fullName }));
  const deleteButton = row.querySelector('[data-delete-user-id]');
  deleteButton.dataset.deleteUserId = user.id;
  deleteButton.setAttribute('aria-label', t('users.list.deleteUser', { name: fullName }));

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
 * Dibuja las filas, el resumen y la paginación del servidor (RF-005 CA1).
 * @param {{ users: object[], meta: { page: number, pageSize: number, total: number, totalPages: number }, schoolNames: Map<string, string> }} list
 */
export function renderUsers({ users, meta, schoolNames }) {
  rowsBody.replaceChildren(...users.map((user) => createRow(user, schoolNames)));
  const from = (meta.page - 1) * meta.pageSize + 1;
  setFieldText(
    card,
    'summary',
    t('users.list.summary', {
      from,
      to: from + users.length - 1,
      total: countLabel(meta.total),
    }),
  );
  renderPagination(meta);
  renderTotal(meta.total);
  liveStatus.textContent = countLabel(meta.total); // A11Y-26
}

/**
 * Muestra uno de los cuatro estados de la vista (JS-14, A11Y-13).
 * @param {'loading' | 'empty' | 'error' | 'ready'} state
 */
export function showListState(state) {
  card.setAttribute('aria-busy', String(state === 'loading'));
  // Al buscar se conservan las filas visibles; el panel de carga solo aparece si no hay filas.
  const hasRows = !card.querySelector('[data-state-panel="ready"]').hidden;
  const visible = state === 'loading' && hasRows ? 'ready' : state;
  for (const panel of card.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== visible;
  }
  if (state === 'empty' || state === 'error') liveStatus.textContent = ''; // el panel se anuncia solo
}

/** Marca el filtro de rol cuando está aplicado (maquetado U-02). */
export function renderRoleFilterState(filtersForm) {
  filtersForm
    .querySelector('[data-role-filter]')
    .classList.toggle('filter-select--active', filtersForm.elements.role.value !== '');
}

/** Paginación, reintentar y limpiar búsqueda: delegación en la tarjeta (JS-11). */
export function onListAction(handler) {
  card.addEventListener('click', (event) => {
    const control = event.target.closest('button[data-action]');
    if (control) handler(control.dataset.action);
  });
}

function renderUserSummary(modal, user) {
  setFieldText(modal, 'summary', `${fullNameOf(user)} · ${roleLabelOf(user)}`);
  setFieldText(modal, 'email', user.email);
}

export function renderDeleteModal(user) {
  setFieldText(deleteModal, 'title', t('users.delete.title', { name: fullNameOf(user) }));
  renderUserSummary(deleteModal, user);
}

/** @param {object} user @param {{ code: string, params?: object }} reason Error 409 de la API. */
export function renderBlockedModal(user, reason) {
  setFieldText(blockedModal, 'title', t('users.delete.blockedTitle', { name: fullNameOf(user) }));
  setFieldText(blockedModal, 'description', translateError(reason));
  renderUserSummary(blockedModal, user);
}

/** Avisa qué usuario se quiere eliminar cuando el botón de la fila abre el modal de confirmación. */
export function onDeleteRequested(handler) {
  deleteModal.addEventListener('show.bs.modal', (event) => {
    isDeleteModalOpen = true;
    handler(event.relatedTarget.dataset.deleteUserId);
  });
  deleteModal.addEventListener('shown.bs.modal', () => {
    deleteModal.querySelector('[data-initial-focus]').focus(); // A11Y-11: foco inicial en Cancelar
  });
  deleteModal.addEventListener('hidden.bs.modal', () => {
    isDeleteModalOpen = false;
  });
}

export function onDeleteConfirmed(handler) {
  const button = deleteModal.querySelector('[data-action="delete-user"]');
  button.addEventListener('click', () => handler(button));
}

export function closeDeleteModal() {
  bootstrap.Modal.getOrCreateInstance(deleteModal).hide();
}

/** Sustituye la confirmación por el modal de bloqueo; al cerrarlo el foco vuelve a la fila (A11Y-11). */
export function showBlockedModal(userId) {
  const show = () => bootstrap.Modal.getOrCreateInstance(blockedModal).show();
  blockedModal.addEventListener(
    'hidden.bs.modal',
    () => rowsBody.querySelector(`[data-delete-user-id="${userId}"]`)?.focus(),
    { once: true },
  );
  if (!isDeleteModalOpen) {
    show();
    return;
  }
  // Bootstrap no admite dos modales a la vez: se espera a que termine de cerrarse el primero.
  deleteModal.addEventListener('hidden.bs.modal', show, { once: true });
  closeDeleteModal();
}
