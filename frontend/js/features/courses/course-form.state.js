// Pasos del formulario de curso, mapa campo → paso y cálculos sin DOM ni red (F-01 a F-08, RF-018 a RF-030).
import { ATTACHMENT_MAX_BYTES } from '/shared/domain/constants.js';
import { validateCourseForSubmission } from '/shared/validation/course-rules.js';

/** Cada paso guarda con PATCH solo sus campos (RF-019 CA1). Los dos últimos no tienen campos propios. */
export const STEPS = Object.freeze([
  { key: 'identification', fields: ['code', 'codeRequested', 'name'] },
  {
    key: 'classification',
    fields: [
      'sfiaAreaId',
      'topicId',
      'learningMethodologyId',
      'complexityLevel',
      'certificationId',
      'certifyingBodyId',
    ],
  },
  { key: 'workload', fields: ['credits', 'classHours', 'extraClassHours', 'modality', 'currency'] },
  {
    key: 'texts',
    fields: ['powerCampusName', 'shortDescription', 'metaDescription', 'longDescription'],
  },
  {
    key: 'competency',
    fields: [
      'competency',
      'specificCapabilities',
      'requiredPrerequisites',
      'desiredPrerequisites',
      'entryProfile',
      'exitProfile',
      'keywords',
    ],
  },
  { key: 'program', fields: ['belongsToProgram', 'programName', 'ecommerce', 'metadata'] },
  { key: 'attachments', fields: [] },
  { key: 'review', fields: [] },
]);

const ATTACHMENT_EXTENSIONS = Object.freeze(['.doc', '.docx', '.pdf']); // RN-28
/** Campos exigidos sin condición al enviar: los que faltan en un curso vacío (base del avance). */
const REQUIRED_FIELDS = Object.freeze(validateCourseForSubmission({}).map(({ field }) => field));

export const findStep = (stepKey) => STEPS.find((step) => step.key === stepKey);

/** URL de un paso conservando el curso en edición. */
export function stepUrl(stepKey, courseId) {
  const query = courseId ? `?id=${encodeURIComponent(courseId)}` : '';
  return `/pages/course-form-${stepKey}.html${query}`;
}

/** Paso anterior (-1) o siguiente (+1), o null en los extremos. */
export function adjacentStep(stepKey, offset) {
  const index = STEPS.findIndex((step) => step.key === stepKey);
  return STEPS[index + offset]?.key ?? null;
}

/** Paso donde se corrige un campo; `ecommerce.endDate` pertenece al paso de `ecommerce`. */
export function stepOfField(field) {
  const root = field.split('.')[0];
  return STEPS.find((step) => step.fields.includes(root))?.key ?? STEPS[0].key;
}

/** @returns {Record<string, number>} Cantidad de errores por clave de paso. */
export function countErrorsByStep(errors) {
  return errors.reduce((counts, { field }) => {
    const stepKey = stepOfField(field);
    return { ...counts, [stepKey]: (counts[stepKey] ?? 0) + 1 };
  }, {});
}

/** Porcentaje de obligatorios completos a partir de los errores de envío del curso. */
export function requiredProgress(submissionErrors) {
  const missing = submissionErrors.filter(({ field }) => REQUIRED_FIELDS.includes(field)).length;
  return Math.round(((REQUIRED_FIELDS.length - missing) / REQUIRED_FIELDS.length) * 100);
}

/**
 * RF-027 CA2: revisión previa de extensión y tamaño; el servidor vuelve a validar por firma.
 * @param {{ name: string, size: number }} file
 * @returns {string | null} Código de error o null si se puede subir.
 */
export function validateAttachmentFile(file) {
  const name = file.name.toLowerCase();
  if (!ATTACHMENT_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return 'file_type_not_allowed';
  }
  return file.size > ATTACHMENT_MAX_BYTES ? 'file_too_large' : null;
}
