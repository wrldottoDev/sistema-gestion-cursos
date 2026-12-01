// Orquestación común de cada paso del formulario de curso: cargar, llenar, validar, guardar y
// navegar (RF-018, RF-019, RNF-023, RNF-030). Cada `course-form-<paso>.page.js` solo añade lo propio.
import { ApiError } from '../../core/api-client.js';
import { clearFieldErrors, getQueryParam, setBusy, showFieldErrors } from '../../core/dom.js';
import { onLanguageChange, t } from '../../core/i18n.js';
import { queueNotice, showNotice } from '../../core/notify.js';
import { getUser, handleApiError, requireSession } from '../../core/session.js';
import { COURSE_STATUS } from '/shared/domain/constants.js';
import {
  validateCourseDraft,
  validateCourseForSubmission,
} from '/shared/validation/course-rules.js';
import { createCourse, getCourse, listCatalogItems, updateCourse } from './course-form.api.js';
import {
  adjacentStep,
  countErrorsByStep,
  findStep,
  requiredProgress,
  STEPS,
  stepOfField,
  stepUrl,
} from './course-form.state.js';
import {
  fillFields,
  readFields,
  renderCounters,
  renderHeader,
  renderSaveStatus,
  renderStepper,
  showState,
} from './course-form.view.js';

const DETAIL_PATH = '/pages/course-detail.html';
const NONE_SYSTEM_KEY = 'none'; // elemento de sistema "No tiene" de certificaciones (RN-25)

/**
 * Monta un paso del formulario. Resuelve cuando el curso está cargado y el paso es visible.
 * @param {object} options
 * @param {string} options.stepKey Clave del paso en STEPS.
 * @param {Record<string, { read: () => unknown, fill: (course: object) => void }>} [options.adapters]
 *   Campos que no se leen de un control simple (palabras clave).
 * @param {(context: { course: object | null, certifications: object[] }) => Promise<void>} [options.prepare]
 *   Carga lo que el paso necesita antes de llenar los campos (opciones de catálogos).
 * @param {(context: { course: object | null, schoolName: string | null, submissionErrors: object[] }) => void} [options.render]
 *   Vuelve a dibujar lo propio del paso tras cargar, guardar o cambiar de idioma. `submissionErrors`
 *   es lo que falta para enviar (o los errores del envío bloqueado).
 */
