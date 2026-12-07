// Elementos de catálogo ficticios para las pruebas (TEST-11). Insertan directo en la base para no depender de la API.
import { normalizeText } from '../../../shared/text/normalize-text.js';

let sequence = 0;

/** Convierte un número en letras mayúsculas (1 → "B", 27 → "BB") para códigos de escuela únicos. */
function toLetters(number) {
  return [...String(number)].map((digit) => String.fromCharCode(65 + Number(digit))).join('');
}

/**
 * Inserta un elemento en la colección indicada con nombre normalizado y fechas.
 * @param {import('mongodb').Db} db
 * @param {string} collection p. ej. 'topics'
 * @param {object} fields Campos del documento; `name` por defecto es único.
 */
export async function createCatalogItem(db, collection, fields = {}) {
  sequence += 1;
  const now = new Date();
  const item = { name: `Elemento de prueba ${sequence}`, ...fields };
  const document = {
    ...item,
    nameNormalized: normalizeText(item.name),
    createdAt: now,
    updatedAt: now,
  };
  const { insertedId } = await db.collection(collection).insertOne(document);
  return { ...document, _id: insertedId, id: insertedId.toString() };
}

/** Inserta una escuela con código de letras único. Acepta `_id` para asociarla a un Director existente. */
export function createSchool(db, fields = {}) {
  return createCatalogItem(db, 'schools', {
    code: `T${toLetters(sequence + 1)}`.slice(0, 5),
    ...fields,
  });
}
