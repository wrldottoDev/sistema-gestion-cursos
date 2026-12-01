// C-05, C-06 · Detalle completo de un curso con las acciones que el rol y el estado permiten (RF-008, RF-034, RF-035, RF-040).
import { ROLES } from '/shared/domain/constants.js';
import { ApiError } from '../core/api-client.js';
import { getQueryParam, setBusy } from '../core/dom.js';
import { onLanguageChange, t } from '../core/i18n.js';
import { showNotice } from '../core/notify.js';
import { can, handleApiError, requireSession } from '../core/session.js';
import { catalogItemName, loadCatalogs } from '../features/courses/course-catalogs.js';
import {
  onDetailAction,
  renderBackLink,
  renderCourse,
  renderOperations,
  renderPowerCampus,
  showDetailState,
} from '../features/courses/course-detail.view.js';
import {
  deactivateCourse,
  getCourse,
  moveCourseToProduction,
} from '../features/courses/courses.api.js';
import {
  closeCourseModals,
  onCourseModalAction,
  renderCourseModals,
} from '../features/courses/courses.view.js';

const courseId = getQueryParam('id');
// Confirmaciones de los modales: llamada a la API y aviso de éxito.
const OPERATIONS = Object.freeze({
  'move-to-production': {
    run: moveCourseToProduction,
    doneKey: 'courses.production.done',
  },
  'deactivate-course': {
    run: deactivateCourse,
    doneKey: 'courses.deactivate.done',
  },
});

// Estado de la vista: datos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let state = { course: null, catalogs: null };

const closeLabel = () => t('common.closeNotice');

/** Acciones por permiso y estado (RF-034 CA2-CA3, RF-035 CA4, RF-040 CA2); el servidor decide siempre. */
function availableOperations(course) {
  return {
    continue: can('courses:update-draft') && course.status === 'draft',
    review: can('courses:review') && course.status === 'in_development',
    'move-to-production': can('courses:move-to-production') && course.status === 'approved',
    deactivate: can('courses:deactivate') && course.status !== 'inactive',
  };
}

function render() {
  const { course, catalogs } = state;
  renderCourse(course, catalogs);
  renderOperations(course, availableOperations(course));
  renderPowerCampus(course);
  renderCourseModals(course, catalogItemName(catalogs.schools, course.schoolId));
  showDetailState('ready');
}

async function loadCourse() {
  if (!courseId) {
    showDetailState('not-found');
    return;
  }
  showDetailState('loading');
  try {
    const [{ data }, catalogs] = await Promise.all([getCourse(courseId), loadCatalogs()]);
    state = { course: data, catalogs };
    render();
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      showDetailState('not-found'); // no se revela si el curso existe en otra escuela (RF-040 CA3)
      return;
    }
    showDetailState('error');
    handleApiError(error);
  }
}

async function handleModalAction(action, button) {
  const operation = OPERATIONS[action];
  if (!operation) return;
  setBusy(button, true);
  try {
    const { data } = await operation.run(courseId);
    state = { ...state, course: data };
    closeCourseModals();
    render();
    showNotice('success', t(operation.doneKey), { closeLabel: closeLabel() });
  } catch (error) {
    closeCourseModals();
    handleApiError(error);
    if (error instanceof ApiError && [404, 409].includes(error.status)) await loadCourse(); // el curso cambió
  } finally {
    setBusy(button, false);
  }
}

/** PV-15: copia un dato para transcribirlo a Power Campus. */
async function copyValue(button) {
  const { copyValue: value, copyLabel: field } = button.dataset;
  try {
    await navigator.clipboard.writeText(value);
    showNotice('success', t('courses.powerCampus.copied', { field }), {
      closeLabel: closeLabel(),
    });
  } catch {
    // El navegador negó el portapapeles: el valor sigue visible para copiarlo a mano.
    showNotice('error', t('courses.powerCampus.copyFailed'), {
      closeLabel: closeLabel(),
    });
  }
}

function handleDetailAction(action, button) {
  if (action === 'retry-load') loadCourse();
  if (action === 'copy-value') copyValue(button);
}

const user = await requireSession({ permission: 'courses:read' });

renderBackLink(
  user.role === ROLES.SCHOOL_DIRECTOR
    ? { href: '/pages/my-courses.html', labelKey: 'nav.myCourses' }
    : { href: '/pages/courses.html', labelKey: 'nav.courses' },
);
onDetailAction(handleDetailAction);
onCourseModalAction(handleModalAction);
onLanguageChange(() => {
  if (state.course) render();
});
await loadCourse();
