// Capa de datos de usuarios: solo consultas a la colección users (ARC-05, NODE-07).
import { ROLES } from '../../../../shared/domain/constants.js';
import { escapeRegex, normalizeText } from '../../../../shared/text/normalize-text.js';

// passwordHash y searchText nunca salen en listados ni detalles (SEC-19).
const PUBLIC_PROJECTION = { passwordHash: 0, searchText: 0 };
const SESSION_PROJECTION = { role: 1, schoolId: 1, preferredLanguage: 1 };
const RECIPIENT_PROJECTION = { email: 1, firstName: 1, lastName: 1, preferredLanguage: 1 };

function buildListFilter({ q, role }) {
  const filter = {};
  if (role) filter.role = role;
  const term = normalizeText(q);
  if (term) filter.searchText = { $regex: escapeRegex(term) };
  return filter;
}

export function createUsersRepository(db) {
  const users = db.collection('users');
  return {
    /** Incluye passwordHash: solo lo usa el inicio de sesión. */
    findByEmail: (email) => users.findOne({ email }),
    findById: (id) => users.findOne({ _id: id }, { projection: PUBLIC_PROJECTION }),
    findSessionUser: (id) => users.findOne({ _id: id }, { projection: SESSION_PROJECTION }),

    async list({ q, role }, { sort, page, pageSize }) {
      const filter = buildListFilter({ q, role });
      const [items, total] = await Promise.all([
        users
          .find(filter, { projection: PUBLIC_PROJECTION })
          .sort(sort)
          .collation({ locale: 'es', strength: 1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .toArray(),
        users.countDocuments(filter),
      ]);
      return { items, total };
    },

    /** Busca otro usuario con el mismo valor en un campo único (correo o identificación). */
    findOtherByField(field, value, excludeId) {
      return users.findOne(
        { [field]: value, ...(excludeId && { _id: { $ne: excludeId } }) },
        { projection: { _id: 1 } },
      );
    },
    countOthersByRole(role, excludeId) {
      return users.countDocuments({ role, ...(excludeId && { _id: { $ne: excludeId } }) });
    },
    findOtherDirectorOfSchool(schoolId, excludeId) {
      return users.findOne(
        { role: ROLES.SCHOOL_DIRECTOR, schoolId, ...(excludeId && { _id: { $ne: excludeId } }) },
        { projection: { _id: 1 } },
      );
    },

    async insert(document) {
      const { insertedId } = await users.insertOne(document);
      return { ...document, _id: insertedId };
    },
    /** Aplica cambios ya validados y devuelve el usuario actualizado, o null si no existe. */
    updateById(id, { set, unset = [] }) {
      const update = { $set: set };
      if (unset.length > 0) update.$unset = Object.fromEntries(unset.map((field) => [field, '']));
      return users.findOneAndUpdate({ _id: id }, update, {
        returnDocument: 'after',
        projection: PUBLIC_PROJECTION,
      });
    },
    async deleteById(id) {
      const { deletedCount } = await users.deleteOne({ _id: id });
      return deletedCount === 1;
    },

    listByRole: (role) => users.find({ role }, { projection: RECIPIENT_PROJECTION }).toArray(),
    findDirectorBySchool: (schoolId) =>
      users.findOne(
        { role: ROLES.SCHOOL_DIRECTOR, schoolId },
        { projection: RECIPIENT_PROJECTION },
      ),
    countBySchool: (schoolId) => users.countDocuments({ schoolId }),
    findNamesByIds: (ids) =>
      users.find({ _id: { $in: ids } }, { projection: { firstName: 1, lastName: 1 } }).toArray(),
  };
}
