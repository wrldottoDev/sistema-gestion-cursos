import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createCatalogItem } from '../../support/catalog-fixtures.js';
import { createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const BOM = '\uFEFF';

function csvForm(content, name = 'catalogo.csv', type = 'text/csv') {
  const form = new FormData();
  form.append('file', new Blob([content], { type }), name);
  return form;
}

describe('RF-017 catalog CSV import', () => {
  let server;
  let cookie;

  const importCsv = (catalogKey, content, ...file) =>
    api(server, 'POST', `/catalogs/${catalogKey}/imports`, {
      cookie,
      form: csvForm(content, ...file),
    });
  const count = (collection) => server.db.collection(collection).countDocuments();

  before(async () => {
    server = await startTestServer();
    const users = await createUsersOfEveryRole(server.db);
    cookie = await loginAs(server, users.admin);
  });
  after(() => server.close());
  beforeEach(async () => {
    for (const collection of ['sfiaAreas', 'topics', 'certifyingBodies']) {
      await server.db.collection(collection).deleteMany({});
    }
  });

  it('CA1 creates one item per row from "nombre,descripcion" with BOM, quotes and blank lines', async () => {
    const content = `${BOM}nombre,descripcion\r\nDesarrollo de software,"Diseño, construcción y prueba"\r\n\r\n  Ciencia de datos  ,\r\nRedes,Infraestructura\r\n`;
    const { status, body } = await importCsv('sfia-areas', content);
    assert.equal(status, 200);
    assert.deepEqual(body, { data: { imported: 3, duplicates: [] } });

    const stored = await server.db
      .collection('sfiaAreas')
      .find()
      .sort({ createdAt: 1, code: 1 })
      .toArray();
    const codes = stored.map((item) => Number(item.code)).sort((a, b) => a - b);
    assert.deepEqual(codes, [codes[0], codes[0] + 1, codes[0] + 2]);
    const byName = Object.fromEntries(stored.map((item) => [item.name, item]));
    assert.equal(byName['Desarrollo de software'].description, 'Diseño, construcción y prueba');
    assert.equal(byName['Ciencia de datos'].description, null); // RN-21
    assert.equal(byName['Ciencia de datos'].nameNormalized, 'ciencia de datos');

    // Los elementos quedan disponibles de inmediato y la numeración manual continúa la secuencia.
    const next = await api(server, 'POST', '/catalogs/sfia-areas', {
      cookie,
      body: { name: 'Otra' },
    });
    assert.equal(Number(next.body.data.code), codes[2] + 1);
  });

  it('CA1 imports "nombre,descripcion" into topics and "codigo,nombre" into certifying bodies', async () => {
    const topics = await importCsv('topics', 'nombre,descripcion\nBases de datos,SQL\n');
    assert.equal(topics.body.data.imported, 1);

    const bodies = await importCsv(
      'certifying-bodies',
      'codigo,nombre\naws,Amazon Web Services\nCISCO,Cisco\n',
    );
    assert.deepEqual(bodies.body, { data: { imported: 2, duplicates: [] } });
    const stored = await server.db.collection('certifyingBodies').distinct('code');
    assert.deepEqual(stored.sort(), ['AWS', 'CISCO']);
  });

  it('CA2 rejects the whole file when the headers are different', async () => {
    for (const content of ['name,description\nRedes,x\n', 'codigo,nombre\n1,Redes\n', '']) {
      const { status, body } = await importCsv('sfia-areas', content);
      assert.equal(status, 422);
      assert.equal(body.code, 'csv_invalid');
      assert.equal(body.errors.length, 1);
      const [error] = body.errors;
      assert.deepEqual(
        { row: error.row, field: error.field, code: error.code, format: error.params.format },
        { row: 1, field: 'file', code: 'invalid_format', format: 'csv_header' },
      );
      assert.deepEqual(error.params.expected, ['nombre', 'descripcion']);
    }
    assert.equal(await count('sfiaAreas'), 0);
  });

  it('CA2 rejects the whole file when a row lacks the required field and names row and field', async () => {
    const content = 'nombre,descripcion\nRedes,ok\n,sin nombre\nDatos,ok\n   ,otra\n';
    const { status, body } = await importCsv('topics', content);
    assert.equal(status, 422);
    assert.equal(body.code, 'csv_invalid');
    assert.deepEqual(
      body.errors.map(({ row, field, code }) => ({ row, field, code })),
      [
        { row: 3, field: 'name', code: 'required' },
        { row: 5, field: 'name', code: 'required' },
      ],
    );
    assert.equal(await count('topics'), 0);

    const noCode = await importCsv('certifying-bodies', 'codigo,nombre\n,Amazon\n');
    assert.deepEqual(
      noCode.body.errors.map(({ row, field, code }) => ({ row, field, code })),
      [{ row: 2, field: 'code', code: 'required' }],
    );
  });

  it('CA2 rejects rows with a wrong number of columns or values over the limits', async () => {
    const columns = await importCsv('topics', 'nombre,descripcion\nRedes\nDatos,a,b\n');
    assert.equal(columns.status, 422);
    assert.deepEqual(
      columns.body.errors.map(({ row, code, params }) => ({ row, code, format: params.format })),
      [
        { row: 2, code: 'invalid_format', format: 'csv_columns' },
        { row: 3, code: 'invalid_format', format: 'csv_columns' },
      ],
    );

    const tooLong = await importCsv(
      'topics',
      `nombre,descripcion\nRedes,ok\n${'a'.repeat(121)},x\n`,
    );
    assert.equal(tooLong.status, 422);
    assert.deepEqual(
      tooLong.body.errors.map(({ row, field, code }) => ({ row, field, code })),
      [{ row: 3, field: 'name', code: 'max_length' }],
    );
    assert.equal(await count('topics'), 0);
  });

  it('CA3 skips and reports rows duplicated in the catalog or inside the file', async () => {
    await createCatalogItem(server.db, 'topics', {
      code: '900',
      name: 'Bases de datos',
      description: null,
    });
    const content =
      'nombre,descripcion\nBASES DE DATOS,repetida\nDiseño ágil,\nDISENO AGIL,repetida en el archivo\nRedes,\n';
    const { status, body } = await importCsv('topics', content);
    assert.equal(status, 200);
    assert.deepEqual(body.data, {
      imported: 2,
      duplicates: [
        { row: 2, value: 'BASES DE DATOS' },
        { row: 4, value: 'DISENO AGIL' },
      ],
    });
    assert.equal(await count('topics'), 3);

    await createCatalogItem(server.db, 'certifyingBodies', { code: 'AWS', name: 'Amazon' });
    const bodies = await importCsv(
      'certifying-bodies',
      'codigo,nombre\naws,Otro nombre\nNEW,AMAZON\nOK,Cisco\n',
    );
    assert.deepEqual(bodies.body.data, {
      imported: 1,
      duplicates: [
        { row: 2, value: 'AWS' },
        { row: 3, value: 'AMAZON' },
      ],
    });
  });

  it('CA2 rejects a file that is not a CSV', async () => {
    const pdf = await importCsv('topics', '%PDF-1.7', 'temas.pdf', 'application/pdf');
    assert.equal(pdf.status, 415);
    assert.equal(pdf.body.code, 'file_type_not_allowed');
    assert.deepEqual(pdf.body.errors[0].params, { allowed: ['.csv'] });

    const renamed = await importCsv(
      'topics',
      'nombre,descripcion\nRedes,x\n',
      'temas.csv',
      'image/png',
    );
    assert.equal(renamed.status, 415);

    // Contenido binario con extensión .csv: no es UTF-8.
    const binary = await importCsv(
      'topics',
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00]),
    );
    assert.equal(binary.status, 422);
    assert.equal(binary.body.code, 'csv_invalid');
    assert.equal(binary.body.errors[0].params.format, 'utf-8');

    const missing = await api(server, 'POST', '/catalogs/topics/imports', {
      cookie,
      form: new FormData(),
    });
    assert.equal(missing.status, 422);
    assert.deepEqual(missing.body.errors, [{ field: 'file', code: 'required' }]);
    assert.equal(await count('topics'), 0);
  });

  it('PV-23 rejects a file over 1 MB', async () => {
    const content = `nombre,descripcion\n${'Redes,descripción larga de relleno\n'.repeat(40_000)}`;
    assert.ok(Buffer.byteLength(content) > 1024 * 1024);
    const { status, body } = await importCsv('topics', content);
    assert.equal(status, 413);
    assert.equal(body.code, 'file_too_large');
    assert.equal(await count('topics'), 0);
  });

  it('answers 404 import_not_supported for catalogs without CSV import', async () => {
    const keys = ['schools', 'degree-programs', 'learning-methodologies', 'certifications'];
    for (const key of keys) {
      const { status, body } = await importCsv(key, 'nombre,descripcion\nRedes,x\n');
      assert.equal(status, 404, key);
      assert.equal(body.code, 'import_not_supported');
    }
    const unknown = await importCsv('unknown', 'nombre,descripcion\nRedes,x\n');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'not_found');
  });

  it('CA4, RNF-018 processes 1 000 rows in 10 seconds or less', async () => {
    const rows = Array.from(
      { length: 1000 },
      (_, index) => `Área número ${index + 1},Descripción ${index + 1}`,
    );
    const startedAt = performance.now();
    const { status, body } = await importCsv(
      'sfia-areas',
      `nombre,descripcion\n${rows.join('\n')}\n`,
    );
    const elapsedMs = performance.now() - startedAt;

    assert.equal(status, 200);
    assert.deepEqual(body.data, { imported: 1000, duplicates: [] });
    assert.ok(elapsedMs <= 10_000, `tardó ${Math.round(elapsedMs)} ms`);
    assert.equal(await count('sfiaAreas'), 1000);
    assert.equal((await server.db.collection('sfiaAreas').distinct('code')).length, 1000);
  });
});
