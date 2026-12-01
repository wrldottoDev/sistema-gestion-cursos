// R-02 a R-06 · Paneles de código y decisión de la revisión de un curso (RF-032, RF-033, RN-10): solo DOM.
import { clearFieldErrors, showFieldErrors } from '../../core/dom.js';
import { formatDateTime, t, translateError } from '../../core/i18n.js';
import { setFieldTexts } from '../courses/courses.view.js';

const root = document.querySelector('[data-course-detail]');
const codeForm = root.querySelector('[data-form="course-code"]');

const setHidden = (selector, isHidden) => {
  root.querySelector(selector).hidden = isHidden;
};

/**
 * Panel del código: muestra el registrado con validar/corregir, o el editor para corregirlo o generarlo.
 * No toca el valor del campo: lo digitado se conserva entre renderizados (JS-17).
 * @param {object} course
 * @param {{ isEditingCode: boolean, codeErrors: { field: string, code: string, params?: object }[] }} review
 */
export function renderCodePanel(course, { isEditingCode, codeErrors }) {
  const isInReview = course.status === 'in_development';
  const showEditor = isInReview && (isEditingCode || !course.code);
  setHidden('[data-code-view]', showEditor);
  setHidden('[data-code-editor]', !showEditor);

  setFieldTexts(root, 'panelCode', course.code ?? t('courses.codePending'));
  // Solo es "de la Dirección" si la escuela lo digitó y Desarrollo Curricular no lo generó ni corrigió.
  const isDirectorCode = !course.codeRequested && (course.codeHistory ?? []).length === 0;
  setHidden('[data-code-registered-label]', !isDirectorCode);
  setHidden('[data-code-validated]', !course.codeValidated);
  setHidden('[data-code-not-validated]', course.codeValidated);
  setHidden('[data-code-actions]', !isInReview);
  setHidden('[data-action="validate-code"]', course.codeValidated);

  // RF-032 CA3: la generación se ofrece cuando el Director la solicitó o el curso no tiene código.
  setHidden('[data-code-requested]', !course.codeRequested || Boolean(course.code));
  setHidden('[data-action="generate-code"]', !course.codeRequested && Boolean(course.code));
  setHidden('[data-action="cancel-code-edit"]', !course.code);
  setFieldTexts(
    root,
    'codeLabel',
    t(course.code ? 'review.code.newCode' : 'review.code.proposedCode'),
  );
  if (codeErrors.length > 0) showFieldErrors(codeForm, codeErrors);
  else clearFieldErrors(codeForm);
}

/**
 * Panel de decisión y avisos de resultado de la aprobación.
 * @param {object} course
 * @param {{ approvalError: { code: string, params?: object } | null, justApproved: boolean }} review
 */
export function renderDecision(course, { approvalError, justApproved }) {
  const isInReview = course.status === 'in_development';
  const isApproved = course.status === 'approved';
  root.querySelector('[data-operation="approve"]').disabled = !course.codeValidated; // RN-10, RF-032 CA4
  setFieldTexts(
    root,
    'approveLabel',
    t(approvalError ? 'review.error.retry' : 'review.decision.approve'),
  );
  setHidden('[data-approve-hint]', !isInReview || course.codeValidated);
  setHidden('[data-production-hint]', !isApproved);
  setHidden('[data-not-in-review]', isInReview || isApproved);

  setHidden('[data-approved-alert]', !justApproved || !isApproved);
  setFieldTexts(
    root,
    'approvedText',
    t('review.approved.text', { date: formatDateTime(course.approvedAt) }),
  );
  setHidden('[data-approval-error]', !approvalError);
  setFieldTexts(
    root,
    'approvalErrorText',
    approvalError ? `${translateError(approvalError)} ${t('review.error.text')}` : '',
  );
}

export const readCodeInput = () => codeForm.elements.code.value.trim();

export function setCodeInput(value) {
  codeForm.elements.code.value = value;
}

export function focusCodeInput() {
  codeForm.elements.code.focus();
}

export function onCodeSubmitted(handler) {
  codeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handler(event.submitter);
  });
}
