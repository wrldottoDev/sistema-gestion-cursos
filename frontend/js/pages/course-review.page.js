// R-02 a R-06 · Revisión de un curso: código, aprobación y paso a En producción (RF-031 CA2, RF-032, RF-033, RF-034).
import { COURSE_CODE_PATTERN } from '/shared/validation/course-rules.js';
import { firstError, matchesFormat, required } from '/shared/validation/rules.js';
import { ApiError, NetworkError } from '../core/api-client.js';
import { getQueryParam, setBusy } from '../core/dom.js';
import { onLanguageChange, t } from '../core/i18n.js';
import { showNotice } from '../core/notify.js';
import { can, handleApiError, requireSession } from '../core/session.js';
import { catalogItemName, loadCatalogs } from '../features/courses/course-catalogs.js';
import {
  onDetailAction,
  renderCourse,
  renderOperations,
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
import { approveCourse, generateCourseCode, setCourseCode } from '../features/review/review.api.js';
import {
  focusCodeInput,
  onCodeSubmitted,
  readCodeInput,
  renderCodePanel,
  renderDecision,
  setCodeInput,
} from '../features/review/review.view.js';

const courseId = getQueryParam('id');
const STALE_STATUSES = Object.freeze([404, 409]); // el curso cambió o ya no existe: se vuelve a cargar
const TRANSITIONS = Object.freeze({
  'move-to-production': {
    run: moveCourseToProduction,
    doneKey: 'courses.production.done',
  },
  'deactivate-course': {
    run: deactivateCourse,
    doneKey: 'courses.deactivate.done',
  },
});

// Estado de la vista: datos y códigos de error, nunca textos (I18N-05). Lo digitado vive en el campo.
let state = {
  course: null,
  catalogs: null,
  isEditingCode: false,
  codeErrors: [],
  approvalError: null,
  justApproved: false,
};

const notifySuccess = (key) =>
  showNotice('success', t(key), { closeLabel: t('common.closeNotice') });
const isStale = (error) => error instanceof ApiError && STALE_STATUSES.includes(error.status);

function availableOperations(course) {
  return {
    approve: can('courses:approve') && course.status === 'in_development',
    'move-to-production': can('courses:move-to-production') && course.status === 'approved',
    deactivate: can('courses:deactivate') && course.status !== 'inactive',
  };
}

function render() {
  const { course, catalogs } = state;
  renderCourse(course, catalogs, { metaKey: 'review.course.submittedMeta' });
  renderOperations(course, availableOperations(course));
  renderCodePanel(course, state);
  renderDecision(course, state);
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
    state = { ...state, course: data, catalogs };
    render();
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      showDetailState('not-found');
      return;
    }
    showDetailState('error');
    handleApiError(error);
  }
}

/** Misma regla que el servidor (RF-018 CA3, PV-08); el servidor valida siempre. */
function validateCode(code) {
  const error = firstError('code', [
    () => required(code),
    () => matchesFormat(code, COURSE_CODE_PATTERN, 'course_code'),
  ]);
  return error ? [error] : [];
}

/** Un fallo conserva lo digitado: los errores del campo se muestran junto a él (JS-17, RNF-023). */
async function handleCodeFailure(error, code) {
  const codeErrors =
    error instanceof ApiError ? error.errors.filter((e) => e.field === 'code') : [];
  if (codeErrors.length > 0) {
    if (!state.isEditingCode) setCodeInput(code);
    state = { ...state, isEditingCode: true, codeErrors };
    render();
    return;
  }
  handleApiError(error);
  if (isStale(error)) await loadCourse();
}

/** RF-032 CA1-CA2: el mismo código lo valida; uno distinto lo corrige. */
async function saveCode(code, button, doneKey) {
  setBusy(button, true);
  try {
    const { data } = await setCourseCode(courseId, code);
    state = {
      ...state,
      course: data,
      isEditingCode: false,
      codeErrors: [],
      approvalError: null,
    };
    render();
    notifySuccess(doneKey);
  } catch (error) {
    await handleCodeFailure(error, code);
  } finally {
    setBusy(button, false);
  }
}

function submitCode(button) {
  const code = readCodeInput();
  const codeErrors = validateCode(code);
  if (codeErrors.length > 0) {
    state = { ...state, codeErrors };
    render();
    return;
  }
  saveCode(code, button, 'review.code.savedNotice');
}

/** RF-032 CA3: la propuesta solo llena el campo; se guarda al confirmarla. */
async function generateCode(button) {
  setBusy(button, true);
  try {
    const { data } = await generateCourseCode(courseId);
    setCodeInput(data.code);
    state = { ...state, codeErrors: [] };
    render();
    focusCodeInput();
  } catch (error) {
    await handleCodeFailure(error, readCodeInput());
  } finally {
    setBusy(button, false);
  }
}

/** RF-033: la aprobación es atómica en el servidor; si falla, el curso conserva su estado (CA3, RNF-025). */
async function approve(button) {
  setBusy(button, true);
  try {
    const { data } = await approveCourse(courseId);
    state = {
      ...state,
      course: data,
      approvalError: null,
      justApproved: true,
      isEditingCode: false,
    };
    closeCourseModals();
    render();
  } catch (error) {
    closeCourseModals();
    const isHandledHere =
      error instanceof NetworkError || (error instanceof ApiError && error.status !== 401);
    if (!isHandledHere) {
      handleApiError(error); // 401 redirige al inicio de sesión; lo inesperado se relanza
      return;
    }
    const code = error instanceof NetworkError ? 'network_error' : error.code;
    state = { ...state, approvalError: { code } };
    render();
    if (isStale(error)) await loadCourse(); // 409: se muestra el estado real del curso
  } finally {
    setBusy(button, false);
  }
}

async function runTransition({ run, doneKey }, button) {
  setBusy(button, true);
  try {
    const { data } = await run(courseId);
    state = { ...state, course: data, approvalError: null };
    closeCourseModals();
    render();
    notifySuccess(doneKey);
  } catch (error) {
    closeCourseModals();
    handleApiError(error);
    if (isStale(error)) await loadCourse();
  } finally {
    setBusy(button, false);
  }
}

function handleDetailAction(action, button) {
  if (action === 'retry-load') loadCourse();
  if (action === 'validate-code')
    saveCode(state.course.code, button, 'review.code.validatedNotice');
  if (action === 'generate-code') generateCode(button);
  if (action === 'edit-code') {
    setCodeInput(state.course.code ?? '');
    state = { ...state, isEditingCode: true, codeErrors: [] };
    render();
    focusCodeInput();
  }
  if (action === 'cancel-code-edit') {
    state = { ...state, isEditingCode: false, codeErrors: [] };
    render();
  }
}

function handleModalAction(action, button) {
  if (action === 'approve-course') approve(button);
  if (TRANSITIONS[action]) runTransition(TRANSITIONS[action], button);
}

await requireSession({ permission: 'courses:review' });

onDetailAction(handleDetailAction);
onCodeSubmitted(submitCode);
onCourseModalAction(handleModalAction);
onLanguageChange(() => {
  if (state.course) render();
});
await loadCourse();
