// Marco común de los pasos del formulario de curso: encabezado, stepper, estado de guardado,
// contadores y lectura/llenado de campos (F-01 a F-08, RF-019, RF-022, RNF-028). Solo DOM.
import { formatDateTime, formatNumber, t, tPlural } from '../../core/i18n.js';
import { TEXT_LIMITS } from '/shared/domain/constants.js';
import { countCharacters, isBlank, maxLength } from '/shared/validation/rules.js';
import { STEPS, stepUrl } from './course-form.state.js';

const NUMBER_FIELDS = Object.freeze(['credits', 'classHours', 'extraClassHours']);
const BOOLEAN_FIELDS = Object.freeze(['codeRequested', 'belongsToProgram']);
const ICON_BASE = '/img/icons.svg#';

function setAllText(name, text) {
  for (const element of document.querySelectorAll(`[data-field="${name}"]`)) {
    element.textContent = text ?? '';
  }
}

/** Muestra solo el panel del estado indicado: 'loading', 'error' o 'ready' (JS-14). */
export function showState(state) {
  for (const panel of document.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== state;
  }
}

// ---------------------------------------------------------------------------------- campos

const firstControl = (control) => (control instanceof RadioNodeList ? control[0] : control);
/** Un campo condicional oculto no aplica: se guarda vacío (RF-025 CA3, RN-25, RF-026 CA1). */
const isHiddenField = (control) => firstControl(control).closest('[hidden]') !== null;

function readEcommerce(form) {
  const choice = form.elements['ecommerce.isOpen'].value;
  if (choice === '') return null; // sin opción elegida: el borrador puede quedar incompleto
  const isOpen = choice === 'true';
  const dateOf = (name) => (isOpen ? form.elements[name].value || null : null);
  return { isOpen, startDate: dateOf('ecommerce.startDate'), endDate: dateOf('ecommerce.endDate') };
}

function readField(form, field) {
  if (field === 'ecommerce') return readEcommerce(form);
  const control = form.elements[field];
  if (BOOLEAN_FIELDS.includes(field)) return control.checked;
  if (isHiddenField(control) || isBlank(control.value)) return null;
  return NUMBER_FIELDS.includes(field) ? Number(control.value) : control.value; // JS-28
}

/**
 * Lee los campos del paso con la forma de la API; lo vacío viaja como null (API-20).
 * @param {HTMLFormElement} form
 * @param {string[]} fields Nombres de campo; cada control usa el mismo `name`.
 */
export function readFields(form, fields) {
  return Object.fromEntries(fields.map((field) => [field, readField(form, field)]));
}

function fillEcommerce(form, ecommerce) {
  const { isOpen = null, startDate = null, endDate = null } = ecommerce ?? {};
  for (const radio of form.elements['ecommerce.isOpen'])
    radio.checked = radio.value === String(isOpen);
  form.elements['ecommerce.startDate'].value = startDate ?? '';
  form.elements['ecommerce.endDate'].value = endDate ?? '';
}

/** RF-019 CA2: precarga los últimos datos guardados. Los selectores ya deben tener sus opciones. */
export function fillFields(form, fields, course) {
  for (const field of fields) {
    const control = form.elements[field];
    if (field === 'ecommerce') fillEcommerce(form, course.ecommerce);
    else if (BOOLEAN_FIELDS.includes(field)) control.checked = course[field] === true;
    else control.value = course[field] ?? '';
  }
}

/** RF-022 CA1: contadores "N/40" en vivo; el exceso se marca sin recortar el texto (CA2). */
export function renderCounters(form) {
  for (const counter of form.querySelectorAll('[data-counter-for]')) {
    const field = counter.dataset.counterFor;
    const { value } = form.elements[field];
    const max = TEXT_LIMITS[field];
    counter.textContent = t('courseForm.counter', { count: countCharacters(value), max });
    counter.classList.toggle('char-counter--exceeded', maxLength(value, max) !== null);
  }
}

// ------------------------------------------------------------------------------- encabezado

const courseTitleOf = (course) => `${course.code ?? t('courses.codePending')} · ${course.name}`;

function headerMeta(course, schoolName) {
  if (!course) return t('courseForm.header.newMeta');
  const date = formatDateTime(course.updatedAt);
  return schoolName
    ? t('courseForm.header.meta', { school: schoolName, date })
    : t('courseForm.header.metaNoSchool', { date });
}

/** Título, estado y fecha de última modificación (RN-26). Sin curso es el alta (RF-018). */
export function renderHeader({ course, schoolName }) {
  setAllText('courseTitle', course ? courseTitleOf(course) : t('courseForm.newTitle'));
  setAllText(
    'courseCode',
    course ? (course.code ?? t('courses.codePending')) : t('courseForm.newTitle'),
  );
  setAllText('courseMeta', headerMeta(course, schoolName));
  for (const element of document.querySelectorAll('[data-new-only]')) element.hidden = !!course;
  for (const element of document.querySelectorAll('[data-saved-only]')) element.hidden = !course;
}

