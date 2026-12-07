/**
 * Error esperado de la aplicación. El errorHandler lo convierte en Problem Details (NODE-10).
 * Los códigos válidos están en docs/standards/10-REST-API.md §4.4.
 */
export class AppError extends Error {
  constructor(status, code, { detail, errors, cause } = {}) {
    super(detail ?? code, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

/**
 * Crea el error 422 con la lista de campos inválidos (API-11).
 * @param {{ field: string, code: string, params?: object }[]} errors
 */
export function validationError(errors) {
  return new AppError(422, 'validation_failed', { errors });
}

/** Lanza 422 si la lista de errores de campo no está vacía. */
export function assertValid(errors) {
  if (errors.length > 0) throw validationError(errors);
}
