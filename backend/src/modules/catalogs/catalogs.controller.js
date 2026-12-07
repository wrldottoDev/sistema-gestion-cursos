// Capa de presentación de catálogos: entrada por lista blanca y serialización explícita (NODE-05, RF-010 a RF-017).
import {
  buildMeta,
  parseListQuery,
  parseObjectId,
  parseOptionalObjectId,
  pickAllowed,
} from '../../lib/http-input.js';
import { AppError } from '../../lib/errors.js';
import { CATALOG_DEFINITIONS } from './catalogs.definitions.js';

const SORTABLE_FIELDS = ['code', 'name'];
const READ_ONLY_FIELDS = ['id', 'code', 'systemKey', 'nameNormalized', 'createdAt', 'updatedAt'];

/**
 * Nunca incluye _id ni nameNormalized; solo los campos que el catálogo tiene (API-07).
 * `systemKey` identifica al elemento de sistema "No tiene" de certificaciones (RN-25).
 */
export function toCatalogItemResponse(catalogKey, item) {
  const { fields, hasCode } = CATALOG_DEFINITIONS[catalogKey];
  return {
    id: item._id.toString(),
    ...(hasCode && { code: item.code }),
    name: item.name,
    ...(fields.includes('description') && { description: item.description ?? null }),
    ...(fields.includes('schoolId') && { schoolId: item.schoolId.toString() }),
    ...(catalogKey === 'certifications' && { systemKey: item.systemKey ?? null }),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/** Catálogo fijo: el valor almacenado es el identificador; la interfaz lo traduce (RF-014, RF-044). */
const toFixedItemResponse = (value) => ({ id: value, value });

export function createCatalogsController(catalogsService) {
  /** Lista blanca del catálogo; lanza 405 o 404 antes de leer el cuerpo si la clave no es administrable. */
  function readInput(req) {
    const { catalogKey } = req.params;
    catalogsService.assertManageable(catalogKey);
    const { fields } = CATALOG_DEFINITIONS[catalogKey];
    return pickAllowed(req.body, fields, READ_ONLY_FIELDS);
  }

  return {
    async list(req, res) {
      const { catalogKey } = req.params;
      const fixedValues = catalogsService.findFixedValues(catalogKey);
      if (fixedValues) {
        res.json({ data: fixedValues.map(toFixedItemResponse) });
        return;
      }
      catalogsService.assertManageable(catalogKey);
      const pagination = parseListQuery(req.query, {
        sortable: SORTABLE_FIELDS,
        defaultSort: 'name',
      });
      const schoolId = parseOptionalObjectId(req.query.schoolId, 'schoolId');
      const { items, total } = await catalogsService.list(
        catalogKey,
        { q: pagination.q, schoolId },
        pagination,
      );
      res.json({
        data: items.map((item) => toCatalogItemResponse(catalogKey, item)),
        meta: buildMeta(pagination, total),
      });
    },

    async getById(req, res) {
      const { catalogKey, itemId } = req.params;
      const fixedValues = catalogsService.findFixedValues(catalogKey);
      if (fixedValues) {
        if (!fixedValues.includes(itemId)) throw new AppError(404, 'not_found');
        res.json({ data: toFixedItemResponse(itemId) });
        return;
      }
      catalogsService.assertManageable(catalogKey);
      const item = await catalogsService.getById(catalogKey, parseObjectId(itemId));
      res.json({ data: toCatalogItemResponse(catalogKey, item) });
    },

    async create(req, res) {
      const { catalogKey } = req.params;
      const item = await catalogsService.create(catalogKey, readInput(req));
      res
        .status(201)
        .location(`/api/v1/catalogs/${catalogKey}/${item._id}`)
        .json({ data: toCatalogItemResponse(catalogKey, item) });
    },

    async update(req, res) {
      const { catalogKey, itemId } = req.params;
      const input = readInput(req);
      const item = await catalogsService.update(catalogKey, parseObjectId(itemId), input);
      res.json({ data: toCatalogItemResponse(catalogKey, item) });
    },

    async remove(req, res) {
      const { catalogKey, itemId } = req.params;
      catalogsService.assertManageable(catalogKey);
      await catalogsService.remove(catalogKey, parseObjectId(itemId), req.user);
      res.status(204).end();
    },

    /** Se ejecuta antes de recibir el archivo: un catálogo sin importación no llega a leer la carga. */
    assertImportable(req, _res, next) {
      catalogsService.assertImportable(req.params.catalogKey);
      next();
    },

    async importItems(req, res) {
      const result = await catalogsService.importItems(req.params.catalogKey, req.file, req.user);
      res.json({ data: result });
    },
  };
}
