// Reglas puras del curso para navegador y servidor (RF-018 a RF-026, RF-030, RN-07, RN-14 a RN-19, RN-25).
// Devuelven listas { field, code, params } con los códigos de 10-REST-API.md; no leen reloj ni entorno.
import { COMPLEXITY_LEVELS, CURRENCIES, MODALITIES, TEXT_LIMITS } from '../domain/constants.js';
import { normalizeText } from '../text/normalize-text.js';
import {
  firstError,
  integerInRange,
  isBlank,
  matchesFormat,
  maxLength,
  minLength,
  oneOf,
  required,
} from './rules.js';

export const COURSE_CODE_PATTERN = /^[A-Z]{2,5}-[0-9]{2,4}$/; // PREFIJO-NÚMERO (RF-018 CA3, PV-08)
export const COURSE_NAME_LIMITS = Object.freeze({ min: 3, max: 150 }); // Apéndice B; máximo del validador
export const CREDITS_RANGE = Object.freeze({ min: 1, max: 12 }); // RF-021 CA1
export const HOURS_RANGE = Object.freeze({ min: 0, max: 300 }); // RF-021 CA2

const ID_PATTERN = /^[0-9a-f]{24}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const COURSE_REFERENCE_FIELDS = Object.freeze([
  'sfiaAreaId',
  'topicId',
  'learningMethodologyId',
  'certificationId',
  'certifyingBodyId',
]);
/** Textos libres sin límite propio en la ERS. */
export const COURSE_TEXT_FIELDS = Object.freeze([
  'requiredPrerequisites',
  'desiredPrerequisites',
  'programName',
  'longDescription',
  'competency',
  'specificCapabilities',
  'entryProfile',
  'exitProfile',
  'metadata',
]);
export const COURSE_LIMITED_TEXT_FIELDS = Object.freeze(Object.keys(TEXT_LIMITS));
export const COURSE_INTEGER_FIELDS = Object.freeze({
  credits: CREDITS_RANGE,
  classHours: HOURS_RANGE,
  extraClassHours: HOURS_RANGE,
});
const ENUM_FIELDS = Object.freeze({
  modality: MODALITIES,
  complexityLevel: COMPLEXITY_LEVELS,
  currency: CURRENCIES,
});
const ECOMMERCE_FIELDS = ['isOpen', 'startDate', 'endDate'];

/** Campos que el Director puede enviar al crear o guardar un borrador (API-13). */
export const COURSE_EDITABLE_FIELDS = Object.freeze([
  'code',
  'codeRequested',
  'name',
  ...COURSE_REFERENCE_FIELDS,
  ...Object.keys(ENUM_FIELDS),
  ...COURSE_LIMITED_TEXT_FIELDS,
  ...Object.keys(COURSE_INTEGER_FIELDS),
  'belongsToProgram',
  ...COURSE_TEXT_FIELDS,
  'keywords',
  'ecommerce',
]);

/** Campos exigidos para "Listo para enviar" sin condición (columna Envío del glosario, Apéndice B). */
const REQUIRED_FOR_SUBMISSION = Object.freeze([
  'name',
  'topicId',
  'learningMethodologyId',
  'powerCampusName',
  'credits',
  'classHours',
  'extraClassHours',
  'modality',
  'requiredPrerequisites',
  'desiredPrerequisites',
  'belongsToProgram',
  'shortDescription',
  'metaDescription',
  'longDescription',
  'competency',
  'specificCapabilities',
  'complexityLevel',
  'entryProfile',
  'exitProfile',
  'keywords',
  'certificationId',
  'metadata',
]);

const text = (value) =>
  typeof value === 'string' ? null : { code: 'invalid_format', params: { format: 'text' } };
const boolean = (value) =>
  typeof value === 'boolean' ? null : { code: 'invalid_format', params: { format: 'boolean' } };
const reference = (value) =>
  typeof value === 'string' && ID_PATTERN.test(value)
    ? null
    : { code: 'invalid_reference', params: {} };

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const date = (value) =>
  isValidDate(value) ? null : { code: 'invalid_format', params: { format: 'date' } };

/** RN-16: Total de horas = Horas clase + Horas extra clase; null mientras falte alguna. */
export function calculateTotalHours(classHours, extraClassHours) {
  return Number.isInteger(classHours) && Number.isInteger(extraClassHours)
    ? classHours + extraClassHours
    : null;
}

/** RF-023 CA3: etiquetas de texto no vacías y sin duplicados (sin distinguir mayúsculas ni tildes). */
function validateKeywords(keywords) {
  const isList =
    Array.isArray(keywords) && keywords.every((item) => typeof item === 'string' && !isBlank(item));
  if (!isList) return { code: 'invalid_format', params: { format: 'keywords' } };
  const normalized = keywords.map(normalizeText);
  return new Set(normalized).size === normalized.length
    ? null
    : { code: 'duplicate_value', params: {} };
}

