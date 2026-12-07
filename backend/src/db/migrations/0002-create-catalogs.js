// Colecciones de catálogos con validador e índices únicos (11 §7.1 y §7.3: RF-010 CA4, RF-011 CA1, RF-013 CA1),
// la colección counters y el elemento de sistema "No tiene" de certificaciones (RF-013 CA3, RN-25).
import { normalizeText } from '../../../../shared/text/normalize-text.js';
import {
  CATALOG_DEFINITIONS,
  NONE_SYSTEM_KEY,
} from '../../modules/catalogs/catalogs.definitions.js';
import { catalogValidators, countersValidator } from '../../modules/catalogs/catalogs.schema.js';
import { ensureCollection } from '../ensure-collection.js';

const NONE_CERTIFICATION_NAME = 'No tiene';

export async function up(db) {
  for (const { collection, hasCode } of Object.values(CATALOG_DEFINITIONS)) {
    await ensureCollection(db, collection, catalogValidators[collection]);
    await db
      .collection(collection)
      .createIndex({ nameNormalized: 1 }, { name: 'uniq_name', unique: true });
    if (hasCode) {
      await db.collection(collection).createIndex({ code: 1 }, { name: 'uniq_code', unique: true });
    }
  }
  await db.collection('degreePrograms').createIndex({ schoolId: 1 }, { name: 'by_school' }); // RF-016 CA2
  await ensureCollection(db, 'counters', countersValidator);

  // Idempotente: solo se inserta si aún no existe el elemento de sistema.
  const now = new Date();
  await db.collection('certifications').updateOne(
    { systemKey: NONE_SYSTEM_KEY },
    {
      $setOnInsert: {
        name: NONE_CERTIFICATION_NAME,
        nameNormalized: normalizeText(NONE_CERTIFICATION_NAME),
        description: null,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  );
}
