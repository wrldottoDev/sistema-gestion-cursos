// F-05 · Competencia, requisitos, perfiles y palabras clave, sin asistencia de IA (RF-023, RF-024, RN-22).
import { mountKeywordField } from '../features/courses/course-form-keywords.view.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';

const form = document.querySelector('[data-form="course"]');
// El paso se monta después del campo; el aviso de cambio usa la referencia cuando ya existe.
let step = null;
const keywordField = mountKeywordField(form, { onChange: () => step?.markDirty('keywords') });

step = await mountCourseStep({ stepKey: 'competency', adapters: { keywords: keywordField } });
