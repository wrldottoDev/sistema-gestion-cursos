// Llamadas HTTP del flujo de revisión (RF-031 a RF-033, JS-08): no tocan el DOM.
import { apiGet, apiPatch, apiPost, toQuery } from '../../core/api-client.js';

const coursePath = (courseId) => `/courses/${encodeURIComponent(courseId)}`;

/** RF-031 CA1: el servidor fija el orden por fecha de envío ascendente. */
export const listReviewInbox = (params, options) =>
  apiGet(`/review-inbox${toQuery(params)}`, options);
/** RF-032 CA1-CA2: el mismo código lo valida; uno distinto lo corrige. */
export const setCourseCode = (courseId, code) => apiPatch(`${coursePath(courseId)}/code`, { code });
/** RF-032 CA3: devuelve una propuesta { code } que no se guarda hasta confirmarla con setCourseCode. */
export const generateCourseCode = (courseId) => apiPost(`${coursePath(courseId)}/code/generate`);
/** RF-033: exige código validado (RN-10). */
export const approveCourse = (courseId) => apiPost(`${coursePath(courseId)}/approve`);