/** RF-026 CA1: indicador booleano, fechas YYYY-MM-DD y fin no anterior al inicio. */
function validateEcommerce(ecommerce) {
  if (typeof ecommerce !== 'object' || Array.isArray(ecommerce)) {
    return [{ field: 'ecommerce', code: 'invalid_format', params: { format: 'object' } }];
  }
  const { isOpen, startDate, endDate } = ecommerce;
  const errors = Object.keys(ecommerce)
    .filter((key) => !ECOMMERCE_FIELDS.includes(key))
    .map((key) => ({ field: `ecommerce.${key}`, code: 'unknown_field', params: {} }));
  errors.push(firstError('ecommerce.isOpen', [() => required(isOpen), () => boolean(isOpen)]));
  if (!isBlank(startDate)) errors.push(firstError('ecommerce.startDate', [() => date(startDate)]));
  if (!isBlank(endDate)) errors.push(firstError('ecommerce.endDate', [() => date(endDate)]));
  const isRangeInverted = isValidDate(startDate) && isValidDate(endDate) && endDate < startDate;
  if (isRangeInverted) {
    errors.push({ field: 'ecommerce.endDate', code: 'date_range_invalid', params: {} });
  }
  return errors.filter(Boolean);
}

/** Reglas de formato de cada campo opcional; solo se aplican a valores no vacíos. */
function formatChecks(field, value) {
  if (COURSE_REFERENCE_FIELDS.includes(field)) return [() => reference(value)];
  if (ENUM_FIELDS[field]) return [() => oneOf(value, ENUM_FIELDS[field])];
  if (TEXT_LIMITS[field]) return [() => text(value), () => maxLength(value, TEXT_LIMITS[field])];
  if (COURSE_INTEGER_FIELDS[field]) {
    const { min, max } = COURSE_INTEGER_FIELDS[field];
    return [() => integerInRange(value, min, max)];
  }
  if (COURSE_TEXT_FIELDS.includes(field)) return [() => text(value)];
  if (field === 'belongsToProgram') return [() => boolean(value)];
  if (field === 'keywords') return [() => validateKeywords(value)];
  return [];
}

function validateIdentity({ code, codeRequested, name }, partial) {
  const errors = [];
  if (codeRequested !== undefined && codeRequested !== null) {
    errors.push(firstError('codeRequested', [() => boolean(codeRequested)]));
  }
  // RN-07: el código es obligatorio salvo que se solicite a Desarrollo Curricular.
  const isCodeRequired = !partial && codeRequested !== true;
  if (isCodeRequired || !isBlank(code)) {
    errors.push(
      firstError('code', [
        () => required(code),
        () => matchesFormat(code, COURSE_CODE_PATTERN, 'course_code'),
      ]),
    );
  }
  if (!partial || name !== undefined) {
    errors.push(
      firstError('name', [
        () => required(name),
        () => text(name),
        () => minLength(name, COURSE_NAME_LIMITS.min),
        () => maxLength(name.trim(), COURSE_NAME_LIMITS.max),
      ]),
    );
  }
  return errors;
}

/**
 * Valida formatos y límites de lo que venga, sin exigir los obligatorios del envío (RF-019 CA1).
 * Completo (por defecto) exige nombre y código o `codeRequested` (RN-07); parcial solo revisa lo presente.
 * Los límites de texto no recortan: devuelven max_length con la longitud real (RF-022 CA2).
 * @param {object} input Campos del curso con la forma de la API (ids y fechas como cadenas).
 * @param {{ partial?: boolean }} [options]
 * @returns {{ field: string, code: string, params: object }[]}
 */
export function validateCourseDraft(input, { partial = false } = {}) {
  const errors = validateIdentity(input, partial);
  for (const field of COURSE_EDITABLE_FIELDS) {
    // Las palabras clave se revisan aunque vengan vacías: solo una lista (o null) es válida.
    const isPresent =
      field === 'keywords' ? (input[field] ?? null) !== null : !isBlank(input[field]);
    if (isPresent) errors.push(firstError(field, formatChecks(field, input[field])));
  }
  if (input.ecommerce !== undefined && input.ecommerce !== null) {
    errors.push(...validateEcommerce(input.ecommerce));
  }
  return errors.filter(Boolean);
}

function validateConditionals(course, certificationIsNone) {
  const ecommerce = course.ecommerce ?? {};
  const conditional = [
    // RF-025 CA3: el nombre del programa se exige solo si pertenece a un programa.
    course.belongsToProgram === true && ['programName', course.programName],
    // RN-25: con certificación distinta de "No tiene", la casa certificadora es obligatoria.
    !isBlank(course.certificationId) &&
      !certificationIsNone && ['certifyingBodyId', course.certifyingBodyId],
    ['ecommerce.isOpen', ecommerce.isOpen],
    // RF-026 CA1: con e-commerce abierto se exigen las dos fechas.
    ecommerce.isOpen === true && ['ecommerce.startDate', ecommerce.startDate],
    ecommerce.isOpen === true && ['ecommerce.endDate', ecommerce.endDate],
  ];
  return conditional
    .filter(Boolean)
    .map(([field, value]) => firstError(field, [() => required(value)]));
}

/**
 * Valida el curso completo para "Listo para enviar": obligatorios, condicionales, formatos y límites
 * (RF-030 CA1, RN-08). Devuelve un error por campo, con todos los faltantes a la vez (RF-030 CA2).
 * @param {object} course Curso con la forma de la API.
 * @param {{ certificationIsNone?: boolean }} [options] true si la certificación elegida es "No tiene".
 * @returns {{ field: string, code: string, params: object }[]}
 */
export function validateCourseForSubmission(course, { certificationIsNone = false } = {}) {
  const errors = [
    ...REQUIRED_FOR_SUBMISSION.map((field) => firstError(field, [() => required(course[field])])),
    ...validateConditionals(course, certificationIsNone),
    ...validateCourseDraft(course),
  ].filter(Boolean);
  const seen = new Set();
  return errors.filter(({ field }) => !seen.has(field) && seen.add(field));
}
