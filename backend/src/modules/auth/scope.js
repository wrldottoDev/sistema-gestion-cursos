// Alcance por escuela derivado del usuario autenticado, nunca de la petición (AUTH-12, RN-06).
import { ROLES } from '../../../../shared/domain/constants.js';

/**
 * Filtro de MongoDB que limita los cursos visibles para el actor.
 * @param {{ role: string, schoolId: import('mongodb').ObjectId | null }} actor
 * @returns {{ schoolId?: import('mongodb').ObjectId }} {} para roles globales.
 */
export function courseScopeFilter(actor) {
  return actor.role === ROLES.SCHOOL_DIRECTOR ? { schoolId: actor.schoolId } : {};
}
