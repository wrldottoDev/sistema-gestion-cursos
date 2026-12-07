// Reglas de negocio de catálogos (RF-010 a RF-016, RN-05, RN-21, RN-25, RN-27). No conoce HTTP (ARC-04).
import { ObjectId } from 'mongodb';
import { normalizeText } from '../../../../shared/text/normalize-text.js';
import {
  normalizeCatalogItem,
  validateCatalogItem,
} from '../../../../shared/validation/catalog-rules.js';
import { AppError, assertValid } from '../../lib/errors.js';
import { isObjectIdString } from '../../lib/http-input.js';
import { logger } from '../../lib/logger.js';
import { createCatalogImportsService } from './catalog-imports.service.js';
import {
  CATALOG_DEFINITIONS,
  findFixedCatalog,
  NONE_SYSTEM_KEY,
  requireCatalogDefinition,
} from './catalogs.definitions.js';

function conflict(code, field, params) {
  return new AppError(409, code, { errors: [{ field, code, ...(params && { params }) }] });
}

/** Rechaza valores que no sean texto antes de validar o consultar (SEC-04, SEC-05). */
function assertStringFields(input) {
  const errors = Object.entries(input)
    .filter(([, value]) => value !== null && typeof value !== 'string')
    .map(([field]) => ({ field, code: 'invalid_format', params: { format: 'text' } }));
  assertValid(errors);
}

