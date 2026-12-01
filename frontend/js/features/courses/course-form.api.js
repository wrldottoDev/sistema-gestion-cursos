// Llamadas HTTP del formulario de curso (RF-018 a RF-030, JS-08): no tocan el DOM.
import { apiDelete, apiGet, apiPatch, apiPost, apiUpload, apiUrl } from '../../core/api-client.js';

const CATALOG_OPTIONS_LIMIT = 100; // máximo de pageSize de la API (10 §5)

const coursePath = (courseId) => `/courses/${encodeURIComponent(courseId)}`;
const attachmentPath = (courseId, attachmentId) =>
  `${coursePath(courseId)}/attachments/${encodeURIComponent(attachmentId)}`;

/** RF-018: crea el borrador; la escuela la asigna el servidor según el Director. */
export const createCourse = (course) => apiPost('/courses', course);
export const getCourse = (courseId, options) => apiGet(coursePath(courseId), options);
/** RF-019: guarda solo los campos enviados; `null` vacía un campo. */
export const updateCourse = (courseId, changes) => apiPatch(coursePath(courseId), changes);
/** RF-030: 422 `validation_failed` con todos los faltantes o 200 con el curso en desarrollo. */
export const submitCourse = (courseId) => apiPost(`${coursePath(courseId)}/submit`);

/**
 * Elementos vigentes de un catálogo administrable (RF-020 CA1).
 * ponytail: una sola página de 100 elementos; paginar el selector si un catálogo supera ese número.
 * @returns {Promise<{ id: string, name: string, code?: string, systemKey?: string | null }[]>}
 */
export async function listCatalogItems(catalogKey) {
  const { data } = await apiGet(
    `/catalogs/${encodeURIComponent(catalogKey)}?pageSize=${CATALOG_OPTIONS_LIMIT}`,
  );
  return data;
}

/**
 * Valores de un catálogo fijo en el orden de la ERS (RF-014).
 * @returns {Promise<{ id: string, value: string }[]>}
 */
export async function listFixedValues(catalogKey) {
  const { data } = await apiGet(`/catalogs/${encodeURIComponent(catalogKey)}`);
  return data;
}

/** RF-027: el campo multipart se llama `file`. */
export function uploadAttachment(courseId, file) {
  const formData = new FormData();
  formData.append('file', file);
  return apiUpload(`${coursePath(courseId)}/attachments`, formData);
}
export const deleteAttachment = (courseId, attachmentId) =>
  apiDelete(attachmentPath(courseId, attachmentId));
export const attachmentUrl = (courseId, attachmentId) =>
  apiUrl(attachmentPath(courseId, attachmentId));

/**
 * RF-028, RF-029: propuesta de Gemini para un campo del curso guardado.
 * @param {'learningMethodology' | 'longDescription' | 'shortDescription' | 'metaDescription'} field
 * @returns {Promise<{ data: { field: string, suggestion: string, length: number, limit: number | null } }>}
 */
export const requestSuggestion = (field, courseId, options) =>
  apiPost('/ai/suggestions', { field, courseId }, options);
