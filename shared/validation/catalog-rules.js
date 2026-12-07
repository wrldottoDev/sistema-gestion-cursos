// Reglas puras de los catálogos administrables para navegador y servidor (RF-010 a RF-013, RN-21, JS-21).
// Devuelven { field, code, params } con los códigos estables de 10-REST-API.md §4.4.
import { firstError, isBlank, matchesFormat, maxLength, required } from './rules.js';

// Pendiente de validación: la ERS no fija longitudes máximas para los catálogos; límites técnicos propuestos.
export const CATALOG_LIMITS = Object.freeze({ code: 20, name: 120, description: 500 });

/** Tamaño máximo del archivo CSV de importación (PV-23). */
export const CSV_MAX_BYTES = 1024 * 1024;

// 11 §7.1: el código de escuela es el prefijo de los códigos de curso (2 a 5 letras mayúsculas).
const SCHOOL_CODE_PATTERN = /^[A-Z]{2,5}$/;

const code = (value) => [() => required(value), () => maxLength(value, CATALOG_LIMITS.code)];
const schoolCode = (value) => [
  () => required(value),
  () => matchesFormat(value, SCHOOL_CODE_PATTERN, 'school_code'),
];
const name = (value) => [() => required(value), () => maxLength(value, CATALOG_LIMITS.name)];
const optionalDescription = (value) =>
  isBlank(value) ? [] : [() => maxLength(value, CATALOG_LIMITS.description)];
const requiredDescription = (value) => [
  () => required(value),
  () => maxLength(value, CATALOG_LIMITS.description),
];
const reference = (value) => [() => required(value)];

/** Campos editables de cada catálogo (clave kebab de la API) con sus reglas. */
export const CATALOG_FIELD_RULES = Object.freeze({
  schools: { code: schoolCode, name }, // RF-011 CA1; el Director vive en users.schoolId (PV-07)
  'degree-programs': { code, name, schoolId: reference }, // RF-011 CA3
  'sfia-areas': { name, description: optionalDescription }, // RF-012 CA1, RN-21
  topics: { name, description: optionalDescription }, // RF-012 CA1, RN-21
  'learning-methodologies': { code, name, description: requiredDescription }, // RF-012 CA2
  'certifying-bodies': { code, name }, // RF-013 CA1
  certifications: { name, description: optionalDescription }, // RF-013 CA2
});

/**
 * Limpia los campos de texto presentes: trim, código en mayúsculas y descripción vacía como null (DB-23).
 * No muta la entrada; ignora los campos que no pertenecen al catálogo.
 * @param {string} catalogKey
 * @param {Record<string, string | null | undefined>} input
 * @returns {Record<string, string | null>}
 */
export function normalizeCatalogItem(catalogKey, input) {
  const fields = {};
  for (const field of Object.keys(CATALOG_FIELD_RULES[catalogKey])) {
    const value = input[field];
    if (value === undefined) continue;
    const text = String(value ?? '').trim();
    if (field === 'description') fields.description = text === '' ? null : text;
    else fields[field] = field === 'code' ? text.toUpperCase() : text;
  }
  return fields;
}

/**
 * Valida un elemento de catálogo ya normalizado. En modo parcial (edición) solo revisa los campos presentes.
 * @param {string} catalogKey Clave kebab de la API, p. ej. 'sfia-areas'.
 * @param {Record<string, string | null | undefined>} input
 * @param {{ partial?: boolean }} [options]
 * @returns {{ field: string, code: string, params: object }[]}
 */
export function validateCatalogItem(catalogKey, input, { partial = false } = {}) {
  const rules = CATALOG_FIELD_RULES[catalogKey];
  return Object.keys(rules)
    .filter((field) => !partial || input[field] !== undefined)
    .map((field) => firstError(field, rules[field](input[field])))
    .filter(Boolean);
}
