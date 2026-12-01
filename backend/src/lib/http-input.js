// Conversión y lista blanca de la entrada HTTP para los controladores (NODE-05, API-13 a API-15, DB-09).
import { ObjectId } from 'mongodb';
import { AppError, validationError } from './errors.js';

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;

export function isObjectIdString(value) {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

/** Identificador de ruta: uno mal formado responde 404 igual que uno inexistente (DB-09). */
export function parseObjectId(value) {
  if (!isObjectIdString(value)) throw new AppError(404, 'not_found');
  return new ObjectId(value);
}

/** Identificador opcional de query: ausente devuelve undefined; mal formado responde 400. */
export function parseOptionalObjectId(value, name) {
  if (value === undefined || value === '') return undefined;
  if (!isObjectIdString(value)) {
    throw new AppError(400, 'invalid_parameter', {
      errors: [{ field: name, code: 'invalid_format' }],
    });
  }
  return new ObjectId(value);
}

/** Valor opcional de query restringido a una lista cerrada; otro valor responde 400. */
export function parseOptionalEnum(value, allowed, name) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new AppError(400, 'invalid_parameter', {
      errors: [{ field: name, code: 'invalid_option', params: { allowed } }],
    });
  }
  return value;
}

function parsePositiveInteger(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new AppError(400, 'invalid_parameter', {
      errors: [{ field: name, code: 'not_integer' }],
    });
  }
  return number;
}

function parseSort(value, sortable, defaultSort) {
  const text = typeof value === 'string' && value !== '' ? value : defaultSort;
  const sort = {};
  for (const part of text.split(',')) {
    const field = part.startsWith('-') ? part.slice(1) : part;
    if (!sortable.includes(field)) {
      throw new AppError(400, 'invalid_parameter', {
        errors: [{ field: 'sort', code: 'invalid_option', params: { allowed: sortable } }],
      });
    }
    sort[field] = part.startsWith('-') ? -1 : 1;
  }
  // Desempate estable: sin él, skip/limit sobre valores repetidos repite u omite filas entre páginas.
  return { ...sort, _id: sort._id ?? 1 };
}

/**
 * Lee page, pageSize, sort y q de la query con sus listas blancas (API-14, API-15, API-23).
 * @param {object} query req.query
 * @param {{ sortable: string[], defaultSort: string }} options
 * @returns {{ page: number, pageSize: number, sort: Record<string, 1 | -1>, q: string }}
 */
export function parseListQuery(query, { sortable, defaultSort }) {
  const pageSize = parsePositiveInteger(query.pageSize, DEFAULT_PAGE_SIZE, 'pageSize');
  if (pageSize > MAX_PAGE_SIZE) {
    throw new AppError(400, 'invalid_parameter', {
      errors: [{ field: 'pageSize', code: 'out_of_range', params: { min: 1, max: MAX_PAGE_SIZE } }],
    });
  }
  return {
    page: parsePositiveInteger(query.page, 1, 'page'),
    pageSize,
    sort: parseSort(query.sort, sortable, defaultSort),
    q: typeof query.q === 'string' ? query.q : '',
  };
}

/** Construye el bloque meta de una colección paginada (API-06). */
export function buildMeta({ page, pageSize }, total) {
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

/**
 * Copia solo los campos permitidos del cuerpo. Un campo de sistema produce read_only_field y uno
 * desconocido unknown_field, ambos con 422 (API-13, SEC-04). Nunca devuelve el objeto del cliente.
 * @param {unknown} body req.body
 * @param {string[]} allowed Lista blanca del endpoint.
 * @param {string[]} [readOnly] Campos de sistema conocidos.
 */
export function pickAllowed(body, allowed, readOnly = []) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'malformed_json');
  }
  const errors = Object.keys(body)
    .filter((field) => !allowed.includes(field))
    .map((field) => ({
      field,
      code: readOnly.includes(field) ? 'read_only_field' : 'unknown_field',
    }));
  if (errors.length > 0) throw validationError(errors);

  const picked = {};
  for (const field of allowed) {
    if (Object.hasOwn(body, field)) picked[field] = body[field];
  }
  return picked;
}
