// Orquestación compartida de los listados de cursos: Cursos, Mis cursos y Bandeja de revisión
// (RF-031, RF-035, RF-039, RF-041). Cada *.page.js exige la sesión y luego llama a startCourseList.
import { ROLES } from '/shared/domain/constants.js';
import { ApiError } from '../../core/api-client.js';
import { debounce, fillSelect, setBusy } from '../../core/dom.js';
import { onLanguageChange, t } from '../../core/i18n.js';
import { showNotice } from '../../core/notify.js';
import { can, getUser, handleApiError } from '../../core/session.js';
import { catalogItemName, loadCatalog } from './course-catalogs.js';
import { deactivateCourse } from './courses.api.js';
import {
  closeCourseModals,
  onCourseModalAction,
  onDeactivateRequested,
  onListAction,
  renderCourseModals,
  renderCourses,
  renderFilterState,
  renderSort,
  renderTotal,
  showListState,
} from './courses.view.js';

const SEARCH_DEBOUNCE_MS = 300; // JS-16
const PAGE_SIZE = 10;
const STALE_STATUSES = Object.freeze([404, 409]); // el curso cambió o ya no es visible: se recarga la lista

let config;
let filtersForm;
// Estado de la vista: datos y códigos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let state = {
  page: 1,
  sort: '',
  courses: [],
  meta: null,
  schools: null,
  hasFilters: false,
  hasLoadError: false,
  pendingDeactivation: null,
};
let currentRequest;

const schoolNameOf = (schoolId) => catalogItemName(state.schools, schoolId);

function readFilters() {
  const filters = Object.fromEntries(new FormData(filtersForm));
  return { ...filters, q: filters.q.trim() };
}

/** RF-041 CA3: el Director no elige escuela; el servidor limita siempre el alcance (RF-009). */
function renderSchoolFilter() {
  const select = filtersForm.elements.schoolId;
  const user = getUser();
  const options = [...state.schools.values()].map(({ id, name }) => ({
    value: id,
    label: name,
  }));
  if (select.disabled) {
    // Filtro fijo de "Mis cursos": solo muestra la escuela del Director.
    fillSelect(
      select,
      options.filter((option) => option.value === user.schoolId),
      user.schoolId,
    );
    return;
  }
  fillSelect(select, options);
  select.closest('[data-filter]').hidden = user.role === ROLES.SCHOOL_DIRECTOR;
}

function renderList() {
  if (config.sortable) renderSort(state.sort);
  renderTotal(state.meta.total, config.countKey);
  if (state.courses.length === 0) {
    showListState(state.hasFilters ? 'no-results' : 'empty'); // RF-041 CA4 · RF-039 CA4
    return;
  }
  renderCourses({
    courses: state.courses,
    meta: state.meta,
    countKey: config.countKey,
    schoolNameOf,
    permissions: config.permissions,
    dateField: config.dateField,
    primaryLink: config.primaryLink,
  });
  showListState('ready');
}

async function loadCourses() {
  currentRequest?.abort();
  currentRequest = new AbortController();
  const { signal } = currentRequest;
  showListState('loading');
  try {
    if (!state.schools) {
      state = { ...state, schools: await loadCatalog('schools') };
      renderSchoolFilter();
    }
    renderFilterState(filtersForm);
    const filters = readFilters();
    const { data, meta } = await config.fetchPage(
      {
        ...filters,
        page: state.page,
        pageSize: PAGE_SIZE,
        sort: config.sortable ? state.sort : undefined,
      },
      { signal },
    );
    if (data.length === 0 && meta.total > 0) {
      // La página quedó vacía (por ejemplo, tras desactivar su último curso): se muestra la última.
      state = { ...state, page: meta.totalPages };
      await loadCourses();
      return;
    }
    const hasFilters = Object.values(filters).some((value) => value !== '');
    state = { ...state, courses: data, meta, hasFilters, hasLoadError: false };
    renderList();
  } catch (error) {
    if (error.name === 'AbortError') return; // la reemplazó una búsqueda más reciente
    state = { ...state, hasLoadError: true };
    showListState('error'); // C-04: los filtros del formulario se conservan
    handleApiError(error);
  }
}

