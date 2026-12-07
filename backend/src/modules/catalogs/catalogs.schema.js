// Validadores $jsonSchema de las colecciones de catálogos y de counters (DB-03, 11 §7.1). Los aplica la migración 0002.
import { CATALOG_LIMITS } from '../../../../shared/validation/catalog-rules.js';
import { NONE_SYSTEM_KEY } from './catalogs.definitions.js';

const code = { bsonType: 'string', minLength: 1, maxLength: CATALOG_LIMITS.code };
const optionalDescription = {
  bsonType: ['string', 'null'],
  maxLength: CATALOG_LIMITS.description,
}; // RN-21

/** Todos los catálogos comparten nombre, nombre normalizado (DB-14) y fechas (DB-07). */
function catalogValidator(properties) {
  return {
    $jsonSchema: {
      bsonType: 'object',
      additionalProperties: false,
      required: [
        '_id',
        'name',
        'nameNormalized',
        'createdAt',
        'updatedAt',
        ...Object.keys(properties),
      ],
      properties: {
        _id: { bsonType: 'objectId' },
        name: { bsonType: 'string', minLength: 1, maxLength: CATALOG_LIMITS.name },
        nameNormalized: { bsonType: 'string', minLength: 1 },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
        ...properties,
      },
    },
  };
}

function withOptional(validator, properties) {
  const schema = validator.$jsonSchema;
  return { $jsonSchema: { ...schema, properties: { ...schema.properties, ...properties } } };
}

/** Validador por nombre de colección. */
export const catalogValidators = Object.freeze({
  schools: catalogValidator({ code: { bsonType: 'string', pattern: '^[A-Z]{2,5}$' } }),
  degreePrograms: catalogValidator({ code, schoolId: { bsonType: 'objectId' } }),
  sfiaAreas: catalogValidator({ code, description: optionalDescription }),
  topics: catalogValidator({ code, description: optionalDescription }),
  learningMethodologies: catalogValidator({
    code,
    description: { bsonType: 'string', minLength: 1, maxLength: CATALOG_LIMITS.description },
  }),
  certifyingBodies: catalogValidator({ code }),
  // systemKey solo existe en el elemento de sistema "No tiene" (RF-013 CA3).
  certifications: withOptional(catalogValidator({ description: optionalDescription }), {
    systemKey: { enum: [NONE_SYSTEM_KEY] },
  }),
});

/** Secuencias de los códigos autonuméricos (11 §6.7). */
export const countersValidator = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: ['_id', 'value'],
    properties: { _id: { bsonType: 'string' }, value: { bsonType: ['int', 'long'] } },
  },
};
