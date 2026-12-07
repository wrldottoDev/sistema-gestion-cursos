// C-01 a C-04, C-07, R-01 · Listados de cursos y piezas de presentación compartidas (RF-031, RF-035, RF-039, RF-041): solo DOM.
/* global bootstrap */
import { cloneTemplate } from '../../core/dom.js';
import { applyTranslations, formatDate, formatDateTime, t, tPlural } from '../../core/i18n.js';

// Variante e icono de la insignia por estado (06-DESIGN-SYSTEM): el estado nunca se comunica solo con color.
const STATUS_BADGE = Object.freeze({
  draft: { modifier: 'status-badge--draft', icon: 'i-pencil' },
  in_development: { modifier: 'status-badge--in-development', icon: 'i-clock' },
  approved: { modifier: 'status-badge--approved', icon: 'i-circle-check' },
  in_production: {
    modifier: 'status-badge--in-production',
    icon: 'i-circle-play',
  },
  inactive: { modifier: 'status-badge--inactive', icon: 'i-archive' },
});
const ACTION_LABEL_KEYS = Object.freeze({
  view: 'courses.list.viewCourse',
  continue: 'courses.list.continueDraft',
  review: 'courses.list.reviewCourse',
});
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const getCard = () => document.querySelector('[data-courses-card]');

/** Escribe texto en todos los descendientes marcados con data-field="name". */
export function setFieldTexts(root, name, text) {
  for (const element of root.querySelectorAll(`[data-field="${name}"]`)) {
    element.textContent = text ?? '';
  }
}

/** Cómo se nombra un curso en etiquetas accesibles y títulos de modal: su código o, si falta, su nombre. */
export const courseLabel = (course) => course.code ?? course.name;
export const courseTitle = (course) =>
  course.code ? `${course.code} · ${course.name}` : course.name;

/** Destinos de un curso; los ids viajan en la URL codificados. */
export function courseLinks(courseId) {
  const query = `?id=${encodeURIComponent(courseId)}`;
  return {
    view: `/pages/course-detail.html${query}`,
    continue: `/pages/course-form-identification.html${query}`,
    review: `/pages/course-review.html${query}`,
  };
}

/** Insignia de estado con texto e icono (A11Y: nunca solo color). */
export function renderStatusBadge(root, status) {
  const { modifier, icon } = STATUS_BADGE[status];
  for (const badge of root.querySelectorAll('[data-status-badge]')) {
    badge.className = `badge status-badge ${modifier}`;
    badge.querySelector('[data-status-icon]').setAttribute('href', `/img/icons.svg#${icon}`);
  }
  setFieldTexts(root, 'status', t(`domain.courseStatus.${status}`));
}

/** Muestra el código del curso o, si aún no tiene, la etiqueta de código por asignar. */
export function renderCode(root, code) {
  for (const element of root.querySelectorAll('[data-field="code"]')) {
    element.textContent = code ?? '';
    element.hidden = !code;
  }
  for (const tag of root.querySelectorAll('[data-code-pending]')) tag.hidden = Boolean(code);
}

/** RF-031: días completos transcurridos desde el envío. */
export function waitingLabel(submittedAt) {
  if (!submittedAt) return '';
  const days = Math.floor((Date.now() - new Date(submittedAt).getTime()) / MS_PER_DAY);
  return days < 1 ? t('review.inbox.waitingToday') : tPlural('review.inbox.waitingDays', days);
}

/** Acciones de una fila según permisos y estado; ocultarlas es solo experiencia de usuario (AUTH-18). */
function availableActions(course, permissions) {
  return {
    view: true,
    continue: permissions.canContinue && course.status === 'draft',
    review: permissions.canReview && course.status === 'in_development',
    deactivate: permissions.canDeactivate && course.status !== 'inactive', // RF-035 CA1, CA4
  };
}

function renderLinks(entry, course, actions, primaryLink) {
  const links = courseLinks(course.id);
  const primary = actions.continue && primaryLink === 'view' ? 'continue' : primaryLink;
  for (const link of entry.querySelectorAll('[data-link]')) {
    const isPrimary = link.dataset.link === 'primary';
    const kind = isPrimary ? primary : link.dataset.link;
    link.href = links[kind];
    if (isPrimary) continue;
    link.hidden = !actions[kind];
    link.setAttribute('aria-label', t(ACTION_LABEL_KEYS[kind], { course: courseLabel(course) }));
  }
  const deactivateButton = entry.querySelector('[data-deactivate-course-id]');
  if (!deactivateButton) return;
  deactivateButton.dataset.deactivateCourseId = course.id;
  deactivateButton.hidden = !actions.deactivate;
  deactivateButton.setAttribute(
    'aria-label',
    t('courses.list.deactivateCourse', { course: courseLabel(course) }),
  );
}

function createEntry(templateName, course, { schoolNameOf, permissions, dateField, primaryLink }) {
  const entry = cloneTemplate(templateName);
  const schoolName = schoolNameOf(course.schoolId);
  renderCode(entry, course.code);
  setFieldTexts(entry, 'name', course.name);
  setFieldTexts(entry, 'school', schoolName);
  setFieldTexts(
    entry,
    'secondary',
    [schoolName, formatDate(course[dateField])].filter(Boolean).join(' · '),
  );
  setFieldTexts(entry, 'updatedAt', formatDateTime(course.updatedAt));
  setFieldTexts(entry, 'submittedAt', formatDate(course.submittedAt));
  setFieldTexts(entry, 'waiting', waitingLabel(course.submittedAt));
  renderStatusBadge(entry, course.status);
  applyTranslations(entry); // textos fijos de la plantilla (el <template> no se traduce solo)
  renderLinks(entry, course, availableActions(course, permissions), primaryLink);
  return entry;
}

