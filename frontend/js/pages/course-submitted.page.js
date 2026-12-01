// F-13 · Confirmación del envío a revisión: el curso queda En desarrollo y de solo lectura (RF-019 CA4, RF-030 CA3).
import { getQueryParam } from '../core/dom.js';
import { formatDateTime, onLanguageChange, t } from '../core/i18n.js';
import { handleApiError, requireSession } from '../core/session.js';
import { getCourse, listCatalogItems } from '../features/courses/course-form.api.js';
import { stepUrl } from '../features/courses/course-form.state.js';
import { renderCourseSummary, showState } from '../features/courses/course-form.view.js';
import { COURSE_STATUS } from '/shared/domain/constants.js';

const DETAIL_PATH = '/pages/course-detail.html';
const courseId = getQueryParam('id');
const detailUrl = `${DETAIL_PATH}?id=${encodeURIComponent(courseId ?? '')}`;
let course = null;
let schoolName = null;

function setAllText(name, text) {
  for (const element of document.querySelectorAll(`[data-field="${name}"]`)) {
    element.textContent = text;
  }
}

function render() {
  setAllText('courseTitle', `${course.code ?? t('courses.codePending')} · ${course.name}`);
  setAllText('courseCode', course.code ?? t('courses.codePending'));
  setAllText(
    'courseMeta',
    t('courseForm.submitted.meta', {
      date: formatDateTime(course.submittedAt),
      school: schoolName ?? t('common.none'),
    }),
  );
  renderCourseSummary(course, schoolName);
  for (const link of document.querySelectorAll('[data-detail-link]')) link.href = detailUrl;
}

/** Un borrador vuelve al formulario; un curso ya aprobado o posterior se consulta en su detalle. */
function redirectIfNotSubmitted() {
  if (course.status === COURSE_STATUS.IN_DEVELOPMENT) return false;
  const isDraft = course.status === COURSE_STATUS.DRAFT;
  window.location.replace(isDraft ? stepUrl('review', courseId) : detailUrl);
  return true;
}

async function load() {
  showState('loading');
  try {
    const [{ data }, schools] = await Promise.all([
      getCourse(courseId),
      listCatalogItems('schools'),
    ]);
    course = data;
    schoolName = schools.find(({ id }) => id === course.schoolId)?.name ?? null;
    if (redirectIfNotSubmitted()) return;
    render();
    showState('ready');
  } catch (error) {
    showState('error');
    handleApiError(error);
  }
}

await requireSession({ permission: 'courses:submit' });
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-action="retry-load"]')) load();
});
onLanguageChange(() => {
  if (course?.status === COURSE_STATUS.IN_DEVELOPMENT) render();
});
await load();
