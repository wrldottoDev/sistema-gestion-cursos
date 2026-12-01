// Capa de datos de cursos: solo consultas a la colección courses (ARC-05). Nunca elimina documentos (RN-12).
import { COURSE_STATUS } from '../../../../shared/domain/constants.js';
import { escapeRegex, normalizeText } from '../../../../shared/text/normalize-text.js';

// Proyección de los listados (RF-039 CA3, RF-031 CA1): nunca devuelve el curso completo ni searchText.
const LIST_PROJECTION = {
  code: 1,
  codeRequested: 1,
  codeValidated: 1,
  name: 1,
  schoolId: 1,
  status: 1,
  updatedAt: 1,
  submittedAt: 1,
};
const AFTER = { returnDocument: 'after' };

/**
 * Filtro del listado. Los inactivos se excluyen salvo que se pidan de forma explícita (RF-035 CA1, CA3).
 * @param {{ q?: string, schoolId?: import('mongodb').ObjectId, status?: string }} filters Ya validados.
 */
export function buildCourseFilter({ q, schoolId, status }) {
  const filter = { status: status ?? { $ne: COURSE_STATUS.INACTIVE } };
  if (schoolId) filter.schoolId = schoolId;
  const term = normalizeText(q);
  if (term) filter.searchText = { $regex: escapeRegex(term) }; // RF-041 CA1: sin mayúsculas ni tildes
  return filter;
}

export function createCoursesRepository(db) {
  const courses = db.collection('courses');

  return {
    findOne: (filter) => courses.findOne(filter),

    async list(filter, { sort, page, pageSize }) {
      const [items, total] = await Promise.all([
        courses
          .find(filter, { projection: LIST_PROJECTION })
          .sort(sort)
          .collation({ locale: 'es', strength: 1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .toArray(),
        courses.countDocuments(filter),
      ]);
      return { items, total };
    },

    async insert(document) {
      const { insertedId } = await courses.insertOne(document);
      return { ...document, _id: insertedId };
    },

    /** Busca otro curso con el mismo código (RF-018 CA3); el índice único es la garantía final. */
    findOtherByCode(code, excludeId) {
      return courses.findOne(
        { code, ...(excludeId && { _id: { $ne: excludeId } }) },
        { projection: { _id: 1 } },
      );
    },

    /**
     * Aplica cambios ya validados solo si el curso coincide con el filtro (estado y alcance).
     * @returns {Promise<object | null>} El curso actualizado, o null si el filtro ya no coincide.
     */
    update(filter, { set = {}, unset = [], push }) {
      const operation = { $set: set };
      if (unset.length > 0)
        operation.$unset = Object.fromEntries(unset.map((field) => [field, '']));
      if (push) operation.$push = push;
      return courses.findOneAndUpdate(filter, operation, AFTER);
    },

    /** Quita del arreglo el adjunto indicado y devuelve el curso actualizado, o null si no coincide. */
    pullAttachment(filter, fileId, at) {
      return courses.findOneAndUpdate(
        { ...filter, 'attachments.fileId': fileId },
        { $pull: { attachments: { fileId } }, $set: { updatedAt: at } },
        AFTER,
      );
    },

    /**
     * Transición atómica: solo actualiza si el estado sigue siendo `from` (RNF-025).
     * @returns {Promise<object | null>} null si otro usuario cambió el estado antes.
     */
    transition(id, { from, to, by, at, set = {}, extraFilter = {} }) {
      return courses.findOneAndUpdate(
        { _id: id, status: from, ...extraFilter },
        {
          $set: { status: to, updatedAt: at, ...set },
          $push: { statusHistory: { from, to, by, at } },
        },
        AFTER,
      );
    },

    /** Mayor número usado con el prefijo de la escuela, o null si no hay ninguno (RF-032 CA3). */
    async findHighestCodeNumber(prefix) {
      const [last] = await courses
        .aggregate([
          { $match: { code: { $regex: `^${escapeRegex(prefix)}-[0-9]+$` } } },
          {
            $project: { number: { $toInt: { $arrayElemAt: [{ $split: ['$code', '-'] }, 1] } } },
          },
          { $sort: { number: -1 } },
          { $limit: 1 },
        ])
        .toArray();
      return last?.number ?? null;
    },

    countByCreator: (userId) => courses.countDocuments({ createdBy: userId }),
    /** Cuenta cursos de cualquier estado: los inactivos conservan su clasificación (DB-12). */
    countByReference: (field, itemId) => courses.countDocuments({ [field]: itemId }),
  };
}
