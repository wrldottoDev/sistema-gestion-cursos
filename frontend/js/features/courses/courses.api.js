// Llamadas HTTP de consulta y cambio de estado de cursos (RF-034, RF-035, RF-039 a RF-041, JS-08): no tocan el DOM.
import { apiGet, apiPost, apiUrl, toQuery } from '../../core/api-client.js';

const coursePath = (courseId) => `/courses/${encodeURIComponent(courseId)}`;

/** @param {{ q?: string, schoolId?: string, status?: string, page: number, pageSize: number, sort?: string }} params */
export const listCourses = (params, options) => apiGet(`/courses${toQuery(params)}`, options);
export const getCourse = (courseId, options) => apiGet(coursePath(courseId), options);
/** RF-034: Aprobado → En producción. */
export const moveCourseToProduction = (courseId) =>
  apiPost(`${coursePath(courseId)}/move-to-production`);
/** RF-035, RN-12: eliminación lógica; no existe DELETE sobre cursos. */
export const deactivateCourse = (courseId) => apiPost(`${coursePath(courseId)}/deactivate`);
/** URL de descarga de un adjunto; el servidor responde con Content-Disposition: attachment. */
export const attachmentUrl = (courseId, attachmentId) =>
  apiUrl(`${coursePath(courseId)}/attachments/${encodeURIComponent(attachmentId)}`);
