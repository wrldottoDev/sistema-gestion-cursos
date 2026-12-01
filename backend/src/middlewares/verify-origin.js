// Defensa CSRF para métodos no seguros: Origin del mismo sitio y tipo de contenido permitido (SEC-09).
import { AppError } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function verifyOrigin(env) {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.get('Origin') !== env.appBaseUrl) throw new AppError(403, 'origin_not_allowed');
    const hasBody = req.get('Content-Length') !== '0' && req.get('Content-Type') !== undefined;
    if (hasBody && !req.is(['application/json', 'multipart/form-data'])) {
      throw new AppError(415, 'unsupported_media_type');
    }
    return next();
  };
}

/** Las respuestas de la API llevan datos personales y de estado: nunca se guardan en caché (API-19). */
export function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}
