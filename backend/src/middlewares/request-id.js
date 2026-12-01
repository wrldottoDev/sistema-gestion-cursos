// Identificador de correlación por petición: cabecera X-Request-Id y campo requestId en los logs (NODE-19).
import { randomUUID } from 'node:crypto';

export function requestId(req, res, next) {
  req.id = randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}
