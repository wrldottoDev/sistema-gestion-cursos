// Llamadas HTTP de usuarios (RF-003 a RF-007, JS-08): no tocan el DOM.
import {
  ApiError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiUpload,
  apiUrl,
  toQuery,
} from '../../core/api-client.js';

const userPath = (userId) => `/users/${encodeURIComponent(userId)}`;

/** @param {{ q?: string, role?: string, page: number, pageSize: number, sort: string }} params */
export const listUsers = (params, options) => apiGet(`/users${toQuery(params)}`, options);
export const getUser = (userId, options) => apiGet(userPath(userId), options);
export const createUser = (user) => apiPost('/users', user);
export const updateUser = (userId, changes) => apiPatch(userPath(userId), changes);
export const deleteUser = (userId) => apiDelete(userPath(userId));

/** RN-20: reemplaza la fotografía; el campo multipart se llama `photo`. */
export function uploadUserPhoto(userId, file) {
  const formData = new FormData();
  formData.append('photo', file);
  return apiUpload(`${userPath(userId)}/photo`, formData, { method: 'PUT' });
}
export const deleteUserPhoto = (userId) => apiDelete(`${userPath(userId)}/photo`);
export const userPhotoUrl = (userId) => apiUrl(`${userPath(userId)}/photo`);

/**
 * Escuelas para el selector y para resolver nombres en el listado.
 * Mientras el módulo de catálogos no esté integrado la ruta responde 404: se devuelve una lista vacía.
 * @returns {Promise<{ id: string, name: string }[]>}
 */
export async function listSchools(options) {
  try {
    const { data } = await apiGet('/catalogs/schools?pageSize=100', options);
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return [];
    throw error;
  }
}
