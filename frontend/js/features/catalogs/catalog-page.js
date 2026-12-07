// K-02 a K-08 · Orquestación compartida por las páginas de catálogo administrable: listado, búsqueda,
// alta, edición y eliminación (RF-010 a RF-013, RF-015, RF-016). Cada página la llama con su clave.
import { ApiError } from '../../core/api-client.js';
import { debounce, setBusy } from '../../core/dom.js';
import { onLanguageChange, t } from '../../core/i18n.js';
import { showNotice } from '../../core/notify.js';
import { handleApiError, requireSession } from '../../core/session.js';
import { normalizeCatalogItem, validateCatalogItem } from '/shared/validation/catalog-rules.js';
import { CATALOGS } from './catalog-config.js';
import { initCatalogCounts, refreshCatalogCounts } from './catalog-counts.js';
import {
  closeItemForm,
  fillSchoolSelects,
  itemForm,
  onCreateRequested,
  onItemForm,
  openItemForm,
  readItemForm,
  renderItemFormErrors,
  renderItemFormTexts,
  renderSchoolFilterState,
} from './catalog-form.view.js';
import {
  createCatalogItem,
  deleteCatalogItem,
  listCatalogItems,
  listSchoolOptions,
  updateCatalogItem,
} from './catalogs.api.js';
import {
  closeDeleteModal,
  focusRowAction,
  onDeleteModal,
  onListAction,
  renderBlockedModal,
  renderDeleteModal,
  renderItems,
  renderTotal,
  showBlockedModal,
  showDeleteModal,
  showListState,
} from './catalogs.view.js';

const SEARCH_DEBOUNCE_MS = 300; // JS-16
const PAGE_SIZE = 10;
const searchForm = document.querySelector('[data-form="catalog-search"]');

let config;
// Estado de la vista: datos y códigos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let state = {
  page: 1,
  items: [],
  meta: null,
  schools: null,
  hasFilters: false,
  hasLoadError: false,
  form: null, // { item, errors } mientras el modal de alta o edición está abierto
  pendingDelete: null,
  blocked: null, // { item, count } tras un 409 catalog_item_in_use
};
let currentRequest;

const closeLabel = () => t('common.closeNotice');
const findItem = (itemId) => state.items.find((item) => item.id === itemId);

function renderList() {
  if (state.items.length === 0) {
    renderTotal(state.meta.total);
    showListState(state.hasFilters ? 'no-results' : 'empty'); // RF-016 CA3
    return;
  }
  const schoolNames = new Map((state.schools ?? []).map((school) => [school.id, school.name]));
  renderItems(state, { columns: config.columns, schoolNames });
  showListState('ready');
}

/** Las escuelas se piden una sola vez: alimentan el selector, el filtro y la columna Escuela. */
async function loadSchools(signal) {
  if (!config.hasSchool) return [];
  if (state.schools) return state.schools;
  const schools = await listSchoolOptions({ signal });
  fillSchoolSelects(schools);
  return schools;
}

function readFilters() {
  const { q = '', schoolId = '' } = Object.fromEntries(new FormData(searchForm));
  return { q: q.trim(), schoolId };
}

async function loadItems() {
  currentRequest?.abort();
  currentRequest = new AbortController();
  const { signal } = currentRequest;
  renderSchoolFilterState();
  showListState('loading');
  try {
    const schools = await loadSchools(signal);
    const filters = readFilters(); // la búsqueda sin tildes la resuelve el servidor (RF-016 CA1)
    const { data, meta } = await listCatalogItems(
      config.catalogKey,
      { ...filters, page: state.page, pageSize: PAGE_SIZE, sort: 'name' },
      { signal },
    );
    if (data.length === 0 && meta.total > 0) {
      // La página quedó vacía (por ejemplo, tras eliminar su último elemento): se muestra la última.
      state = { ...state, schools, page: meta.totalPages };
      await loadItems();
      return;
    }
    const hasFilters = filters.q !== '' || filters.schoolId !== '';
    state = { ...state, schools, items: data, meta, hasFilters, hasLoadError: false };
    renderList();
  } catch (error) {
    if (error.name === 'AbortError') return; // la reemplazó una búsqueda más reciente
    state = { ...state, hasLoadError: true };
    showListState('error'); // la búsqueda y el filtro del formulario se conservan
    handleApiError(error);
  }
}

function goToPage(page) {
  state = { ...state, page };
  return loadItems();
}

function openForm(item) {
  state = { ...state, form: { item, errors: [] } };
  openItemForm(config, item);
}

function requestDelete(item) {
  state = { ...state, pendingDelete: item };
  showDeleteModal(item);
}