function renderPagination(card, { page, totalPages }) {
  setFieldTexts(card, 'page', t('common.pagination', { page, totalPages }));
  const limits = {
    'previous-page': page <= 1,
    'next-page': page >= totalPages,
  };
  for (const [action, isDisabled] of Object.entries(limits)) {
    for (const button of card.querySelectorAll(`[data-action="${action}"]`)) {
      button.disabled = isDisabled;
      button.parentElement.classList.toggle('disabled', isDisabled);
    }
  }
}

/** El total acompaña al subtítulo y se anuncia sin mover el foco (A11Y-26). */
export function renderTotal(total, countKey) {
  const label = tPlural(countKey, total);
  setFieldTexts(document, 'total', ` · ${label}`);
  document.querySelector('[data-list-status]').textContent = label;
}

/**
 * Dibuja las filas de la tabla, las tarjetas móviles, el resumen y la paginación del servidor.
 * @param {object} list
 * @param {object[]} list.courses Filas de la API.
 * @param {{ page: number, pageSize: number, total: number, totalPages: number }} list.meta
 * @param {string} list.countKey Clave plural del total.
 * @param {(schoolId: string) => string} list.schoolNameOf
 * @param {{ canContinue: boolean, canReview: boolean, canDeactivate: boolean }} list.permissions
 * @param {'updatedAt' | 'submittedAt'} list.dateField Fecha de la línea secundaria.
 * @param {'view' | 'review'} list.primaryLink Destino del enlace principal de cada fila.
 */
export function renderCourses({ courses, meta, countKey, ...context }) {
  const card = getCard();
  for (const [selector, templateName] of [
    ['[data-course-rows]', 'course-row'],
    ['[data-course-cards]', 'course-card'],
  ]) {
    card
      .querySelector(selector)
      .replaceChildren(...courses.map((course) => createEntry(templateName, course, context)));
  }
  const from = (meta.page - 1) * meta.pageSize + 1;
  setFieldTexts(
    card,
    'summary',
    t('courses.list.summary', {
      from,
      to: from + courses.length - 1,
      total: tPlural(countKey, meta.total),
    }),
  );
  renderPagination(card, meta);
}

/**
 * Muestra uno de los estados de la vista (JS-14, A11Y-13).
 * @param {'loading' | 'ready' | 'empty' | 'no-results' | 'error'} state
 */
export function showListState(state) {
  const card = getCard();
  card.setAttribute('aria-busy', String(state === 'loading'));
  // Al buscar se conservan las filas visibles; el panel de carga solo aparece si no hay filas.
  const hasRows = !card.querySelector('[data-state-panel="ready"]').hidden;
  const visible = state === 'loading' && hasRows ? 'ready' : state;
  for (const panel of card.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== visible;
  }
}

/** Marca en los encabezados la columna y el sentido del orden vigente. */
export function renderSort(sort) {
  const field = sort.replace(/^-/, '');
  const direction = sort.startsWith('-') ? 'descending' : 'ascending';
  for (const header of getCard().querySelectorAll('[data-sort-column]')) {
    header.setAttribute('aria-sort', header.dataset.sortColumn === field ? direction : 'none');
  }
}

/** Resalta los filtros aplicados (maquetado C-03). */
export function renderFilterState(filtersForm) {
  for (const wrapper of filtersForm.querySelectorAll('[data-filter]')) {
    const isActive = filtersForm.elements[wrapper.dataset.filter].value !== '';
    wrapper.classList.toggle('filter-select--active', isActive);
  }
}

/** Paginación, orden, reintentar y limpiar filtros: delegación en la tarjeta (JS-11). */
export function onListAction(handler) {
  getCard().addEventListener('click', (event) => {
    const control = event.target.closest('button[data-action]');
    if (control) handler(control.dataset.action, control);
  });
}

/** Título y resumen de los modales de confirmación de la página (los que declaran data-title-key). */
export function renderCourseModals(course, schoolName) {
  const detail = [schoolName, t(`domain.courseStatus.${course.status}`)].filter(Boolean);
  for (const modal of document.querySelectorAll('[data-modal][data-title-key]')) {
    setFieldTexts(modal, 'title', t(modal.dataset.titleKey, { course: courseLabel(course) }));
    setFieldTexts(modal, 'summary', courseTitle(course));
    setFieldTexts(modal, 'detail', detail.join(' · '));
  }
}

/** Avisa qué curso se quiere desactivar cuando el botón de la fila abre el modal (RF-035). */
export function onDeactivateRequested(handler) {
  document
    .querySelector('[data-modal="deactivate-course"]')
    ?.addEventListener('show.bs.modal', (event) => {
      handler(event.relatedTarget.dataset.deactivateCourseId);
    });
}

/** Botones de confirmación de los modales; el foco inicial queda en Cancelar (A11Y-11). */
export function onCourseModalAction(handler) {
  for (const modal of document.querySelectorAll('[data-modal]')) {
    modal.addEventListener('shown.bs.modal', () => {
      modal.querySelector('[data-initial-focus]')?.focus();
    });
    modal.addEventListener('click', (event) => {
      const control = event.target.closest('button[data-action]');
      if (control) handler(control.dataset.action, control);
    });
  }
}

export function closeCourseModals() {
  for (const modal of document.querySelectorAll('[data-modal]')) {
    bootstrap.Modal.getInstance(modal)?.hide();
  }
}
