// Flujo de aprobación del curso (RF-030, RF-032 a RF-035, RN-08 a RN-12). Cada transición es atómica
// con filtro de estado (RNF-025) y los avisos se envían después de confirmar el cambio (NODE-14).
import { AppError, assertValid } from '../../lib/errors.js';
import { COURSE_STATUS } from '../../../../shared/domain/constants.js';
import {
  COURSE_CODE_PATTERN,
  validateCourseForSubmission,
} from '../../../../shared/validation/course-rules.js';
import { firstError, matchesFormat, required } from '../../../../shared/validation/rules.js';
import { toRuleInput } from './course-mapping.js';
import { buildSearchText } from './courses.service.js';

const { DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION, INACTIVE } = COURSE_STATUS;
const FIRST_CODE_NUMBER = 101; // PV-08: la propuesta de código empieza en 101

function invalidTransition() {
  return new AppError(409, 'invalid_transition');
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./courses.repository.js').createCoursesRepository>} deps.coursesRepository
 * @param {ReturnType<import('./course-access.js').createCourseAccess>} deps.access
 * @param {{ findSchoolById: Function, isNoneCertification: Function }} deps.catalogs Servicio de catálogos.
 * @param {{ courseSubmitted: Function, courseApproved: Function }} deps.notifications
 * @param {{ error: Function }} deps.logger
 * @param {() => Date} [deps.clock]
 */
export function createCourseWorkflowService({
  coursesRepository,
  access,
  catalogs,
  notifications,
  logger,
  clock = () => new Date(),
}) {
  /** Lanza el aviso sin esperarlo: un fallo se registra y no cambia la respuesta (RF-036 CA2, RNF-024). */
  function notify(event, course) {
    Promise.resolve()
      .then(() => catalogs.findSchoolById(course.schoolId))
      .then((school) => notifications[event]({ course, schoolName: school?.name ?? '' }))
      .catch((error) =>
        logger.error('notification_failed', { event, courseId: course._id.toString(), error }),
      );
  }

  async function findInReview(courseId, actor) {
    const course = await access.findVisible(courseId, actor);
    if (course.status !== IN_DEVELOPMENT) throw invalidTransition();
    return course;
  }

  async function applyTransition(courseId, transition) {
    const updated = await coursesRepository.transition(courseId, { at: clock(), ...transition });
    if (!updated) throw invalidTransition(); // otro usuario cambió el estado (API-22)
    return updated;
  }

  return {
    /** RF-030: valida el curso completo y lo pasa de Borrador a En desarrollo (RN-08, RN-09). */
    async submit(courseId, actor) {
      const course = await access.findVisible(courseId, actor);
      if (course.status !== DRAFT) throw invalidTransition();
      const certificationIsNone = course.certificationId
        ? await catalogs.isNoneCertification(course.certificationId)
        : false;
      assertValid(validateCourseForSubmission(toRuleInput(course), { certificationIsNone }));
      const now = clock();
      const submitted = await applyTransition(courseId, {
        from: DRAFT,
        to: IN_DEVELOPMENT,
        by: actor.id,
        at: now,
        set: { submittedAt: now },
        // Solo se envía lo que se validó: si el borrador cambió entretanto, el envío se rechaza.
        extraFilter: { ...access.scopeOf(actor), updatedAt: course.updatedAt },
      });
      notify('courseSubmitted', submitted);
      return access.withAuthorName(submitted);
    },

    /**
     * RF-032 CA1-CA2: el mismo código lo valida; uno distinto lo corrige y registra quién y cuándo.
     * Desarrollo Curricular es la autoridad final del código (RN-10).
     */
    async setCode(courseId, { code }, actor) {
      assertValid(
        [
          firstError('code', [
            () => required(code),
            () => matchesFormat(code, COURSE_CODE_PATTERN, 'course_code'),
          ]),
        ].filter(Boolean),
      );
      const course = await findInReview(courseId, actor);
      const now = clock();
      const isCorrection = code !== course.code;
      if (isCorrection && (await coursesRepository.findOtherByCode(code, courseId))) {
        throw new AppError(409, 'duplicate_value', {
          errors: [{ field: 'code', code: 'duplicate_value' }],
        });
      }
      const updated = await coursesRepository.update(
        // El código leído forma parte del filtro: dos correcciones simultáneas no se pisan.
        { _id: courseId, status: IN_DEVELOPMENT, code: course.code ?? { $exists: false } },
        {
          set: {
            code,
            codeValidated: true,
            searchText: buildSearchText({ code, name: course.name }),
            updatedAt: now,
          },
          ...(isCorrection && {
            push: { codeHistory: { from: course.code ?? null, to: code, by: actor.id, at: now } },
          }),
        },
      );
      if (!updated) throw invalidTransition();
      return access.withAuthorName(updated);
    },

    /**
     * RF-032 CA3: propone el siguiente código libre con el prefijo de la escuela, sin persistirlo;
     * se confirma con setCode y el índice único resuelve las carreras (PV-08).
     */
    async generateCode(courseId, actor) {
      const course = await findInReview(courseId, actor);
      const school = await catalogs.findSchoolById(course.schoolId);
      if (!school) throw new AppError(404, 'not_found');
      const last = await coursesRepository.findHighestCodeNumber(school.code);
      // ponytail: pasado el 9999 la propuesta deja de cumplir el formato; ampliar el patrón si ocurre.
      return { code: `${school.code}-${last === null ? FIRST_CODE_NUMBER : last + 1}` };
    },

    /** RF-033: aprueba un curso En desarrollo con código validado (RN-10) y avisa (RF-038). */
    async approve(courseId, actor) {
      const course = await findInReview(courseId, actor);
      if (!course.codeValidated) throw new AppError(409, 'code_not_validated');
      const now = clock();
      const approved = await applyTransition(courseId, {
        from: IN_DEVELOPMENT,
        to: APPROVED,
        by: actor.id,
        at: now,
        set: { approvedAt: now, approvedBy: actor.id },
        extraFilter: { codeValidated: true },
      });
      notify('courseApproved', approved);
      return access.withAuthorName(approved);
    },

    /** RF-034: pasa un curso Aprobado a En producción (RN-11). */
    async moveToProduction(courseId, actor) {
      const course = await access.findVisible(courseId, actor);
      if (course.status !== APPROVED) throw invalidTransition();
      const now = clock();
      const updated = await applyTransition(courseId, {
        from: APPROVED,
        to: IN_PRODUCTION,
        by: actor.id,
        at: now,
        set: { productionAt: now },
      });
      return access.withAuthorName(updated);
    },

    /** RF-035, RN-12: eliminación lógica; el curso pasa a Inactivo y se conserva con su historial. */
    async deactivate(courseId, actor) {
      const course = await access.findVisible(courseId, actor);
      if (course.status === INACTIVE) throw invalidTransition();
      const now = clock();
      const updated = await applyTransition(courseId, {
        from: course.status, // concurrencia optimista sobre el estado leído
        to: INACTIVE,
        by: actor.id,
        at: now,
        set: { deactivatedAt: now, deactivatedBy: actor.id },
      });
      return access.withAuthorName(updated);
    },
  };
}
