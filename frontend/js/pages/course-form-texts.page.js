// F-04, F-09, F-10 · Textos con límite y propuestas de Gemini (RF-022, RF-028, RF-029, RN-17 a RN-19, RN-22).
import { t } from '../core/i18n.js';
import { showNotice } from '../core/notify.js';
import { mountAiSuggestions } from '../features/courses/course-ai.view.js';
import { requestSuggestion } from '../features/courses/course-form.api.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';

// PV-11: la metodología no tiene campo de texto en el curso; su propuesta es solo texto de apoyo.
const COPY_ONLY_FIELDS = Object.freeze(['learningMethodology']);

const step = await mountCourseStep({ stepKey: 'texts' });
const closeLabel = () => t('common.closeNotice');

/** El servidor arma la solicitud con el texto guardado: primero se guarda lo digitado (RF-028 CA1). */
async function requestProposal(field, options) {
  if (!(await step.saveIfDirty())) return null; // los errores ya quedaron junto a cada campo
  const { data } = await requestSuggestion(field, step.getCourseId(), options);
  return data;
}

async function copyProposal(text) {
  try {
    await navigator.clipboard.writeText(text);
    showNotice('success', t('courseForm.ai.copied'), { closeLabel: closeLabel() });
  } catch {
    // Portapapeles bloqueado por el navegador: el texto sigue visible para copiarlo a mano.
    showNotice('error', t('courseForm.ai.copyFailed'), { closeLabel: closeLabel() });
  }
}

/** RF-029 CA2: la propuesta se copia completa; si excede el límite lo muestra el contador. */
function acceptProposal(field, text) {
  if (COPY_ONLY_FIELDS.includes(field)) {
    copyProposal(text);
    return;
  }
  const control = step.form.elements[field];
  control.value = text;
  control.dispatchEvent(new Event('input', { bubbles: true })); // contador y "sin guardar"
  control.focus();
}

mountAiSuggestions(step.form, {
  request: requestProposal,
  accept: acceptProposal,
  copyOnlyFields: COPY_ONLY_FIELDS,
});
