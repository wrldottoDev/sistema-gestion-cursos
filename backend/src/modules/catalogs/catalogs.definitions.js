// Definición de cada catálogo: clave de la API → colección, campos, código y uso en cursos (RF-010 a RF-017).
// Los catálogos fijos se sirven desde shared/domain/constants.js y no tienen colección (RF-014, RN-27).
import {
  COMPLEXITY_LEVELS,
  COURSE_STATUS,
  CURRENCIES,
  MODALITIES,
} from '../../../../shared/domain/constants.js';
import { CATALOG_FIELD_RULES } from '../../../../shared/validation/catalog-rules.js';
import { AppError } from '../../lib/errors.js';

/** Valor de systemKey del elemento de sistema "No tiene" de certificaciones (RF-013 CA3, RN-25). */
export const NONE_SYSTEM_KEY = 'none';

// RF-017 CA1: encabezados exactos del CSV y el campo del elemento que llena cada columna.
const NAME_DESCRIPTION_COLUMNS = Object.freeze([
  { header: 'nombre', field: 'name', required: true },
  { header: 'descripcion', field: 'description', required: false },
]);
const CODE_NAME_COLUMNS = Object.freeze([
  { header: 'codigo', field: 'code', required: true },
  { header: 'nombre', field: 'name', required: true },
]);

/**
 * @param {string} catalogKey
 * @param {{ collection: string, referenceField: string, autoCode?: boolean, csvColumns?: object[] }} options
 *   referenceField: campo de `courses` que referencia al elemento (03, datos del curso).
 *   autoCode: el código lo genera el servidor con `counters` (RF-012 CA1).
 *   csvColumns: columnas de la carga CSV, o null si el catálogo no admite importación.
 */
function define(catalogKey, { collection, referenceField, autoCode = false, csvColumns = null }) {
  const fields = Object.keys(CATALOG_FIELD_RULES[catalogKey]);
  return Object.freeze({
    catalogKey,
    collection,
    fields, // campos editables por la API
    hasCode: autoCode || fields.includes('code'),
    autoCode,
    referenceField,
    csvColumns,
  });
}

export const CATALOG_DEFINITIONS = Object.freeze({
  schools: define('schools', { collection: 'schools', referenceField: 'schoolId' }),
  // PV-10: la relación curso ↔ carrera está pendiente; el campo se cuenta si el módulo de cursos lo usa.
  'degree-programs': define('degree-programs', {
    collection: 'degreePrograms',
    referenceField: 'degreeProgramId',
  }),
  'sfia-areas': define('sfia-areas', {
    collection: 'sfiaAreas',
    referenceField: 'sfiaAreaId',
    autoCode: true,
    csvColumns: NAME_DESCRIPTION_COLUMNS,
  }),
  topics: define('topics', {
    collection: 'topics',
    referenceField: 'topicId',
    autoCode: true,
    csvColumns: NAME_DESCRIPTION_COLUMNS,
  }),
  'learning-methodologies': define('learning-methodologies', {
    collection: 'learningMethodologies',
    referenceField: 'learningMethodologyId',
  }),
  'certifying-bodies': define('certifying-bodies', {
    collection: 'certifyingBodies',
    referenceField: 'certifyingBodyId',
    csvColumns: CODE_NAME_COLUMNS,
  }),
  certifications: define('certifications', {
    collection: 'certifications',
    referenceField: 'certificationId',
  }),
});

/** Catálogos fijos de solo lectura, en el orden de la ERS (RF-012 CA3, RF-014 CA1 y CA3). */
export const FIXED_CATALOGS = Object.freeze({
  'course-statuses': Object.values(COURSE_STATUS),
  'complexity-levels': COMPLEXITY_LEVELS,
  modalities: MODALITIES,
  currencies: CURRENCIES,
});

/** Valores de un catálogo fijo, o null si la clave no es de un catálogo fijo. */
export function findFixedCatalog(catalogKey) {
  return Object.hasOwn(FIXED_CATALOGS, catalogKey) ? FIXED_CATALOGS[catalogKey] : null;
}

/**
 * Definición de un catálogo administrable. Un catálogo fijo responde 405 y una clave desconocida 404 (10 §7.1).
 * @param {string} catalogKey
 */
export function requireCatalogDefinition(catalogKey) {
  if (Object.hasOwn(CATALOG_DEFINITIONS, catalogKey)) return CATALOG_DEFINITIONS[catalogKey];
  if (findFixedCatalog(catalogKey)) throw new AppError(405, 'method_not_allowed');
  throw new AppError(404, 'not_found');
}
