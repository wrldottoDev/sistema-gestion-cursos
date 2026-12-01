// Nombres de catálogos para mostrar cursos (RF-039 CA3, RF-040): cada catálogo se pide una vez y queda en memoria.
import { apiGet } from '../../core/api-client.js';
import { t } from '../../core/i18n.js';

export const COURSE_CATALOG_KEYS = Object.freeze([
  'schools',
  'topics',
  'sfia-areas',
  'learning-methodologies',
  'certifications',
  'certifying-bodies',
]);
const NONE_SYSTEM_KEY = 'none'; // elemento de sistema "No tiene" de certificaciones (RN-25)
const cache = new Map();

/**
 * Elementos de un catálogo indexados por id.
 * @param {string} key Clave del catálogo en la API (por ejemplo, 'schools').
 * @returns {Promise<Map<string, { id: string, name: string, systemKey?: string | null }>>}
 */
export function loadCatalog(key) {
  if (!cache.has(key)) {
    // ponytail: una sola página de 100 elementos (máximo de la API); paginar si un catálogo crece más.
    const request = apiGet(`/catalogs/${key}?pageSize=100`).then(
      ({ data }) => new Map(data.map((item) => [item.id, item])),
    );
    request.catch(() => cache.delete(key)); // un fallo no se guarda: el siguiente intento vuelve a pedirlo
    cache.set(key, request);
  }
  return cache.get(key);
}

/** Carga varios catálogos a la vez: { schools: Map, topics: Map, ... }. */
export async function loadCatalogs(keys = COURSE_CATALOG_KEYS) {
  const catalogs = await Promise.all(keys.map(loadCatalog));
  return Object.fromEntries(keys.map((key, index) => [key, catalogs[index]]));
}

/** Nombre del elemento; "No tiene" se traduce (I18N) y un id desconocido devuelve ''. */
export function catalogItemName(catalog, id) {
  const item = catalog?.get(id);
  if (!item) return '';
  return item.systemKey === NONE_SYSTEM_KEY ? t('domain.certification.none') : item.name;
}
