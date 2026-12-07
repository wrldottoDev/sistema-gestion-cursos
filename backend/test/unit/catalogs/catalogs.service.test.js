import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { createCsvProcessor } from '../../../src/integrations/python-csv.js';
import {
  CATALOG_DEFINITIONS,
  FIXED_CATALOGS,
  requireCatalogDefinition,
} from '../../../src/modules/catalogs/catalogs.definitions.js';
import { createCatalogsService } from '../../../src/modules/catalogs/catalogs.service.js';

const actor = { id: new ObjectId() };
const csvFile = {
  originalname: 'temas.csv',
  mimetype: 'text/csv',
  size: 10,
  buffer: Buffer.from(''),
};

/** Servicio con un repositorio doble en memoria: registra borrados e inserciones. */
function buildService({
  coursesUsing = 0,
  usersBySchool = 0,
  degreePrograms = 0,
  processCsv,
} = {}) {
  const calls = { countCoursesUsing: [], deleted: [], inserted: [] };
  const service = createCatalogsService({
    catalogsRepository: {
      findById: async (_collection, id) => ({ _id: id, name: 'Elemento' }),
      countDegreeProgramsBySchool: async () => degreePrograms,
      deleteById: async (collection, id) => calls.deleted.push([collection, id]),
      findExistingValues: async () => [],
      nextSequence: async (_name, count) => count,
      insertMany: async (_collection, documents) => calls.inserted.push(...documents),
    },
    countCoursesUsing: async (referenceField, itemId) => {
      calls.countCoursesUsing.push([referenceField, itemId]);
      return coursesUsing;
    },
    countUsersBySchool: async () => usersBySchool,
    processCsv,
  });
  return { service, calls };
}

describe('RF-015, RN-27 deletion of catalog items in use', () => {
  const referenceFields = {
    schools: 'schoolId',
    'degree-programs': 'degreeProgramId',
    'sfia-areas': 'sfiaAreaId',
    topics: 'topicId',
    'learning-methodologies': 'learningMethodologyId',
    'certifying-bodies': 'certifyingBodyId',
    certifications: 'certificationId',
  };

  for (const [catalogKey, referenceField] of Object.entries(referenceFields)) {
    it(`CA2 keeps an item of ${catalogKey} used by courses of any status and reports the count`, async () => {
      const { service, calls } = buildService({ coursesUsing: 3 });
      const itemId = new ObjectId();
      await assert.rejects(service.remove(catalogKey, itemId, actor), (error) => {
        assert.equal(error.status, 409);
        assert.equal(error.code, 'catalog_item_in_use');
        assert.deepEqual(error.errors, [
          { field: referenceField, code: 'catalog_item_in_use', params: { count: 3 } },
        ]);
        return true;
      });
      assert.deepEqual(calls.countCoursesUsing, [[referenceField, itemId]]);
      assert.deepEqual(calls.deleted, []);
    });
  }

  it('CA2 a school adds its courses, users and degree programs', async () => {
    const { service } = buildService({ coursesUsing: 4, usersBySchool: 1, degreePrograms: 2 });
    await assert.rejects(service.remove('schools', new ObjectId(), actor), (error) => {
      assert.equal(error.errors[0].params.count, 7);
      return true;
    });
  });

  it('CA1 deletes an item that nothing uses', async () => {
    const { service, calls } = buildService();
    const itemId = new ObjectId();
    await service.remove('topics', itemId, actor);
    assert.deepEqual(calls.deleted, [['topics', itemId]]);
  });
});

describe('RF-010, RF-014 catalog definitions', () => {
  it('RF-017 only SFIA areas, topics and certifying bodies accept CSV import', () => {
    const importable = Object.values(CATALOG_DEFINITIONS)
      .filter((definition) => definition.csvColumns)
      .map((definition) => [
        definition.catalogKey,
        definition.csvColumns.map(({ header }) => header),
      ]);
    assert.deepEqual(importable, [
      ['sfia-areas', ['nombre', 'descripcion']],
      ['topics', ['nombre', 'descripcion']],
      ['certifying-bodies', ['codigo', 'nombre']],
    ]);
  });

  it('RF-012 CA1 only SFIA areas and topics have a generated code', () => {
    const autoCode = Object.values(CATALOG_DEFINITIONS)
      .filter((definition) => definition.autoCode)
      .map((definition) => definition.catalogKey);
    assert.deepEqual(autoCode, ['sfia-areas', 'topics']);
  });

  it('answers 405 for a fixed catalog and 404 for an unknown key', () => {
    for (const catalogKey of Object.keys(FIXED_CATALOGS)) {
      assert.throws(() => requireCatalogDefinition(catalogKey), { status: 405 });
    }
    for (const catalogKey of ['unknown', 'toString', '__proto__']) {
      assert.throws(() => requireCatalogDefinition(catalogKey), { status: 404, code: 'not_found' });
    }
  });
});

