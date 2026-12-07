// Reglas de negocio del registro y la consulta de cursos (RF-018 a RF-026, RF-031 CA1, RF-039 a RF-041).
// El flujo de aprobación vive en course-workflow.service.js (ARC-17). No conoce HTTP (ARC-04).
import { AppError, assertValid } from '../../lib/errors.js';
import { COURSE_STATUS } from '../../../../shared/domain/constants.js';
import { normalizeText } from '../../../../shared/text/normalize-text.js';
import {
  COURSE_INTEGER_FIELDS,
  COURSE_REFERENCE_FIELDS,
  validateCourseDraft,
} from '../../../../shared/validation/course-rules.js';
import { isBlank } from '../../../../shared/validation/rules.js';
import { fromDateOnly, toObjectId } from './course-mapping.js';
import { buildCourseFilter } from './courses.repository.js';

/** Catálogo que respalda cada referencia del curso (RF-020, RF-025). */
export const CATALOG_KEY_BY_FIELD = Object.freeze({
  sfiaAreaId: 'sfia-areas',
  topicId: 'topics',
  learningMethodologyId: 'learning-methodologies',
  certificationId: 'certifications',
  certifyingBodyId: 'certifying-bodies',
});
/** Campos por los que otro módulo puede preguntar si un elemento está en uso (DB-12). */
const COUNTABLE_REFERENCES = ['schoolId', ...COURSE_REFERENCE_FIELDS];
const IDENTITY_FIELDS = ['code', 'codeRequested', 'name'];

export function buildSearchText({ code, name }) {
  return normalizeText(`${code ?? ''} ${name}`);
}

function toStoredEcommerce(ecommerce) {
  if (!ecommerce) return null;
  const toDate = (value) => (isBlank(value) ? null : fromDateOnly(value));
  return {
    isOpen: ecommerce.isOpen,
    startDate: toDate(ecommerce.startDate),
    endDate: toDate(ecommerce.endDate),
  };
}

/** Valor que se persiste para un campo ya validado: vacío → null, ids → ObjectId, enteros → int. */
function toStoredValue(field, value) {
  if (field === 'keywords') return (value ?? []).map((keyword) => keyword.trim());
  if (field === 'ecommerce') return toStoredEcommerce(value);
  if (field === 'codeRequested') return value === true;
  if (isBlank(value)) return null;
  if (field === 'name') return value.trim();
  if (COURSE_REFERENCE_FIELDS.includes(field)) return toObjectId(value);
  if (COURSE_INTEGER_FIELDS[field]) return Number(value);
  return value; // los textos se conservan tal como se digitaron (RF-022 CA3)
}

/**
 * Construye campo por campo lo que se guarda (SEC-04). El código vacío se omite: el índice único
 * parcial solo admite cadenas (RN-07).
 * @returns {{ set: object, unset: string[] }}
 */
function buildChanges(input) {
  const entries = Object.entries(input).map(([field, value]) => [
    field,
    toStoredValue(field, value),
  ]);
  const hasNoCode = Object.hasOwn(input, 'code') && isBlank(input.code);
  return {
    set: Object.fromEntries(entries.filter(([field]) => !(field === 'code' && hasNoCode))),
    unset: hasNoCode ? ['code'] : [],
  };
}

