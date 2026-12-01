// U-01, U-06, U-07 · Listado, búsqueda y eliminación de usuarios (RF-005, RF-006, RF-007).
import { ApiError } from '../core/api-client.js';
import { debounce, setBusy } from '../core/dom.js';
import { onLanguageChange, t } from '../core/i18n.js';
import { showNotice } from '../core/notify.js';
import { handleApiError, requireSession } from '../core/session.js';
import { deleteUser, listSchools, listUsers } from '../features/users/users.api.js';
import {
  closeDeleteModal,
  onDeleteConfirmed,
  onDeleteRequested,
  onListAction,
  renderBlockedModal,
  renderDeleteModal,
  renderRoleFilterState,
  renderTotal,
  renderUsers,
  showBlockedModal,
  showListState,
} from '../features/users/users.view.js';

const SEARCH_DEBOUNCE_MS = 300; // JS-16
const PAGE_SIZE = 10;
const BLOCKED_CODES = Object.freeze(['self_deletion_forbidden', 'director_has_courses']); // RF-006 CA3-CA4
const filtersForm = document.querySelector('[data-form="user-filters"]');

// Estado de la vista: datos y códigos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let state = {
  page: 1,
  users: [],
  meta: null,
  schoolNames: null,
  hasLoadError: false,
  pendingDelete: null,
  blocked: null,
};
let currentRequest;

function renderList() {
  if (state.users.length === 0) {
    renderTotal(state.meta.total);
    showListState('empty'); // RF-007 CA3
    return;
  }
  renderUsers(state);
  showListState('ready');
}

async function loadSchoolNames(signal) {
  const schools = await listSchools({ signal });
  return new Map(schools.map((school) => [school.id, school.name]));
}

async function loadUsers() {
  currentRequest?.abort();
  currentRequest = new AbortController();
  const { signal } = currentRequest;
  renderRoleFilterState(filtersForm);
  showListState('loading');
  try {
    const schoolNames = state.schoolNames ?? (await loadSchoolNames(signal));
    const { q, role } = Object.fromEntries(new FormData(filtersForm));
    const { data, meta } = await listUsers(
      { q: q.trim(), role, page: state.page, pageSize: PAGE_SIZE, sort: 'lastName' },
      { signal },
    );
    if (data.length === 0 && meta.total > 0) {
      // La página quedó vacía (por ejemplo, tras eliminar su último usuario): se muestra la última.
      state = { ...state, schoolNames, page: meta.totalPages };
      await loadUsers();
      return;
    }
    state = { ...state, schoolNames, users: data, meta, hasLoadError: false };
    renderList();
  } catch (error) {
    if (error.name === 'AbortError') return; // la reemplazó una búsqueda más reciente
    state = { ...state, hasLoadError: true };
    showListState('error'); // los filtros del formulario se conservan
    handleApiError(error);
  }
}

function goToPage(page) {
  state = { ...state, page };
  return loadUsers();
}

function handleListAction(action) {
  if (action === 'previous-page') goToPage(state.page - 1);
  if (action === 'next-page') goToPage(state.page + 1);
  if (action === 'retry-load') loadUsers();
  if (action === 'clear-search') {
    filtersForm.reset();
    goToPage(1);
  }
}

function handleDeleteRequested(userId) {
  state = { ...state, pendingDelete: state.users.find((user) => user.id === userId) };
  renderDeleteModal(state.pendingDelete);
}

/** RF-006: solo se elimina al confirmar; cancelar cierra el modal sin llamar a la API (CA2). */
async function handleDeleteConfirmed(button) {
  const user = state.pendingDelete;
  setBusy(button, true);
  try {
    await deleteUser(user.id);
    closeDeleteModal();
    showNotice('success', t('users.deleted'), { closeLabel: t('common.closeNotice') }); // CA1
    await loadUsers();
  } catch (error) {
    if (error instanceof ApiError && BLOCKED_CODES.includes(error.code)) {
      state = {
        ...state,
        blocked: { user, reason: { code: error.code, params: error.errors[0]?.params } },
      };
      renderBlockedModal(user, state.blocked.reason);
      showBlockedModal(user.id);
      return;
    }
    closeDeleteModal();
    handleApiError(error);
    if (error instanceof ApiError && error.status === 404) await loadUsers(); // ya no existía
  } finally {
    setBusy(button, false);
  }
}

await requireSession({ permission: 'users:manage' });

filtersForm.addEventListener(
  'input',
  debounce(() => goToPage(1), SEARCH_DEBOUNCE_MS),
);
filtersForm.addEventListener('submit', (event) => {
  event.preventDefault();
  goToPage(1);
});
onListAction(handleListAction);
onDeleteRequested(handleDeleteRequested);
onDeleteConfirmed(handleDeleteConfirmed);
onLanguageChange(() => {
  if (state.meta && !state.hasLoadError) renderList();
  if (state.pendingDelete) renderDeleteModal(state.pendingDelete);
  if (state.blocked) renderBlockedModal(state.blocked.user, state.blocked.reason);
});
await loadUsers();
