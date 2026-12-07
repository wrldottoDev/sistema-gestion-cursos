// K-05 · Modal para registrar y editar un elemento de catálogo (RF-010 a RF-013, RF-016 CA2): solo DOM.
import { clearFieldErrors, fillSelect, setFieldText, showFieldErrors } from '../../core/dom.js';
import { t } from '../../core/i18n.js';
import { hideModal, showModal } from './modal.js';

const modal = document.querySelector('[data-modal="catalog-item"]');
/** Formulario del modal; se pasa a handleApiError para mostrar los errores del servidor junto al campo. */
export const itemForm = modal.querySelector('[data-form="catalog-item"]');
const createButton = document.querySelector('[data-action="create-item"]');
const searchForm = document.querySelector('[data-form="catalog-search"]');

/**
 * Textos que dependen del modo y del idioma: título y código autonumérico (RF-012 CA1).
 * @param {{ labels: string, autoCode: boolean }} config
 * @param {object | null} item Elemento en edición, o null al registrar.
 */
export function renderItemFormTexts({ labels, autoCode }, item) {
  setFieldText(modal, 'title', t(`${labels}.${item ? 'edit' : 'register'}`));
  if (autoCode) setFieldText(modal, 'autoCode', item ? item.code : t('catalogs.form.autoCode'));
}

/** Abre el modal vacío (alta) o con los datos del elemento (edición), sin errores previos. */
export function openItemForm(config, item) {
  itemForm.reset();
  clearFieldErrors(itemForm);
  for (const field of config.fields) itemForm.elements[field].value = item?.[field] ?? '';
  renderItemFormTexts(config, item);
  showModal(modal);
}

export function closeItemForm() {
  hideModal(modal);
}

/**
 * Valores digitados de los campos editables del catálogo.
 * @param {string[]} fields
 * @returns {Record<string, string>}
 */
export function readItemForm(fields) {
  return Object.fromEntries(fields.map((field) => [field, itemForm.elements[field].value]));
}

/** Errores junto a cada campo; se puede volver a llamar con la misma lista al cambiar de idioma. */
export function renderItemFormErrors(errors) {
  showFieldErrors(itemForm, errors);
}

/**
 * Eventos del modal: `onSubmit(button)` al guardar y `onClosed()` al cerrarse por cualquier vía.
 * El foco inicial queda en el primer campo editable (A11Y-11).
 */
export function onItemForm({ onSubmit, onClosed }) {
  const submitButton = itemForm.querySelector('button[type="submit"]');
  itemForm.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit(submitButton);
  });
  modal.addEventListener('shown.bs.modal', () => {
    itemForm.querySelector('[data-initial-focus]').focus();
  });
  modal.addEventListener('hidden.bs.modal', onClosed);
}

export function onCreateRequested(handler) {
  createButton.addEventListener('click', handler);
}

/**
 * Llena el selector de escuela del formulario y el filtro del listado (RF-011 CA3, RF-016 CA2).
 * @param {{ id: string, name: string }[]} schools
 */
export function fillSchoolSelects(schools) {
  const options = schools.map((school) => ({ value: school.id, label: school.name }));
  fillSelect(itemForm.elements.schoolId, options);
  fillSelect(searchForm.elements.schoolId, options);
}

/** Marca el filtro de escuela cuando está aplicado, como en el maquetado K-03. */
export function renderSchoolFilterState() {
  searchForm
    .querySelector('[data-school-filter]')
    ?.classList.toggle('filter-select--active', searchForm.elements.schoolId.value !== '');
}