function duplicateCode() {
  return new AppError(409, 'duplicate_value', {
    errors: [{ field: 'code', code: 'duplicate_value' }],
  });
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./courses.repository.js').createCoursesRepository>} deps.coursesRepository
 * @param {ReturnType<import('./course-access.js').createCourseAccess>} deps.access
 * @param {{ itemExists: (catalogKey: string, itemId: object) => Promise<boolean> }} deps.catalogs
 *   Servicio de catálogos (ARC-06).
 * @param {() => Date} [deps.clock]
 */
export function createCoursesService({
  coursesRepository,
  access,
  catalogs,
  clock = () => new Date(),
}) {
  /** RF-020 CA1, RF-025 CA1: cada referencia enviada debe existir en su catálogo vigente. */
  async function assertReferencesExist(set) {
    const fields = COURSE_REFERENCE_FIELDS.filter((field) => set[field]);
    const found = await Promise.all(
      fields.map((field) => catalogs.itemExists(CATALOG_KEY_BY_FIELD[field], set[field])),
    );
    assertValid(
      fields
        .filter((_field, index) => !found[index])
        .map((field) => ({ field, code: 'invalid_reference', params: {} })),
    );
  }

  /** RF-018 CA3: la verificación previa da el mensaje por campo; el índice único es la garantía. */
  async function assertCodeIsFree(code, excludeId) {
    if (code && (await coursesRepository.findOtherByCode(code, excludeId))) throw duplicateCode();
  }

  return {
    /** RF-018, RN-07: crea el borrador en la escuela del perfil del Director (RF-009 CA2). */
    async createDraft(input, actor) {
      assertValid(validateCourseDraft(input));
      const { set } = buildChanges(input);
      await assertReferencesExist(set);
      await assertCodeIsFree(set.code);
      const now = clock();
      const course = await coursesRepository.insert({
        ...set,
        schoolId: actor.schoolId,
        codeRequested: set.codeRequested === true,
        codeValidated: false,
        status: COURSE_STATUS.DRAFT,
        keywords: set.keywords ?? [],
        ...(set.metadata && { metadataUpdatedAt: now }), // RF-026 CA2
        attachments: [],
        statusHistory: [{ from: null, to: COURSE_STATUS.DRAFT, by: actor.id, at: now }],
        codeHistory: [],
        searchText: buildSearchText(set),
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      });
      return access.withAuthorName(course);
    },

    /** RF-039, RF-041: listado paginado; el Director solo ve su escuela aunque pida otra (API-16). */
    list({ q, schoolId, status }, pagination, actor) {
      const filter = buildCourseFilter({ q, schoolId, status });
      return coursesRepository.list({ ...filter, ...access.scopeOf(actor) }, pagination);
    },

    /** RF-031 CA1: cursos en revisión de todas las escuelas, del envío más antiguo al más reciente. */
    listReviewInbox({ q, schoolId }, pagination) {
      const filter = buildCourseFilter({ q, schoolId, status: COURSE_STATUS.IN_DEVELOPMENT });
      return coursesRepository.list(filter, { ...pagination, sort: { submittedAt: 1, _id: 1 } });
    },

    /** RF-040: detalle completo de un curso visible para el actor. */
    async getById(courseId, actor) {
      return access.withAuthorName(await access.findVisible(courseId, actor));
    },

    /**
     * RF-019: guarda cambios parciales de un borrador de la escuela del Director, validando solo
     * formatos y límites. `null` vacía un campo opcional (API-20).
     */
    async updateDraft(courseId, input, actor) {
      const existing = await access.findVisible(courseId, actor);
      if (existing.status !== COURSE_STATUS.DRAFT) throw new AppError(409, 'course_not_editable');
      // RN-07 se evalúa sobre el resultado: código, indicador y nombre actuales más los cambios.
      const identity = Object.fromEntries(
        IDENTITY_FIELDS.map((field) => [
          field,
          Object.hasOwn(input, field) ? input[field] : existing[field],
        ]),
      );
      assertValid(validateCourseDraft({ ...input, ...identity }));

      const { set, unset } = buildChanges(input);
      await assertReferencesExist(set);
      if (set.code !== existing.code) await assertCodeIsFree(set.code, courseId);
      const now = clock();
      const metadataChanged =
        Object.hasOwn(set, 'metadata') && set.metadata !== (existing.metadata ?? null);
      const merged = { ...existing, ...set, ...(unset.length > 0 && { code: undefined }) };
      const updated = await coursesRepository.update(
        { _id: courseId, status: COURSE_STATUS.DRAFT, ...access.scopeOf(actor) },
        {
          set: {
            ...set,
            searchText: buildSearchText(merged),
            updatedAt: now,
            ...(metadataChanged && { metadataUpdatedAt: now }), // RF-026 CA2
          },
          unset,
        },
      );
      if (!updated) throw new AppError(409, 'course_not_editable'); // se envió mientras se guardaba
      return access.withAuthorName(updated);
    },

    // Funciones públicas para otros módulos (ARC-06).
    /** RN-29: cursos registrados por un Director; el módulo de usuarios la usa antes de eliminarlo. */
    countCoursesCreatedBy: (userId) => coursesRepository.countByCreator(userId),
    /** DB-12: cursos de cualquier estado que usan un elemento de catálogo o una escuela. */
    async countCoursesUsing(referenceField, itemId) {
      // Lista blanca: un campo que el curso no tiene (p. ej. degreeProgramId, PV-10) nunca está en uso.
      if (!COUNTABLE_REFERENCES.includes(referenceField)) return 0;
      return coursesRepository.countByReference(referenceField, itemId);
    },
  };
}
