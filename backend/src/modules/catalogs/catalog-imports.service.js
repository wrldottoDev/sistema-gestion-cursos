// Carga masiva CSV de Áreas SFIA, Temáticas y Casas certificadoras (RF-017, RNF-018). Todo o nada.
// Python solo lee el archivo (PV-06): este servicio revalida cada fila antes de guardar (SEC-04).
import { normalizeText } from '../../../../shared/text/normalize-text.js';
import {
  CSV_MAX_BYTES,
  normalizeCatalogItem,
  validateCatalogItem,
} from '../../../../shared/validation/catalog-rules.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { requireCatalogDefinition } from './catalogs.definitions.js';

const CSV_EXTENSION = '.csv';
// SEC-13: tipos que declaran los navegadores para un .csv. El CSV no tiene firma binaria:
// el contenido lo valida el procesador (UTF-8, encabezados y columnas).
const CSV_CONTENT_TYPES = ['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain'];

function csvInvalid(errors) {
  return new AppError(422, 'csv_invalid', { errors });
}

/** RF-017 CA2: un archivo con otra extensión o tipo se rechaza completo antes de procesarlo. */
function assertCsvFile(file) {
  if (!file) {
    throw new AppError(422, 'validation_failed', { errors: [{ field: 'file', code: 'required' }] });
  }
  const isCsv =
    file.originalname.toLowerCase().endsWith(CSV_EXTENSION) &&
    CSV_CONTENT_TYPES.includes(file.mimetype);
  if (!isCsv) {
    throw new AppError(415, 'file_type_not_allowed', {
      errors: [
        { field: 'file', code: 'file_type_not_allowed', params: { allowed: [CSV_EXTENSION] } },
      ],
    });
  }
  if (file.size > CSV_MAX_BYTES) {
    throw new AppError(413, 'file_too_large', {
      errors: [{ field: 'file', code: 'file_too_large', params: { maxBytes: CSV_MAX_BYTES } }],
    });
  }
}

/** La salida de Python es entrada externa: si no tiene la forma acordada, el procesador falló. */
function assertProcessorOutput(output, columnCount) {
  const isRow = (row) =>
    Number.isInteger(row?.row) &&
    Array.isArray(row.values) &&
    row.values.length === columnCount &&
    row.values.every((value) => typeof value === 'string');
  const isError = (error) => Number.isInteger(error?.row) && typeof error.code === 'string';
  const isValid =
    Array.isArray(output?.rows) &&
    Array.isArray(output.errors) &&
    output.rows.every(isRow) &&
    output.errors.every(isError);
  if (!isValid) throw new AppError(500, 'csv_processor_failed');
}

/** Errores de estructura de Python → { row, field, code, params }; sin columna, el campo es el archivo. */
function toStructureErrors(errors, csvColumns) {
  return errors.map(({ row, column, code, params }) => ({
    row,
    field: csvColumns[column]?.field ?? 'file',
    code,
    params: params ?? {},
  }));
}

/** Convierte cada fila en un candidato { row, fields } y junta los errores de validación por fila. */
function toCandidates(rows, { catalogKey, csvColumns }) {
  const candidates = rows.map(({ row, values }) => ({
    row,
    fields: normalizeCatalogItem(
      catalogKey,
      Object.fromEntries(csvColumns.map(({ field }, index) => [field, values[index]])),
    ),
  }));
  const errors = candidates.flatMap(({ row, fields }) =>
    validateCatalogItem(catalogKey, fields).map((error) => ({ row, ...error })),
  );
  return { candidates, errors };
}

export function createCatalogImportsService({ catalogsRepository, processCsv, clock }) {
  function assertImportable(catalogKey) {
    const definition = requireCatalogDefinition(catalogKey);
    if (!definition.csvColumns) throw new AppError(404, 'import_not_supported');
    return definition;
  }

  /**
   * RF-017 CA3: separa las filas cuyo nombre (o código) ya existe en el catálogo o se repite en el archivo.
   * La comparación del nombre ignora mayúsculas y tildes, igual que el índice único (RF-010 CA4).
   */
  async function splitDuplicates({ collection, autoCode }, candidates) {
    const keyed = candidates.map((candidate) => ({
      ...candidate,
      keys: {
        ...(!autoCode && { code: candidate.fields.code }),
        name: normalizeText(candidate.fields.name),
      },
    }));
    const storedField = { code: 'code', name: 'nameNormalized' };
    const seen = {};
    for (const key of Object.keys(keyed[0]?.keys ?? {})) {
      const values = keyed.map(({ keys }) => keys[key]);
      seen[key] = new Set(
        await catalogsRepository.findExistingValues(collection, storedField[key], values),
      );
    }

    const accepted = [];
    const duplicates = [];
    for (const { row, fields, keys } of keyed) {
      const repeated = Object.keys(keys).find((key) => seen[key].has(keys[key]));
      if (repeated) {
        duplicates.push({ row, value: fields[repeated] });
        continue;
      }
      for (const key of Object.keys(keys)) seen[key].add(keys[key]);
      accepted.push(fields);
    }
    return { accepted, duplicates };
  }

  /** Arma los documentos; los códigos autonuméricos salen de un bloque consecutivo de la secuencia. */
  async function buildDocuments({ collection, autoCode, fields: editable }, accepted) {
    const lastCode =
      autoCode && accepted.length > 0
        ? await catalogsRepository.nextSequence(collection, accepted.length)
        : 0;
    const firstCode = lastCode - accepted.length + 1;
    const now = clock();
    return accepted.map((fields, index) => ({
      ...(autoCode && { code: String(firstCode + index) }),
      ...(editable.includes('description') && { description: null }),
      ...fields,
      nameNormalized: normalizeText(fields.name),
      createdAt: now,
      updatedAt: now,
    }));
  }

  return {
    assertImportable,

    /**
     * @param {string} catalogKey
     * @param {{ originalname: string, mimetype: string, size: number, buffer: Buffer } | undefined} file
     * @param {{ id: import('mongodb').ObjectId }} actor
     * @returns {Promise<{ imported: number, duplicates: { row: number, value: string }[] }>}
     */
    async importItems(catalogKey, file, actor) {
      const definition = assertImportable(catalogKey);
      assertCsvFile(file);
      const { csvColumns } = definition;

      const output = await processCsv({
        buffer: file.buffer,
        headers: csvColumns.map(({ header }) => header),
        required: csvColumns.filter((column) => column.required).map(({ header }) => header),
      });
      assertProcessorOutput(output, csvColumns.length);
      if (output.errors.length > 0) throw csvInvalid(toStructureErrors(output.errors, csvColumns));

      const { candidates, errors } = toCandidates(output.rows, definition);
      if (errors.length > 0) throw csvInvalid(errors); // CA2: no se incorpora ningún registro

      const { accepted, duplicates } = await splitDuplicates(definition, candidates);
      const documents = await buildDocuments(definition, accepted);
      const imported = await catalogsRepository.insertMany(definition.collection, documents);
      logger.info('security_event', {
        event: 'catalogs.import.completed',
        userId: actor.id.toString(),
        catalogKey,
        count: imported,
      });
      return { imported, duplicates };
    },
  };
}
