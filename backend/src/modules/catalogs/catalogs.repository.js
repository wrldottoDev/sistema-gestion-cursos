// Capa de datos de catálogos: solo consultas, por nombre de colección (ARC-05, DB-01).
import { escapeRegex, normalizeText } from '../../../../shared/text/normalize-text.js';

// nameNormalized es un campo interno de búsqueda: nunca sale del repositorio hacia la API (DB-14).
const PUBLIC_PROJECTION = { nameNormalized: 0 };
// numericOrdering ordena los códigos autonuméricos como números ("2" antes que "10").
const LIST_COLLATION = { locale: 'es', strength: 1, numericOrdering: true };

/** RF-016 CA1: coincidencia parcial por código o nombre, sin mayúsculas ni tildes. */
function buildListFilter({ q, schoolId }) {
  const filter = {};
  if (schoolId) filter.schoolId = schoolId;
  const term = normalizeText(q);
  if (term) {
    const pattern = escapeRegex(term);
    filter.$or = [
      { nameNormalized: { $regex: pattern } },
      { code: { $regex: pattern, $options: 'i' } },
    ];
  }
  return filter;
}

export function createCatalogsRepository(db) {
  const items = (collection) => db.collection(collection);
  return {
    async list(collection, filters, { sort, page, pageSize }) {
      const filter = buildListFilter(filters);
      const [found, total] = await Promise.all([
        items(collection)
          .find(filter, { projection: PUBLIC_PROJECTION })
          .sort(sort)
          .collation(LIST_COLLATION)
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .toArray(),
        items(collection).countDocuments(filter),
      ]);
      return { items: found, total };
    },

    findById: (collection, id) =>
      items(collection).findOne({ _id: id }, { projection: PUBLIC_PROJECTION }),
    findNamesByIds: (collection, ids) =>
      items(collection)
        .find({ _id: { $in: ids } }, { projection: { name: 1 } })
        .toArray(),

    /** Busca otro elemento con el mismo valor en un campo único (code o nameNormalized). */
    findOtherByField(collection, field, value, excludeId) {
      return items(collection).findOne(
        { [field]: value, ...(excludeId && { _id: { $ne: excludeId } }) },
        { projection: { _id: 1 } },
      );
    },
    /** De una lista de valores, devuelve los que ya existen en el campo indicado (carga CSV). */
    findExistingValues: (collection, field, values) =>
      items(collection).distinct(field, { [field]: { $in: values } }),

    async insert(collection, document) {
      const { insertedId } = await items(collection).insertOne(document);
      return { ...document, _id: insertedId };
    },
    async insertMany(collection, documents) {
      if (documents.length === 0) return 0;
      const { insertedCount } = await items(collection).insertMany(documents);
      return insertedCount;
    },
    updateById: (collection, id, set) =>
      items(collection).findOneAndUpdate(
        { _id: id },
        { $set: set },
        { returnDocument: 'after', projection: PUBLIC_PROJECTION },
      ),
    async deleteById(collection, id) {
      const { deletedCount } = await items(collection).deleteOne({ _id: id });
      return deletedCount === 1;
    },

    countDegreeProgramsBySchool: (schoolId) => items('degreePrograms').countDocuments({ schoolId }),

    /**
     * Reserva `count` números consecutivos de la secuencia y devuelve el último (11 §6.7, RF-012 CA1).
     * La operación es atómica: dos peticiones simultáneas nunca reciben el mismo número.
     */
    async nextSequence(name, count = 1) {
      const counter = await items('counters').findOneAndUpdate(
        { _id: name },
        { $inc: { value: count } },
        { upsert: true, returnDocument: 'after' },
      );
      return counter.value;
    },
  };
}