function handleListAction(action, itemId) {
  if (action === 'previous-page') goToPage(state.page - 1);
  if (action === 'next-page') goToPage(state.page + 1);
  if (action === 'retry-load') loadItems();
  if (action === 'clear-search') {
    searchForm.reset();
    goToPage(1);
  }
  if (action === 'edit-item') openForm(findItem(itemId));
  if (action === 'delete-item') requestDelete(findItem(itemId));
}

function setFormErrors(errors) {
  state = { ...state, form: { ...state.form, errors } };
  renderItemFormErrors(errors);
}

/** Tras guardar o eliminar: se refrescan el listado y el total del catálogo en la navegación. */
function reloadAfterChange() {
  return Promise.all([loadItems(), refreshCatalogCounts([config.catalogKey])]);
}

/** RF-010 CA2-CA4: misma validación que el servidor antes de enviar; sus errores van junto al campo. */
async function handleFormSubmit(button) {
  const { item } = state.form;
  const input = normalizeCatalogItem(config.catalogKey, readItemForm(config.fields));
  const errors = validateCatalogItem(config.catalogKey, input);
  if (errors.length > 0) {
    setFormErrors(errors);
    return;
  }
  setBusy(button, true);
  try {
    if (item) await updateCatalogItem(config.catalogKey, item.id, input);
    else await createCatalogItem(config.catalogKey, input);
    closeItemForm();
    showNotice('success', t(item ? 'catalogs.updated' : 'catalogs.created'), {
      closeLabel: closeLabel(),
    });
    await reloadAfterChange();
  } catch (error) {
    // Lo digitado se conserva (JS-17); los errores se guardan para re-traducirlos (I18N-05).
    if (state.form) {
      const formErrors = error instanceof ApiError ? error.errors : [];
      state = { ...state, form: { ...state.form, errors: formErrors } };
    }
    handleApiError(error, { form: itemForm });
    if (error instanceof ApiError && error.status === 404) {
      closeItemForm(); // el elemento ya no existía
      await loadItems();
    }
  } finally {
    setBusy(button, false);
  }
}

function handleFormClosed() {
  const itemId = state.form?.item?.id;
  state = { ...state, form: null };
  focusRowAction('edit-item', itemId);
}

/** RF-015: solo se elimina al confirmar; un elemento en uso muestra cuántos registros lo usan (CA2). */
async function handleDeleteConfirmed(button) {
  const item = state.pendingDelete;
  setBusy(button, true);
  try {
    await deleteCatalogItem(config.catalogKey, item.id);
    closeDeleteModal();
    showNotice('success', t('catalogs.deleted'), { closeLabel: closeLabel() }); // CA1
    await reloadAfterChange();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'catalog_item_in_use') {
      state = { ...state, blocked: { item, count: error.errors[0]?.params?.count ?? 0 } };
      renderBlockedModal(item, state.blocked.count);
      showBlockedModal(handleBlockedClosed);
      return;
    }
    closeDeleteModal();
    handleApiError(error);
    if (error instanceof ApiError && error.status === 404) await loadItems(); // ya no existía
  } finally {
    setBusy(button, false);
  }
}

function handleDeleteClosed() {
  if (state.blocked) return; // lo reemplaza el modal de bloqueo, que devuelve el foco al cerrarse
  const itemId = state.pendingDelete?.id;
  state = { ...state, pendingDelete: null };
  focusRowAction('delete-item', itemId);
}

function handleBlockedClosed() {
  const itemId = state.blocked.item.id;
  state = { ...state, blocked: null, pendingDelete: null };
  focusRowAction('delete-item', itemId);
}

function renderAfterLanguageChange() {
  if (state.meta && !state.hasLoadError) renderList();
  if (state.form) {
    renderItemFormTexts(config, state.form.item);
    if (state.form.errors.length > 0) renderItemFormErrors(state.form.errors);
  }
  if (state.pendingDelete) renderDeleteModal(state.pendingDelete);
  if (state.blocked) renderBlockedModal(state.blocked.item, state.blocked.count);
}

/**
 * Inicia la página de un catálogo administrable. Solo el Administrador la abre (RN-05, RF-010 CA5).
 * @param {string} catalogKey Clave de la API, por ejemplo 'topics'.
 */
export async function initCatalogPage(catalogKey) {
  config = CATALOGS[catalogKey];
  await requireSession({ permission: 'catalogs:manage' });

  searchForm.addEventListener(
    'input',
    debounce(() => goToPage(1), SEARCH_DEBOUNCE_MS),
  );
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    goToPage(1);
  });
  onListAction(handleListAction);
  onCreateRequested(() => openForm(null));
  onItemForm({ onSubmit: handleFormSubmit, onClosed: handleFormClosed });
  onDeleteModal({ onConfirm: handleDeleteConfirmed, onClosed: handleDeleteClosed });
  onLanguageChange(renderAfterLanguageChange);
  await Promise.all([loadItems(), initCatalogCounts()]);
}