function goToPage(page) {
  state = { ...state, page };
  return loadCourses();
}

/** Un clic alterna el sentido; una columna nueva empieza ascendente, salvo la fecha (lo más reciente primero). */
function nextSort(field) {
  if (state.sort === field) return `-${field}`;
  if (state.sort === `-${field}`) return field;
  return field === 'updatedAt' ? `-${field}` : field;
}

function handleListAction(action, control) {
  if (action === 'previous-page') goToPage(state.page - 1);
  if (action === 'next-page') goToPage(state.page + 1);
  if (action === 'retry-load') loadCourses();
  if (action === 'clear-filters') {
    filtersForm.reset();
    goToPage(1);
  }
  if (action === 'sort') {
    state = { ...state, sort: nextSort(control.dataset.sort) };
    goToPage(1);
  }
}

function handleDeactivateRequested(courseId) {
  const course = state.courses.find((item) => item.id === courseId);
  state = { ...state, pendingDeactivation: course };
  renderCourseModals(course, schoolNameOf(course.schoolId));
}

/** RF-035: solo se desactiva al confirmar; cancelar cierra el modal sin llamar a la API (CA2). */
async function handleModalAction(action, button) {
  if (action !== 'deactivate-course') return;
  setBusy(button, true);
  try {
    await deactivateCourse(state.pendingDeactivation.id);
    closeCourseModals();
    showNotice('success', t('courses.deactivate.done'), {
      closeLabel: t('common.closeNotice'),
    });
    await loadCourses();
  } catch (error) {
    closeCourseModals();
    handleApiError(error);
    if (error instanceof ApiError && STALE_STATUSES.includes(error.status)) await loadCourses();
  } finally {
    setBusy(button, false);
  }
}

/**
 * Conecta el listado de la página actual. Llamar después de requireSession.
 * @param {object} options
 * @param {(params: object, options: { signal: AbortSignal }) => Promise<{ data: object[], meta: object }>} options.fetchPage
 * @param {string} [options.countKey] Clave plural del total.
 * @param {string} [options.defaultSort] Orden inicial; '' cuando el servidor fija el orden (bandeja).
 * @param {'updatedAt' | 'submittedAt'} [options.dateField] Fecha de la línea secundaria de cada fila.
 * @param {'view' | 'review'} [options.primaryLink] Destino del enlace principal de cada fila.
 * @param {string} [options.refreshOn] Evento de window que vuelve a cargar la lista.
 */
export async function startCourseList({
  fetchPage,
  countKey = 'courses.list.count',
  defaultSort = '-updatedAt',
  dateField = 'updatedAt',
  primaryLink = 'view',
  refreshOn,
}) {
  config = Object.freeze({
    fetchPage,
    countKey,
    dateField,
    primaryLink,
    sortable: defaultSort !== '',
    permissions: Object.freeze({
      canContinue: can('courses:update-draft'),
      canReview: can('courses:review'),
      canDeactivate: can('courses:deactivate'),
    }),
  });
  state = { ...state, sort: defaultSort };
  filtersForm = document.querySelector('[data-form="course-filters"]');

  filtersForm.addEventListener(
    'input',
    debounce(() => goToPage(1), SEARCH_DEBOUNCE_MS),
  );
  filtersForm.addEventListener('submit', (event) => {
    event.preventDefault();
    goToPage(1);
  });
  if (refreshOn) window.addEventListener(refreshOn, () => loadCourses());
  onListAction(handleListAction);
  onDeactivateRequested(handleDeactivateRequested);
  onCourseModalAction(handleModalAction);
  onLanguageChange(() => {
    if (state.meta && !state.hasLoadError) renderList();
    if (state.pendingDeactivation) {
      renderCourseModals(
        state.pendingDeactivation,
        schoolNameOf(state.pendingDeactivation.schoolId),
      );
    }
  });
  await loadCourses();
}
