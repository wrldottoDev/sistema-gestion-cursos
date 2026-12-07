// Llamadas HTTP de catálogos e importación CSV (RF-010 a RF-017, JS-08): no tocan el DOM.
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload, toQuery } from '../../core/api-client.js';

const SCHOOL_OPTIONS_LIMIT = 100; // máximo de pageSize de la API (10 §5)

const catalogPath = (catalogKey) => `/catalogs/${encodeURIComponent(catalogKey)}`;
const itemPath = (catalogKey, itemId) => `${catalogPath(catalogKey)}/${encodeURIComponent(itemId)}`;

/** @param {{ q?: string, schoolId?: string, page: number, pageSize: number, sort: string }} params */
export const listCatalogItems = (catalogKey, params, options) =>
  apiGet(`${catalogPath(catalogKey)}${toQuery(params)}`, options);
export const createCatalogItem = (catalogKey, item) => apiPost(catalogPath(catalogKey), item);
export const updateCatalogItem = (catalogKey, itemId, changes) =>
  apiPatch(itemPath(catalogKey, itemId), changes);
export const deleteCatalogItem = (catalogKey, itemId) => apiDelete(itemPath(catalogKey, itemId));

/**
 * Valores de un catálogo fijo, en el orden de la ERS (RF-014).
 * @returns {Promise<{ id: string, value: string }[]>}
 */
export async function listFixedValues(catalogKey, options) {
  const { data } = await apiGet(catalogPath(catalogKey), options);
  return data;
}

/**
 * Escuelas para el selector y el filtro de Carreras (RF-011 CA3, RF-016 CA2).
 * ponytail: una sola página de 100 escuelas; si la universidad supera ese número, paginar el selector.
 * @returns {Promise<{ id: string, code: string, name: string }[]>}
 */
export async function listSchoolOptions(options) {
  const query = toQuery({ pageSize: SCHOOL_OPTIONS_LIMIT, sort: 'name' });
  const { data } = await apiGet(`${catalogPath('schools')}${query}`, options);
  return data;
}

/** Total de elementos de un catálogo: `meta.total` en los administrables, largo de la lista en los fijos. */
export async function countCatalogItems(catalogKey, options) {
  const { data, meta } = await apiGet(`${catalogPath(catalogKey)}?pageSize=1`, options);
  return meta?.total ?? data.length;
}

/** RF-017: envía el archivo en el campo multipart `file`; responde { imported, duplicates }. */
export async function importCatalogCsv(catalogKey, file) {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await apiUpload(`${catalogPath(catalogKey)}/imports`, formData);
  return data;
}
