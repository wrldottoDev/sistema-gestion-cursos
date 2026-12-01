// Conversión pura entre el documento guardado y la forma de la API (API-07, API-08): ids y fechas sin hora.
import { ObjectId } from 'mongodb';
import { COURSE_REFERENCE_FIELDS } from '../../../../shared/validation/course-rules.js';

// Las fechas sin hora se guardan como la medianoche de Costa Rica, que no tiene horario de verano (11 §6.9).
const COSTA_RICA_OFFSET = '-06:00';
const COSTA_RICA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' → Date (medianoche de Costa Rica). */
export function fromDateOnly(value) {
  return new Date(`${value}T00:00:00.000${COSTA_RICA_OFFSET}`);
}

/** Date → 'YYYY-MM-DD' en la zona horaria de Costa Rica; null si no hay fecha. */
export function toDateOnly(date) {
  return date ? new Date(date.getTime() - COSTA_RICA_OFFSET_MS).toISOString().slice(0, 10) : null;
}

/** Período de e-commerce con la forma de la API, o null si el curso aún no lo define. */
export function toEcommerceResponse(ecommerce) {
  if (!ecommerce) return null;
  return {
    isOpen: ecommerce.isOpen,
    startDate: toDateOnly(ecommerce.startDate),
    endDate: toDateOnly(ecommerce.endDate),
  };
}

/** Curso guardado → entrada de las reglas de shared/ (ids como cadena, fechas YYYY-MM-DD). */
export function toRuleInput(course) {
  const references = Object.fromEntries(
    COURSE_REFERENCE_FIELDS.map((field) => [field, course[field]?.toString() ?? null]),
  );
  return { ...course, ...references, ecommerce: toEcommerceResponse(course.ecommerce) };
}

export function toObjectId(value) {
  return new ObjectId(value);
}
