// Reglas puras de validación para navegador y servidor (JS-21, JS-22).
// Contrato: devuelven null si el valor es válido o { code, params } con un código estable de 10-REST-API.md.

/** Indica si el valor está vacío para efectos de obligatoriedad. */
export function isBlank(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

export function required(value) {
  return isBlank(value) ? { code: 'required', params: {} } : null;
}

/** Cuenta caracteres Unicode, no unidades UTF-16. */
export function countCharacters(value) {
  return Array.from(value ?? '').length;
}

export function minLength(value, min) {
  return countCharacters(String(value ?? '').trim()) < min
    ? { code: 'min_length', params: { min } }
    : null;
}

export function maxLength(value, max) {
  const actual = countCharacters(value);
  return actual > max ? { code: 'max_length', params: { max, actual } } : null;
}

export function integerInRange(value, min, max) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isInteger(number)) {
    return { code: 'not_integer', params: { min, max } };
  }
  return number < min || number > max ? { code: 'out_of_range', params: { min, max } } : null;
}

export function matchesFormat(value, pattern, format) {
  return typeof value === 'string' && pattern.test(value)
    ? null
    : { code: 'invalid_format', params: { format } };
}

export function oneOf(value, allowed) {
  return allowed.includes(value)
    ? null
    : { code: 'invalid_option', params: { allowed: [...allowed] } };
}

/**
 * Ejecuta las reglas en orden y devuelve el primer error como { field, code, params }, o null.
 * @param {string} field
 * @param {(() => ({ code: string, params: object } | null))[]} checks
 */
export function firstError(field, checks) {
  for (const check of checks) {
    const error = check();
    if (error) return { field, ...error };
  }
  return null;
}
