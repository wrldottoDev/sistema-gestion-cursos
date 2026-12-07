// Configuración de cada catálogo en el frontend: columnas del listado, campos del formulario y página
// (RF-010 a RF-017). Las claves son las de la API (10 §7.1); las reglas viven en shared/validation.

const pagePath = (catalogKey) => `/pages/catalog-${catalogKey}.html`;

/**
 * @param {string} catalogKey Clave kebab de la API.
 * @param {string} i18nKey Nombre del catálogo bajo `catalogs.items` en los diccionarios.
 * @param {{ columns: string[], fields: string[], autoCode?: boolean, csvHeaders?: Record<string, string> }} options
 *   columns: columnas del listado, en orden. fields: campos editables que se envían a la API.
 *   autoCode: el código lo genera el servidor (RF-012 CA1). csvHeaders: campo → encabezado del CSV (RF-017 CA1).
 */
function manageable(catalogKey, i18nKey, { columns, fields, autoCode = false, csvHeaders = null }) {
  return Object.freeze({
    catalogKey,
    labels: `catalogs.items.${i18nKey}`,
    pagePath: pagePath(catalogKey),
    columns: Object.freeze(columns),
    fields: Object.freeze(fields),
    autoCode,
    hasSchool: fields.includes('schoolId'),
    csvHeaders: csvHeaders && Object.freeze(csvHeaders),
  });
}

/** @param {string} domainPrefix Prefijo de las etiquetas traducidas de cada valor (RF-044 CA4). */
function fixed(catalogKey, i18nKey, domainPrefix) {
  return Object.freeze({
    catalogKey,
    labels: `catalogs.items.${i18nKey}`,
    pagePath: pagePath(catalogKey),
    domainPrefix,
  });
}

const NAME_DESCRIPTION_HEADERS = { name: 'nombre', description: 'descripcion' };

/** Catálogos administrables por el Administrador (RN-05). */
export const CATALOGS = Object.freeze({
  // RF-011 CA1; el Director vive en el usuario (PV-07), por eso no es campo de la escuela.
  schools: manageable('schools', 'schools', {
    columns: ['code', 'name'],
    fields: ['code', 'name'],
  }),
  'degree-programs': manageable('degree-programs', 'degreePrograms', {
    columns: ['code', 'name', 'school'],
    fields: ['code', 'name', 'schoolId'],
  }),
  'sfia-areas': manageable('sfia-areas', 'sfiaAreas', {
    columns: ['code', 'name', 'description'],
    fields: ['name', 'description'],
    autoCode: true,
    csvHeaders: NAME_DESCRIPTION_HEADERS,
  }),
  topics: manageable('topics', 'topics', {
    columns: ['code', 'name', 'description'],
    fields: ['name', 'description'],
    autoCode: true,
    csvHeaders: NAME_DESCRIPTION_HEADERS,
  }),
  'learning-methodologies': manageable('learning-methodologies', 'learningMethodologies', {
    columns: ['code', 'name', 'description'],
    fields: ['code', 'name', 'description'],
  }),
  'certifying-bodies': manageable('certifying-bodies', 'certifyingBodies', {
    columns: ['code', 'name'],
    fields: ['code', 'name'],
    csvHeaders: { code: 'codigo', name: 'nombre' },
  }),
  certifications: manageable('certifications', 'certifications', {
    columns: ['name', 'description'],
    fields: ['name', 'description'],
  }),
});

/** Catálogos fijos de solo lectura (RF-012 CA3, RF-014, RN-27). */
export const FIXED_CATALOGS = Object.freeze({
  'course-statuses': fixed('course-statuses', 'courseStatuses', 'domain.courseStatus'),
  'complexity-levels': fixed('complexity-levels', 'complexityLevels', 'domain.complexityLevel'),
  modalities: fixed('modalities', 'modalities', 'domain.modality'),
  currencies: fixed('currencies', 'currencies', 'domain.currency'),
});

/** Claves de todos los catálogos, para los contadores del índice y de la navegación interna. */
export const ALL_CATALOG_KEYS = Object.freeze([
  ...Object.keys(CATALOGS),
  ...Object.keys(FIXED_CATALOGS),
]);
