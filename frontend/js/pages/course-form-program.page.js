// F-06 · Programa, e-commerce y metadata con su fecha de modificación (RF-025 CA3, RF-026).
import { formatDateTime, t } from '../core/i18n.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';

const form = document.querySelector('[data-form="course"]');

/** RF-025 CA3 y RF-026 CA1: los campos condicionales solo se muestran (y se guardan) cuando aplican. */
function syncConditionalFields() {
  form.querySelector('[data-program-name-field]').hidden = !form.elements.belongsToProgram.checked;
  const isOpen = form.elements['ecommerce.isOpen'].value === 'true';
  for (const field of form.querySelectorAll('[data-ecommerce-date-field]')) field.hidden = !isOpen;
}

form.addEventListener('change', syncConditionalFields);
await mountCourseStep({
  stepKey: 'program',
  render({ course }) {
    syncConditionalFields();
    // RF-026 CA2: fecha propia de la metadata, de solo lectura; la registra el servidor.
    form.querySelector('[data-metadata-updated-at]').value = course?.metadataUpdatedAt
      ? formatDateTime(course.metadataUpdatedAt)
      : t('courseForm.program.metadataNotSaved');
  },
});
