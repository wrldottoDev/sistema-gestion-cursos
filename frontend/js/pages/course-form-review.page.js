// F-08, F-11, F-12 · Revisión y envío: resumen, lista de faltantes con enlace a su paso y
// confirmación antes de enviar (RF-030, RN-08, RN-09).
/* global bootstrap */
import { ApiError } from '../core/api-client.js';
import { cloneTemplate, setBusy } from '../core/dom.js';
import { t, tPlural, translateError } from '../core/i18n.js';
import { handleApiError } from '../core/session.js';
import { submitCourse } from '../features/courses/course-form.api.js';
import { countErrorsByStep, stepOfField, stepUrl } from '../features/courses/course-form.state.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';
import { renderCourseSummary } from '../features/courses/course-form.view.js';

const SUBMITTED_PATH = '/pages/course-submitted.html';
const ICON_BASE = '/img/icons.svg#';
const blockedSummary = document.querySelector('[data-blocked-summary]');
const confirmModal = document.querySelector('[data-modal="confirm-submit"]');
let isBlocked = false; // true después de un intento de envío con faltantes (RF-030 CA2)

/** Enlace al paso del campo; `check=1` hace que el paso marque lo que falta para enviar. */
const fixUrl = (stepKey, courseId) => `${stepUrl(stepKey, courseId)}&check=1`;

/** Estado de cada sección: completa, con campos por completar o cantidad de adjuntos. */
function renderChecklist(course, errors) {
  const counts = countErrorsByStep(errors);
  for (const item of document.querySelectorAll('[data-review-step]')) {
    const stepKey = item.dataset.reviewStep;
    const count = counts[stepKey] ?? 0;
    const detail = item.querySelector('[data-field="reviewDetail"]');
    if (stepKey === 'attachments') {
      detail.textContent = tPlural('courseForm.review.attachments', course.attachments.length);
    } else {
      detail.textContent =
        count === 0 ? t('courseForm.review.complete') : tPlural('courseForm.review.pending', count);
    }
    item
      .querySelector('[data-review-icon]')
      .setAttribute('href', `${ICON_BASE}${count === 0 ? 'i-circle-check' : 'i-circle-alert'}`);
    item.querySelector('[data-review-link]').href =
      count === 0 ? stepUrl(stepKey, course.id) : fixUrl(stepKey, course.id);
  }
  document.querySelector('[data-field="reviewSubtitle"]').textContent =
    errors.length === 0
      ? t('courseForm.review.allComplete')
      : tPlural('courseForm.review.missing', errors.length);
}

/** RF-030 CA2: todos los faltantes a la vez, cada uno con enlace al paso donde se corrige. */
function renderBlockedSummary(course, errors) {
  blockedSummary.hidden = !isBlocked || errors.length === 0;
  blockedSummary.querySelector('[data-field="blockedTitle"]').textContent = tPlural(
    'courseForm.review.blockedTitle',
    errors.length,
  );
  const items = errors.map((error) => {
    const item = cloneTemplate('blocked-item');
    const link = item.querySelector('a');
    link.href = fixUrl(stepOfField(error.field), course.id);
    link.textContent = t('courseForm.review.blockedItem', {
      field: t(`courseForm.fields.${error.field}`),
      message: translateError(error),
    });
    return item;
  });
  blockedSummary.querySelector('[data-blocked-list]').replaceChildren(...items);
}

const step = await mountCourseStep({
  stepKey: 'review',
  render({ course, schoolName, submissionErrors }) {
    renderCourseSummary(course, schoolName);
    renderChecklist(course, submissionErrors);
    renderBlockedSummary(course, submissionErrors);
    confirmModal.querySelector('[data-field="confirmTitle"]').textContent = t(
      'courseForm.review.confirmTitle',
      { course: course.code ?? course.name },
    );
  },
});

/** Bloquea el envío sin perder nada: marca el stepper, lista los faltantes y mueve el foco al primero. */
function block(errors) {
  isBlocked = true;
  step.setBlockingErrors(errors);
  blockedSummary.querySelector('a')?.focus();
}

/** RF-030 CA1: "Listo para enviar" valida todo el curso antes de pedir la confirmación. */
function handleReady() {
  const errors = step.submissionErrors();
  if (errors.length > 0) {
    block(errors);
    return;
  }
  isBlocked = false;
  step.setBlockingErrors(null);
  bootstrap.Modal.getOrCreateInstance(confirmModal).show();
}

/** RF-030 CA3: el servidor vuelve a validar; un 422 se muestra igual que el bloqueo local. */
async function handleConfirm(button) {
  setBusy(button, true);
  try {
    await submitCourse(step.getCourseId());
    step.leave(`${SUBMITTED_PATH}?id=${encodeURIComponent(step.getCourseId())}`);
  } catch (error) {
    setBusy(button, false);
    bootstrap.Modal.getOrCreateInstance(confirmModal).hide();
    const hasFieldErrors = error instanceof ApiError && error.errors.length > 0;
    if (hasFieldErrors && error.code === 'validation_failed') block(error.errors);
    else handleApiError(error);
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (button?.dataset.action === 'ready-to-submit') handleReady();
  if (button?.dataset.action === 'confirm-submit') handleConfirm(button);
});
