// Cliente HTTP del frontend: única puerta a la API del mismo origen (JS-15). Ninguna vista usa fetch.
const API_BASE = '/api/v1';
/** Evento en window tras cada respuesta con sesión: el servidor renovó la inactividad (AUTH-08). */
export const API_ACTIVITY_EVENT = 'sgc:api-activity';

/** Respuesta HTTP no exitosa con el Problem Details del servidor. */
export class ApiError extends Error {
  constructor(status, problem) {
    super(problem?.detail ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = problem?.code ?? 'unknown_error';
    this.errors = problem?.errors ?? [];
  }
}

/** Fallo de red: la petición no llegó al servidor o no hubo respuesta. */
export class NetworkError extends Error {
  constructor(options) {
    super('Network request failed', options);
    this.name = 'NetworkError';
  }
}

function announceActivity(response) {
  if (response.status !== 401) window.dispatchEvent(new Event(API_ACTIVITY_EVENT));
}

/**
 * Ejecuta una petición contra la API. La cookie de sesión viaja sola por ser el mismo origen.
 * @param {string} path Ruta relativa a /api/v1 (por ejemplo, '/courses?page=1').
 * @param {{ method?: string, body?: unknown, formData?: FormData, signal?: AbortSignal }} [options]
 * @returns {Promise<any>} Cuerpo JSON de la respuesta, o null si es 204.
 */
export async function request(path, { method = 'GET', body, formData, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      signal,
      // Con FormData el navegador pone el Content-Type multipart con su boundary.
      body: formData ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error; // cancelación intencional
    throw new NetworkError({ cause: error });
  }

  announceActivity(response);
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new ApiError(response.status, problem);
  }
  return response.status === 204 ? null : response.json();
}

export const apiGet = (path, options) => request(path, options);
export const apiPost = (path, body, options) => request(path, { ...options, method: 'POST', body });
export const apiPatch = (path, body, options) =>
  request(path, { ...options, method: 'PATCH', body });
export const apiDelete = (path, options) => request(path, { ...options, method: 'DELETE' });
/** Envía un archivo como multipart/form-data (POST por defecto; PUT para reemplazar). */
export const apiUpload = (path, formData, { method = 'POST', ...options } = {}) =>
  request(path, { ...options, method, formData });

/**
 * Arma la cadena de consulta omitiendo valores vacíos.
 * @param {Record<string, string | number | undefined | null>} params
 * @returns {string} '' o '?a=1&b=2'
 */
export function toQuery(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

/** URL absoluta de un recurso binario de la API (fotos y adjuntos) para usar en src o href. */
export function apiUrl(path) {
  return `${API_BASE}${path}`;
}