describe('RF-017 import revalidates what the CSV processor returns (SEC-04)', () => {
  it('CA2 rejects every row when the processor lets an invalid row through', async () => {
    const processCsv = async () => ({
      rows: [
        { row: 2, values: ['Redes', ''] },
        { row: 3, values: ['   ', 'sin nombre'] },
      ],
      errors: [],
    });
    const { service, calls } = buildService({ processCsv });
    await assert.rejects(service.importItems('topics', csvFile, actor), (error) => {
      assert.equal(error.status, 422);
      assert.equal(error.code, 'csv_invalid');
      assert.deepEqual(error.errors, [{ row: 3, field: 'name', code: 'required', params: {} }]);
      return true;
    });
    assert.deepEqual(calls.inserted, []);
  });

  it('answers csv_processor_failed when the processor output has another shape', async () => {
    const outputs = [
      null,
      {},
      { rows: [{ row: 2, values: ['solo una'] }], errors: [] },
      { rows: [{ row: 2, values: [1, 2] }], errors: [] },
    ];
    for (const output of outputs) {
      const { service } = buildService({ processCsv: async () => output });
      await assert.rejects(service.importItems('topics', csvFile, actor), {
        status: 500,
        code: 'csv_processor_failed',
      });
    }
  });

  it('assigns a consecutive block of codes to the accepted rows', async () => {
    const processCsv = async () => ({
      rows: [
        { row: 2, values: ['Redes', ''] },
        { row: 3, values: ['Datos', 'x'] },
      ],
      errors: [],
    });
    const { service, calls } = buildService({ processCsv });
    const result = await service.importItems('topics', csvFile, actor);
    assert.deepEqual(result.duplicates, []);
    assert.deepEqual(
      calls.inserted.map(({ code, name, nameNormalized, description }) => ({
        code,
        name,
        nameNormalized,
        description,
      })),
      [
        { code: '1', name: 'Redes', nameNormalized: 'redes', description: null },
        { code: '2', name: 'Datos', nameNormalized: 'datos', description: 'x' },
      ],
    );
  });
});

describe('PV-06, SEC-22 Python CSV processor', () => {
  const processCsv = createCsvProcessor({ pythonBin: 'python3' });
  const run = (text, headers = ['nombre', 'descripcion'], required = ['nombre']) =>
    processCsv({ buffer: Buffer.from(text), headers, required });

  it('reads UTF-8 with or without BOM, quoted commas and line breaks inside quotes', async () => {
    const expected = {
      rows: [
        { row: 2, values: ['Diseño ágil', 'uno, dos'] },
        { row: 3, values: ['Redes', 'línea 1\nlínea 2'] },
      ],
      errors: [],
    };
    const text = 'Nombre , DESCRIPCION\nDiseño ágil,"uno, dos"\nRedes,"línea 1\nlínea 2"\n';
    assert.deepEqual(await run(text), expected);
    assert.deepEqual(await run(`\uFEFF${text}`), expected);
  });

  it('reports wrong headers, missing required values and malformed content', async () => {
    const header = await run('name,description\nRedes,x\n');
    assert.deepEqual(header, {
      rows: [],
      errors: [
        {
          row: 1,
          column: null,
          code: 'invalid_format',
          params: {
            format: 'csv_header',
            expected: ['nombre', 'descripcion'],
            actual: ['name', 'description'],
          },
        },
      ],
    });

    const required = await run('nombre,descripcion\n,x\n');
    assert.deepEqual(required.errors, [{ row: 2, column: 0, code: 'required', params: {} }]);

    const latin1 = await processCsv({
      buffer: Buffer.from('nombre,descripcion\nDise\xf1o,x\n', 'latin1'),
      headers: ['nombre', 'descripcion'],
      required: ['nombre'],
    });
    assert.equal(latin1.errors[0].params.format, 'utf-8');

    const quotes = await run('nombre,descripcion\nRedes,"sin cerrar\n');
    assert.equal(quotes.errors[0].params.format, 'csv');
  });

  it('answers csv_processor_failed when the interpreter is missing', async () => {
    const broken = createCsvProcessor({ pythonBin: 'python-que-no-existe' });
    await assert.rejects(broken({ buffer: Buffer.from('a'), headers: ['a'], required: [] }), {
      status: 500,
      code: 'csv_processor_failed',
    });
  });
});