/** RNF-030, RN-26: "Borrador guardado · fecha" o "Sin guardar" si hay cambios pendientes. */
export function renderSaveStatus({ course, isDirty }) {
  const status = document.querySelector('[data-save-status]');
  const isUnsaved = isDirty || !course;
  status.classList.toggle('form-action-bar__status--unsaved', isUnsaved);
  status
    .querySelector('[data-save-status-icon]')
    .setAttribute('href', `${ICON_BASE}${isUnsaved ? 'i-circle-alert' : 'i-circle-check'}`);
  const unsavedText = t(course ? 'courseForm.status.unsavedChanges' : 'courseForm.status.unsaved');
  setAllText('saveStatusShort', isUnsaved ? unsavedText : t('courseForm.status.savedShort'));
  setAllText(
    'saveStatusLong',
    isUnsaved
      ? unsavedText
      : t('courseForm.status.saved', { date: formatDateTime(course.updatedAt) }),
  );
}

// ---------------------------------------------------------------------------------- stepper

/** Estado visual de un paso: con errores (envío bloqueado), completo o pendiente. */
function stepStateOf({ step, currentStep, hasCourse, errorCount, showErrors }) {
  if (showErrors && errorCount > 0) return 'error';
  const isComplete =
    hasCourse && step.key !== currentStep && step.fields.length > 0 && errorCount === 0;
  return isComplete ? 'complete' : 'pending';
}

function stepStatusText(stepKey, state, errorCount) {
  if (state === 'error') return tPlural('courseForm.stepper.toFix', errorCount);
  return t(
    state === 'complete' ? 'courseForm.stepper.complete' : `courseForm.steps.${stepKey}.hint`,
  );
}

function renderStepItem(item, state, statusText) {
  item.classList.toggle('stepper__item--complete', state === 'complete');
  item.classList.toggle('stepper__item--error', state === 'error');
  item.querySelector('[data-step-number]').hidden = state !== 'pending';
  item.querySelector('[data-step-icon]').hidden = state === 'pending';
  item
    .querySelector('[data-step-icon-use]')
    .setAttribute('href', `${ICON_BASE}${state === 'error' ? 'i-circle-alert' : 'i-check'}`);
  item.querySelector('[data-step-status]').textContent = statusText;
}

/** Sin curso guardado los demás pasos todavía no existen: sus enlaces quedan inactivos. */
function renderStepLink(link, stepKey, { currentStep, courseId }) {
  if (courseId || stepKey === currentStep) {
    link.href = stepUrl(stepKey, courseId);
    link.removeAttribute('aria-disabled');
    return;
  }
  link.removeAttribute('href');
  link.setAttribute('aria-disabled', 'true');
}

function renderProgress(currentStep, percent) {
  const position = {
    current: STEPS.findIndex((step) => step.key === currentStep) + 1,
    total: STEPS.length,
  };
  const percentText = formatNumber(percent);
  setAllText(
    'stepPosition',
    t('courseForm.stepper.position', {
      ...position,
      name: t(`courseForm.steps.${currentStep}.title`),
    }),
  );
  setAllText('stepSummary', t('courseForm.stepper.summary', { ...position, percent: percentText }));
  setAllText('requiredPercent', t('courseForm.stepper.percent', { percent: percentText }));
  const meter = document.querySelector('[data-required-meter]');
  meter.value = percent;
  meter.textContent = t('courseForm.stepper.percent', { percent: percentText });
  meter.classList.toggle('stepper__meter--complete', percent === 100);
}

/**
 * Marca cada paso y enlaza conservando el `id` del curso (RF-019 CA2).
 * @param {object} options
 * @param {string} options.currentStep
 * @param {string | null} options.courseId
 * @param {Record<string, number>} options.errorCounts Errores de envío por paso.
 * @param {boolean} options.showErrors true tras un envío bloqueado (RF-030 CA2).
 * @param {number} options.percent Obligatorios completos.
 */
export function renderStepper({ currentStep, courseId, errorCounts, showErrors, percent }) {
  for (const item of document.querySelectorAll('[data-step]')) {
    const step = STEPS.find(({ key }) => key === item.dataset.step);
    const errorCount = errorCounts[step.key] ?? 0;
    const state = stepStateOf({
      step,
      currentStep,
      hasCourse: !!courseId,
      errorCount,
      showErrors,
    });
    renderStepItem(item, state, stepStatusText(step.key, state, errorCount));
    renderStepLink(item.querySelector('[data-step-link]'), step.key, { currentStep, courseId });
  }
  renderProgress(currentStep, percent);
}

// ---------------------------------------------------------------------------------- resumen

const valueOrNone = (value) => (isBlank(value) ? t('common.none') : String(value));
const domainLabel = (group, value) =>
  isBlank(value) ? t('common.none') : t(`domain.${group}.${value}`);

/** Datos clave del curso para la revisión y la confirmación de envío (F-08, F-13). */
export function renderCourseSummary(course, schoolName) {
  setAllText('summaryCode', course.code ?? t('courses.codePending'));
  setAllText('summaryName', course.name);
  setAllText('summarySchool', valueOrNone(schoolName));
  setAllText('summaryCredits', valueOrNone(course.credits));
  setAllText('summaryTotalHours', valueOrNone(course.totalHours));
  setAllText('summaryModality', domainLabel('modality', course.modality));
  setAllText('summaryComplexityLevel', domainLabel('complexityLevel', course.complexityLevel));
}