export async function mountCourseStep({ stepKey, adapters = {}, prepare, render }) {
  await requireSession({ permission: 'courses:update-draft' });

  const form = document.querySelector('[data-form="course"]');
  const step = findStep(stepKey);
  const plainFields = step.fields.filter((field) => !adapters[field]);
  // Estado del paso: el curso tal como está guardado y los errores como códigos (I18N-05).
  let courseId = getQueryParam('id');
  let course = null;
  let schoolName = null;
  let certifications = [];
  let errors = [];
  let blockingErrors = null; // errores de un envío bloqueado, para marcar el stepper (RF-030 CA2)
  let isDirty = false;
  let isLeaving = false;
  let isReady = false;

  if (!courseId && stepKey !== STEPS[0].key) {
    window.location.replace(stepUrl(STEPS[0].key)); // sin borrador se empieza por el primer paso
    await new Promise(() => {});
  }

  const certificationIsNone = () =>
    certifications.find(({ id }) => id === course?.certificationId)?.systemKey === NONE_SYSTEM_KEY;
  const submissionErrors = () =>
    validateCourseForSubmission(course ?? {}, { certificationIsNone: certificationIsNone() });

  function renderAll() {
    const pending = blockingErrors ?? submissionErrors();
    renderHeader({ course, schoolName });
    renderStepper({
      currentStep: stepKey,
      courseId,
      errorCounts: countErrorsByStep(pending),
      showErrors: blockingErrors !== null,
      percent: requiredProgress(submissionErrors()),
    });
    renderSaveStatus({ course, isDirty });
    renderCounters(form);
    render?.({ course, schoolName, submissionErrors: pending });
  }

  function setErrors(nextErrors) {
    errors = nextErrors;
    showFieldErrors(form, errors);
  }

  function leave(url, noticeKey) {
    isLeaving = true;
    if (noticeKey) queueNotice('success', noticeKey);
    window.location.assign(url);
  }

  function readValues() {
    const adapted = Object.entries(adapters).map(([field, adapter]) => [field, adapter.read()]);
    return { ...readFields(form, plainFields), ...Object.fromEntries(adapted) };
  }

  function handleSaveError(error) {
    if (error instanceof ApiError && error.code === 'course_not_editable') {
      isLeaving = true; // RF-019 CA4: ya se envió; se muestra en solo lectura
      queueNotice('error', 'errors.course_not_editable');
      window.location.replace(`${DETAIL_PATH}?id=${encodeURIComponent(courseId)}`);
      return;
    }
    handleApiError(error, { form }); // lo digitado se conserva (RNF-023)
    if (error instanceof ApiError) errors = error.errors;
  }

  /** Valida formato y límites del paso y lo guarda. Devuelve false si quedó algo por corregir. */
  async function save() {
    const values = readValues();
    // El primer paso siempre lleva nombre y código, así que se valida completo (RN-07).
    setErrors(validateCourseDraft(values, { partial: stepKey !== STEPS[0].key }));
    if (errors.length > 0) return false;
    try {
      const { data } = courseId ? await updateCourse(courseId, values) : await createCourse(values);
      course = data;
      courseId = data.id;
      isDirty = false;
      return true;
    } catch (error) {
      handleSaveError(error);
      return false;
    }
  }

  /** Guarda solo si hay cambios pendientes; sin cambios no altera la fecha de modificación (RN-26). */
  async function saveIfDirty() {
    if (step.fields.length === 0 || (courseId && !isDirty)) return true;
    const isSaved = await save();
    if (isSaved) renderAll();
    return isSaved;
  }

  async function runAction(action) {
    const wasNew = !courseId;
    const mustSave = step.fields.length > 0 && (action === 'save-draft' || isDirty || wasNew);
    if (mustSave && !(await save())) return;
    const noticeKey = mustSave ? 'courseForm.saved' : null;
    const target = { next: adjacentStep(stepKey, 1), previous: adjacentStep(stepKey, -1) }[action];
    if (target) leave(stepUrl(target, courseId), noticeKey);
    else if (wasNew)
      leave(stepUrl(stepKey, courseId), noticeKey); // el borrador ya tiene id
    else {
      renderAll();
      showNotice('success', t('courseForm.saved'), { closeLabel: t('common.closeNotice') });
    }
  }

  /** JS-14: las acciones del paso se deshabilitan mientras se guarda. */
  async function handleAction(action) {
    const buttons = [...form.querySelectorAll('[data-step-action]')];
    for (const button of buttons) setBusy(button, true);
    try {
      await runAction(action);
    } finally {
      if (!isLeaving) for (const button of buttons) setBusy(button, false);
    }
  }

  function handleInput(event) {
    const { name } = event.target;
    if (!name || event.target.closest('[data-no-dirty]')) return;
    // Solo se retira el error del campo que se está corrigiendo; los demás siguen visibles.
    errors = errors.filter((error) => error.field !== name);
    clearFieldErrors(event.target.closest('fieldset') ?? event.target.parentElement);
    isDirty = true;
    renderSaveStatus({ course, isDirty });
    renderCounters(form);
  }

  /** `?check=1` (desde la revisión): muestra lo que falta en este paso para poder enviar. */
  function showMissingForSubmission() {
    if (!course || getQueryParam('check') !== '1') return;
    setErrors(submissionErrors().filter(({ field }) => stepOfField(field) === stepKey));
  }

  async function loadCourse() {
    const [loaded, schools, certificationItems] = await Promise.all([
      courseId ? getCourse(courseId) : null,
      listCatalogItems('schools'),
      listCatalogItems('certifications'),
    ]);
    course = loaded?.data ?? null;
    certifications = certificationItems;
    const schoolId = course?.schoolId ?? getUser().schoolId; // RF-009 CA2: la del perfil
    schoolName = schools.find(({ id }) => id === schoolId)?.name ?? null;
  }

  async function load() {
    showState('loading');
    try {
      await loadCourse();
      if (course && course.status !== COURSE_STATUS.DRAFT) {
        window.location.replace(`${DETAIL_PATH}?id=${encodeURIComponent(courseId)}`);
        await new Promise(() => {}); // RF-019 CA4: la página se abandona
      }
      await prepare?.({ course, certifications });
      if (course) {
        fillFields(form, plainFields, course);
        for (const adapter of Object.values(adapters)) adapter.fill(course);
      }
      isReady = true;
      renderAll();
      showState('ready');
      showMissingForSubmission();
    } catch (error) {
      showState('error');
      handleApiError(error);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    handleAction(event.submitter?.dataset.stepAction ?? 'save-draft');
  });
  form.addEventListener('input', handleInput);
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (button?.dataset.action === 'previous-step') handleAction('previous');
    if (button?.dataset.action === 'retry-load') load();
  });
  // RNF-023: salir por un enlace con cambios sin guardar pide confirmación al navegador.
  window.addEventListener('beforeunload', (event) => {
    if (isDirty && !isLeaving) event.preventDefault();
  });
  onLanguageChange(() => {
    if (!isReady) return; // sin datos cargados solo se traduce el marcado estático
    renderAll();
    showFieldErrors(form, errors);
  });
  await load();

  return Object.freeze({
    form,
    getCourse: () => course,
    getCourseId: () => courseId,
    getCertifications: () => certifications,
    certificationIsNone,
    submissionErrors,
    saveIfDirty,
    /** Reemplaza el curso por la versión del servidor (adjuntos, envío) y vuelve a dibujar. */
    setCourse(nextCourse) {
      course = nextCourse;
      renderAll();
    },
    /** Cambio hecho fuera de un control con `name` (etiquetas de palabras clave). */
    markDirty(field) {
      errors = errors.filter((error) => error.field !== field);
      isDirty = true;
      renderSaveStatus({ course, isDirty });
    },
    /** RF-030 CA2: marca en el stepper los pasos con faltantes; null lo limpia. */
    setBlockingErrors(nextErrors) {
      blockingErrors = nextErrors;
      renderAll();
    },
    /** Marca la salida como intencional para que no se pida confirmación. */
    leave,
  });
}