/** Campos listos para guardar: el nombre arrastra su versión normalizada (DB-14). */
function toStoredFields({ schoolId: _text, ...fields }, schoolId) {
  return {
    ...fields,
    ...(fields.name !== undefined && { nameNormalized: normalizeText(fields.name) }),
    ...(schoolId && { schoolId }),
  };
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./catalogs.repository.js').createCatalogsRepository>} deps.catalogsRepository
 * @param {(referenceField: string, itemId: ObjectId) => Promise<number>} deps.countCoursesUsing
 *   Servicio de cursos: cursos de cualquier estado que referencian al elemento (DB-12).
 * @param {(schoolId: ObjectId) => Promise<number>} deps.countUsersBySchool Servicio de usuarios.
 * @param {(input: { buffer: Buffer, headers: string[], required: string[] }) => Promise<object>} deps.processCsv
 *   Integración con Python (PV-06).
 * @param {() => Date} [deps.clock]
 */
export function createCatalogsService({
  catalogsRepository,
  countCoursesUsing,
  countUsersBySchool,
  processCsv,
  clock = () => new Date(),
}) {
  const imports = createCatalogImportsService({ catalogsRepository, processCsv, clock });
  const collectionOf = (catalogKey) => CATALOG_DEFINITIONS[catalogKey].collection;

  async function findExisting(definition, itemId) {
    const item = await catalogsRepository.findById(definition.collection, itemId);
    if (!item) throw new AppError(404, 'not_found');
    return item;
  }

  /** @param {ObjectId} schoolId */
  async function findSchoolById(schoolId) {
    const school = await catalogsRepository.findById('schools', schoolId);
    return school ? { _id: school._id, code: school.code, name: school.name } : null;
  }

  /** RF-011 CA3: la carrera exige una escuela existente; devuelve su ObjectId o undefined. */
  async function resolveSchoolId(definition, schoolId) {
    if (!definition.fields.includes('schoolId') || schoolId === undefined) return undefined;
    const isValid =
      isObjectIdString(schoolId) && (await findSchoolById(new ObjectId(schoolId))) !== null;
    assertValid(isValid ? [] : [{ field: 'schoolId', code: 'invalid_reference', params: {} }]);
    return new ObjectId(schoolId);
  }

  /** RF-010 CA4, RF-011 CA1, RF-013 CA1: la verificación da el mensaje por campo; el índice único es la garantía. */
  async function assertUnique({ collection }, { code, name }, excludeId) {
    if (
      code !== undefined &&
      (await catalogsRepository.findOtherByField(collection, 'code', code, excludeId))
    ) {
      throw conflict('duplicate_value', 'code');
    }
    const nameNormalized = normalizeText(name);
    if (
      name !== undefined &&
      (await catalogsRepository.findOtherByField(
        collection,
        'nameNormalized',
        nameNormalized,
        excludeId,
      ))
    ) {
      throw conflict('duplicate_value', 'name');
    }
  }

  /** RF-013 CA3, RN-25: "No tiene" es un valor fijo del sistema, igual que los catálogos fijos (RN-27). */
  function assertNotSystemItem(item) {
    if (item.systemKey) throw new AppError(405, 'method_not_allowed');
  }

  /** DB-12, RN-27: registros que usan el elemento. Las escuelas suman usuarios y carreras (11 §7.1). */
  async function countUsage(definition, itemId) {
    const counts = [countCoursesUsing(definition.referenceField, itemId)];
    if (definition.catalogKey === 'schools') {
      counts.push(
        countUsersBySchool(itemId),
        catalogsRepository.countDegreeProgramsBySchool(itemId),
      );
    }
    return (await Promise.all(counts)).reduce((total, count) => total + count, 0);
  }

  return {
    /** Lanza 405 si el catálogo es fijo (RF-014 CA2) o 404 si la clave no existe. */
    assertManageable(catalogKey) {
      requireCatalogDefinition(catalogKey);
    },

    /** Valores de un catálogo fijo (RF-014), o null si la clave no es de un catálogo fijo. */
    findFixedValues: (catalogKey) => findFixedCatalog(catalogKey),

    /** RF-010 CA1, RF-016: listado paginado con búsqueda por código o nombre y filtro por escuela. */
    list(catalogKey, { q, schoolId }, pagination) {
      const definition = requireCatalogDefinition(catalogKey);
      const filters = { q, ...(definition.fields.includes('schoolId') && { schoolId }) };
      return catalogsRepository.list(definition.collection, filters, pagination);
    },

    getById: (catalogKey, itemId) => findExisting(requireCatalogDefinition(catalogKey), itemId),

    /** RF-010 CA2, RF-011 a RF-013: registra un elemento; Áreas SFIA y Temáticas reciben código autonumérico. */
    async create(catalogKey, input) {
      const definition = requireCatalogDefinition(catalogKey);
      assertStringFields(input);
      const fields = normalizeCatalogItem(catalogKey, input);
      assertValid(validateCatalogItem(catalogKey, fields));
      const schoolId = await resolveSchoolId(definition, fields.schoolId);
      await assertUnique(definition, fields);

      const now = clock();
      return catalogsRepository.insert(definition.collection, {
        ...(definition.autoCode && {
          code: String(await catalogsRepository.nextSequence(definition.collection)),
        }),
        ...(definition.fields.includes('description') && { description: null }),
        ...toStoredFields(fields, schoolId),
        createdAt: now,
        updatedAt: now,
      });
    },

    /** RF-010 CA3: modifica con las mismas validaciones; los cursos ven el cambio porque guardan la referencia. */
    async update(catalogKey, itemId, input) {
      const definition = requireCatalogDefinition(catalogKey);
      assertStringFields(input);
      assertNotSystemItem(await findExisting(definition, itemId));
      const fields = normalizeCatalogItem(catalogKey, input);
      assertValid(validateCatalogItem(catalogKey, fields, { partial: true }));
      const schoolId = await resolveSchoolId(definition, fields.schoolId);
      await assertUnique(definition, fields, itemId);

      const updated = await catalogsRepository.updateById(definition.collection, itemId, {
        ...toStoredFields(fields, schoolId),
        updatedAt: clock(),
      });
      if (!updated) throw new AppError(404, 'not_found');
      return updated;
    },

    /** RF-015, RN-27: eliminación física solo si ningún curso, usuario ni carrera usa el elemento. */
    async remove(catalogKey, itemId, actor) {
      const definition = requireCatalogDefinition(catalogKey);
      assertNotSystemItem(await findExisting(definition, itemId));
      const count = await countUsage(definition, itemId);
      if (count > 0) throw conflict('catalog_item_in_use', definition.referenceField, { count });
      // Limitación aceptada (11 §6.6): carrera entre el conteo y el borrado, tolerable con un único Administrador.
      await catalogsRepository.deleteById(definition.collection, itemId);
      logger.info('security_event', {
        event: 'catalogs.item.deleted',
        userId: actor.id.toString(),
        catalogKey,
        count: 1,
      });
    },

    /** RF-017: lanza 405, 404 o 404 `import_not_supported` si el catálogo no admite carga CSV. */
    assertImportable: (catalogKey) => imports.assertImportable(catalogKey),
    /** RF-017: carga masiva CSV, todo o nada; devuelve { imported, duplicates }. */
    importItems: (catalogKey, file, actor) => imports.importItems(catalogKey, file, actor),

    // Funciones públicas para otros módulos (ARC-06): usuarios y cursos. `catalogKey` es la clave kebab de la API.

    /**
     * @param {ObjectId} schoolId
     * @returns {Promise<boolean>}
     */
    schoolExists: async (schoolId) => (await findSchoolById(schoolId)) !== null,

    /**
     * @param {ObjectId} schoolId
     * @returns {Promise<{ _id: ObjectId, code: string, name: string } | null>}
     */
    findSchoolById,

    /**
     * @param {string} catalogKey p. ej. 'topics'
     * @param {ObjectId} itemId
     * @returns {Promise<boolean>}
     */
    itemExists: async (catalogKey, itemId) =>
      (await catalogsRepository.findById(collectionOf(catalogKey), itemId)) !== null,

    /**
     * Documento del elemento (con `_id`, sin `nameNormalized`), o null si no existe.
     * @param {string} catalogKey
     * @param {ObjectId} itemId
     * @returns {Promise<object | null>}
     */
    findItemById: (catalogKey, itemId) =>
      catalogsRepository.findById(collectionOf(catalogKey), itemId),

    /**
     * RN-25: true si la certificación es el elemento de sistema "No tiene" (`systemKey: 'none'`).
     * @param {ObjectId} certificationId
     * @returns {Promise<boolean>}
     */
    async isNoneCertification(certificationId) {
      const certification = await catalogsRepository.findById('certifications', certificationId);
      return certification?.systemKey === NONE_SYSTEM_KEY;
    },

    /**
     * Nombres por id para mostrar referencias; los elementos inexistentes no aparecen en el mapa.
     * @param {string} catalogKey
     * @param {ObjectId[]} ids
     * @returns {Promise<Map<string, string>>} id en cadena → nombre
     */
    async findNamesByIds(catalogKey, ids) {
      const found = await catalogsRepository.findNamesByIds(collectionOf(catalogKey), ids);
      return new Map(found.map((item) => [item._id.toString(), item.name]));
    },
  };
}
