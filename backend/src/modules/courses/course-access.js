// Acceso común a un curso: alcance por escuela calculado del usuario autenticado (RN-06, AUTH-12, API-12).
import { AppError } from '../../lib/errors.js';
import { courseScopeFilter } from '../auth/scope.js';

/**
 * @param {object} deps
 * @param {ReturnType<import('./courses.repository.js').createCoursesRepository>} deps.coursesRepository
 * @param {{ findFullNamesByIds: (ids: object[]) => Promise<Map<string, string>> }} deps.usersService
 */
export function createCourseAccess({ coursesRepository, usersService }) {
  return {
    /** Filtro de alcance del actor para las escrituras condicionadas. */
    scopeOf: (actor) => courseScopeFilter(actor),

    /** Devuelve el curso si el actor puede verlo; fuera de alcance responde 404 como si no existiera. */
    async findVisible(courseId, actor) {
      const course = await coursesRepository.findOne({
        _id: courseId,
        ...courseScopeFilter(actor),
      });
      if (!course) throw new AppError(404, 'not_found');
      return course;
    },

    /** PV-26: agrega el nombre completo del autor y ningún otro dato personal (RNF-014). */
    async withAuthorName(course) {
      const names = await usersService.findFullNamesByIds([course.createdBy]);
      return { ...course, createdByName: names.get(course.createdBy.toString()) ?? null };
    },
  };
}
