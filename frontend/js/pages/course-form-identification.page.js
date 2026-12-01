// F-01 · Identificación: crea el borrador con nombre y código o solicitud de código (RF-018, RF-009 CA2).
import { mountCourseStep } from '../features/courses/course-form.step.js';

const form = document.querySelector('[data-form="course"]');

/** RF-018 CA2: al solicitar el código a Desarrollo Curricular, el campo deja de ser obligatorio. */
function syncCodeRequirement() {
  const isRequested = form.elements.codeRequested.checked;
  form.elements.code.required = !isRequested;
  for (const mark of form.querySelectorAll('[data-code-required]')) mark.hidden = isRequested;
}

form.elements.codeRequested.addEventListener('change', syncCodeRequirement);
await mountCourseStep({
  stepKey: 'identification',
  render({ schoolName }) {
    form.querySelector('[data-school-name]').value = schoolName ?? '';
    syncCodeRequirement();
  },
});
