// Único lugar que responde errores, siempre como Problem Details RFC 9457 (NODE-11, SEC-11).
import { STATUS_CODES } from 'node:http';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export function apiNotFound(_req, _res, next) {
  next(new AppError(404, 'not_found'));
}

function toProblem(error) {
  if (error instanceof AppError) {
    return { status: error.status, code: error.code, detail: error.message, errors: error.errors };
  }
  if (error?.type === 'entity.parse.failed') return { status: 400, code: 'malformed_json' };
  if (error?.type === 'entity.too.large') return { status: 413, code: 'payload_too_large' };
  if (error?.name === 'MulterError') {
    return error.code === 'LIMIT_FILE_SIZE'
      ? { status: 413, code: 'file_too_large' }
      : {
          status: 422,
          code: 'validation_failed',
          errors: [{ field: error.field, code: 'unknown_field' }],
        };
  }
  if (error?.code === 11000) {
    const fields = Object.keys(error.keyPattern ?? {});
    return {
      status: 409,
      code: 'duplicate_value',
      errors: fields.map((field) => ({ field, code: 'duplicate_value' })),
    };
  }
  return { status: 500, code: 'internal_error' };
}

// Express reconoce el manejador de errores por sus cuatro parámetros.
export function errorHandler(error, req, res, _next) {
  const problem = toProblem(error);
  if (problem.status >= 500 && error instanceof AppError) {
    // 5xx previsto (servicio externo caído o sin configurar): no es un fallo del código.
    logger.warn('dependency_error', {
      requestId: req.id,
      code: error.code,
      ...(error.cause && { error: error.cause }),
    });
  } else if (problem.status >= 500) {
    logger.error('unhandled_error', { requestId: req.id, error });
  }
  res
    .status(problem.status)
    .type('application/problem+json')
    .json({
      type: 'about:blank',
      title: STATUS_CODES[problem.status],
      instance: req.originalUrl.split('?')[0],
      requestId: req.id,
      ...problem,
      detail: problem.status >= 500 ? undefined : problem.detail, // nunca detalles internos en 5xx
    });
}
