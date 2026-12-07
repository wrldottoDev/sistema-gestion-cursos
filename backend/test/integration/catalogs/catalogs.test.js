import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { createCatalogItem, createSchool } from '../../support/catalog-fixtures.js';
import { createUsersOfEveryRole, validUserInput } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const fieldCodes = (body) => body.errors.map((error) => `${error.field}:${error.code}`).sort();

/** Arranca el servidor con un usuario por rol y la cookie de cada uno. */
async function startWithSessions() {
  const server = await startTestServer();
  const users = await createUsersOfEveryRole(server.db);
  const cookies = {};
  for (const [name, user] of Object.entries(users)) cookies[name] = await loginAs(server, user);
  return { server, users, cookies };
}

describe('RF-010 to RF-013 catalog item administration', () => {
  let server;
  let cookie;
  let school;

  before(async () => {
    const context = await startWithSessions();
    server = context.server;
    cookie = context.cookies.admin;
    school = await createSchool(server.db);
  });
  after(() => server.close());

  const cases = [
    { key: 'schools', input: () => ({ code: 'soft', name: 'Escuela de Software' }), code: 'SOFT' },
    {
      key: 'degree-programs',
      input: () => ({ code: 'ISW-BACH', name: 'Bachillerato en Software', schoolId: school.id }),
      code: 'ISW-BACH',
    },
    { key: 'sfia-areas', input: () => ({ name: 'Desarrollo de software' }), code: '1' },
    { key: 'topics', input: () => ({ name: 'Bases de datos', description: 'SQL' }), code: '1' },
    {
      key: 'learning-methodologies',
      input: () => ({ code: 'ABP', name: 'Aprendizaje por proyectos', description: 'Proyecto' }),
      code: 'ABP',
    },
    {
      key: 'certifying-bodies',
      input: () => ({ code: 'AWS', name: 'Amazon Web Services' }),
      code: 'AWS',
    },
    { key: 'certifications', input: () => ({ name: 'Cisco CCNA' }), code: undefined },
  ];

  for (const { key, input, code } of cases) {
    it(`CA1 to CA3 creates, reads, lists, updates and deletes an item of ${key}`, async () => {
      const created = await api(server, 'POST', `/catalogs/${key}`, { cookie, body: input() });
      assert.equal(created.status, 201);
      const { id } = created.body.data;
      assert.equal(created.headers.get('location'), `/api/v1/catalogs/${key}/${id}`);
      assert.equal(created.body.data.code, code);
      assert.equal(created.body.data.name, input().name);
      assert.equal(created.body.data._id, undefined);
      assert.equal(created.body.data.nameNormalized, undefined);
      if (key === 'degree-programs') assert.equal(created.body.data.schoolId, school.id);
      if (key === 'sfia-areas') assert.equal(created.body.data.description, null); // RN-21

      const found = await api(server, 'GET', `/catalogs/${key}/${id}`, { cookie });
      assert.equal(found.status, 200);
      assert.deepEqual(found.body.data, created.body.data);

      const updated = await api(server, 'PATCH', `/catalogs/${key}/${id}`, {
        cookie,
        body: { name: '  Nombre actualizado  ' },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.body.data.name, 'Nombre actualizado');
      assert.equal(updated.body.data.code, code);

      const list = await api(server, 'GET', `/catalogs/${key}?q=ACTUALIZADO`, { cookie });
      assert.equal(list.status, 200);
      assert.deepEqual(
        list.body.data.map((item) => item.id),
        [id],
      );
      assert.equal(list.body.meta.total, 1);

      const removed = await api(server, 'DELETE', `/catalogs/${key}/${id}`, { cookie });
      assert.equal(removed.status, 204);
      assert.equal((await api(server, 'GET', `/catalogs/${key}/${id}`, { cookie })).status, 404);
    });
  }

  it('RF-012 CA1 generates consecutive numeric codes per catalog and rejects a code from the client', async () => {
    const codes = [];
    for (const name of ['Redes', 'Nube', 'Datos']) {
      const { body } = await api(server, 'POST', '/catalogs/topics', { cookie, body: { name } });
      codes.push(Number(body.data.code));
    }
    assert.deepEqual(codes, [codes[0], codes[0] + 1, codes[0] + 2]);

    const manual = await api(server, 'POST', '/catalogs/topics', {
      cookie,
      body: { code: '99', name: 'Con código' },
    });
    assert.equal(manual.status, 422);
    assert.deepEqual(manual.body.errors, [{ field: 'code', code: 'read_only_field' }]);
  });

  it('CA4 answers 422 with one error per invalid field', async () => {
    const school422 = await api(server, 'POST', '/catalogs/schools', { cookie, body: {} });
    assert.equal(school422.status, 422);
    assert.equal(school422.body.code, 'validation_failed');
    assert.deepEqual(fieldCodes(school422.body), ['code:required', 'name:required']);

    const badCode = await api(server, 'POST', '/catalogs/schools', {
      cookie,
      body: { code: 'ESCUELA1', name: 'Escuela con código inválido' },
    });
    assert.deepEqual(fieldCodes(badCode.body), ['code:invalid_format']);

    // RF-012 CA2: la descripción es obligatoria en metodologías y opcional en SFIA y temáticas (RN-21).
    const methodology = await api(server, 'POST', '/catalogs/learning-methodologies', {
      cookie,
      body: { code: 'X1', name: 'Sin descripción', description: '   ' },
    });
    assert.deepEqual(fieldCodes(methodology.body), ['description:required']);

    const tooLong = await api(server, 'POST', '/catalogs/topics', {
      cookie,
      body: { name: 'a'.repeat(121), description: 'b'.repeat(501) },
    });
    assert.deepEqual(fieldCodes(tooLong.body), ['description:max_length', 'name:max_length']);

    const blankOnEdit = await api(server, 'PATCH', `/catalogs/schools/${school.id}`, {
      cookie,
      body: { name: '' },
    });
    assert.deepEqual(fieldCodes(blankOnEdit.body), ['name:required']);
  });

  it('rejects mass assignment, non text values and malformed bodies', async () => {
    const unknown = await api(server, 'POST', '/catalogs/certifications', {
      cookie,
      body: { name: 'Otra', systemKey: 'none', nameNormalized: 'x', color: 'rojo' },
    });
    assert.equal(unknown.status, 422);
    assert.deepEqual(fieldCodes(unknown.body), [
      'color:unknown_field',
      'nameNormalized:read_only_field',
      'systemKey:read_only_field',
    ]);

    const operator = await api(server, 'POST', '/catalogs/topics', {
      cookie,
      body: { name: { $ne: null } },
    });
    assert.equal(operator.status, 422);
    assert.deepEqual(fieldCodes(operator.body), ['name:invalid_format']);

    const array = await api(server, 'POST', '/catalogs/topics', { cookie, body: [] });
    assert.equal(array.status, 400);
  });

  it('RF-011 CA3 requires an existing school for a degree program', async () => {
    for (const schoolId of [new ObjectId().toString(), 'no-es-id']) {
      const { status, body } = await api(server, 'POST', '/catalogs/degree-programs', {
        cookie,
        body: { code: 'XX', name: `Carrera ${schoolId}`, schoolId },
      });
      assert.equal(status, 422);
      assert.deepEqual(fieldCodes(body), ['schoolId:invalid_reference']);
    }
    const missing = await api(server, 'POST', '/catalogs/degree-programs', {
      cookie,
      body: { code: 'XX', name: 'Carrera sin escuela' },
    });
    assert.deepEqual(fieldCodes(missing.body), ['schoolId:required']);

    const program = await createCatalogItem(server.db, 'degreePrograms', {
      code: 'MOV',
      schoolId: school._id,
    });
    const moved = await api(server, 'PATCH', `/catalogs/degree-programs/${program.id}`, {
      cookie,
      body: { schoolId: new ObjectId().toString() },
    });
    assert.deepEqual(fieldCodes(moved.body), ['schoolId:invalid_reference']);
  });

  it('CA4 rejects a duplicated name ignoring case and accents, and a duplicated code', async () => {
    await createCatalogItem(server.db, 'certifyingBodies', { code: 'PMI', name: 'Gestión Ágil' });
    const other = await createCatalogItem(server.db, 'certifyingBodies', {
      code: 'ISO',
      name: 'Organización ISO',
    });

    const sameName = await api(server, 'POST', '/catalogs/certifying-bodies', {
      cookie,
      body: { code: 'NEW', name: 'GESTION  AGIL' },
    });
    assert.equal(sameName.status, 409);
    assert.equal(sameName.body.code, 'duplicate_value');
    assert.deepEqual(sameName.body.errors, [{ field: 'name', code: 'duplicate_value' }]);

    const sameCode = await api(server, 'POST', '/catalogs/certifying-bodies', {
      cookie,
      body: { code: 'pmi', name: 'Otro nombre' },
    });
    assert.equal(sameCode.status, 409);
    assert.deepEqual(sameCode.body.errors, [{ field: 'code', code: 'duplicate_value' }]);

    const renamed = await api(server, 'PATCH', `/catalogs/certifying-bodies/${other.id}`, {
      cookie,
      body: { name: 'gestión ágil' },
    });
    assert.equal(renamed.status, 409);
    assert.deepEqual(renamed.body.errors, [{ field: 'name', code: 'duplicate_value' }]);

    // Guardar un elemento con su propio nombre y código no es un duplicado.
    const same = await api(server, 'PATCH', `/catalogs/certifying-bodies/${other.id}`, {
      cookie,
      body: { code: 'ISO', name: 'Organización ISO' },
    });
    assert.equal(same.status, 200);
  });

  it('answers 404 for an unknown catalog, a malformed id and a missing item', async () => {
    assert.equal((await api(server, 'GET', '/catalogs/unknown', { cookie })).status, 404);
    assert.equal((await api(server, 'GET', '/catalogs/constructor', { cookie })).status, 404);
    const created = await api(server, 'POST', '/catalogs/unknown', { cookie, body: { name: 'X' } });
    assert.equal(created.status, 404);
    assert.equal(created.body.code, 'not_found');

    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const body = method === 'PATCH' ? { name: 'X' } : undefined;
      const malformed = await api(server, method, '/catalogs/topics/no-es-id', { cookie, body });
      assert.equal(malformed.status, 404, method);
      const missing = await api(server, method, `/catalogs/topics/${new ObjectId()}`, {
        cookie,
        body,
      });
      assert.equal(missing.status, 404, method);
    }
  });

  it('RF-004 CA3 users can only be assigned to an existing school', async () => {
    const missing = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ role: 'school_director', schoolId: new ObjectId().toString() }),
    });
    assert.equal(missing.status, 422);
    assert.deepEqual(fieldCodes(missing.body), ['schoolId:invalid_reference']);
  });
});

describe('RF-016 catalog search, order and pagination', () => {
  let server;
  let cookie;

  before(async () => {
    const context = await startWithSessions();
    server = context.server;
    cookie = context.cookies.admin;
    const names = ['DISENO AGIL', 'Programación web', 'Bases de datos'];
    for (const [index, name] of names.entries()) {
      await createCatalogItem(server.db, 'topics', {
        code: String(index + 9),
        name,
        description: null,
      });
    }
  });
  after(() => server.close());

  const names = (body) => body.data.map((item) => item.name);

  it('CA1 finds by part of the name ignoring case and accents', async () => {
    const query = encodeURIComponent('diseño ágil');
    const { status, body } = await api(server, 'GET', `/catalogs/topics?q=${query}`, { cookie });
    assert.equal(status, 200);
    assert.deepEqual(names(body), ['DISENO AGIL']);

    const partial = await api(server, 'GET', '/catalogs/topics?q=PROGRAMACION', { cookie });
    assert.deepEqual(names(partial.body), ['Programación web']);
  });

  it('CA1 finds by code and treats regular expression characters as text', async () => {
    const byCode = await api(server, 'GET', '/catalogs/topics?q=11', { cookie });
    assert.deepEqual(names(byCode.body), ['Bases de datos']);
    const regex = await api(server, 'GET', '/catalogs/topics?q=.*', { cookie });
    assert.deepEqual(regex.body.data, []);
    assert.equal(regex.body.meta.total, 0);
  });

  it('orders by name by default, by numeric code on request and paginates', async () => {
    const byName = await api(server, 'GET', '/catalogs/topics', { cookie });
    assert.deepEqual(names(byName.body), ['Bases de datos', 'DISENO AGIL', 'Programación web']);
    assert.deepEqual(byName.body.meta, { page: 1, pageSize: 10, total: 3, totalPages: 1 });

    const byCode = await api(server, 'GET', '/catalogs/topics?sort=code', { cookie });
    assert.deepEqual(
      byCode.body.data.map((item) => item.code),
      ['9', '10', '11'],
    );

    const page = await api(server, 'GET', '/catalogs/topics?sort=-name&page=2&pageSize=2', {
      cookie,
    });
    assert.deepEqual(names(page.body), ['Bases de datos']);
    assert.equal(page.body.meta.totalPages, 2);

    const invalid = await api(server, 'GET', '/catalogs/topics?sort=createdAt', { cookie });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'invalid_parameter');
  });

  it('CA2 filters degree programs by school', async () => {
    const [first, second] = [await createSchool(server.db), await createSchool(server.db)];
    await createCatalogItem(server.db, 'degreePrograms', {
      code: 'A1',
      name: 'Carrera A',
      schoolId: first._id,
    });
    await createCatalogItem(server.db, 'degreePrograms', {
      code: 'B1',
      name: 'Carrera B',
      schoolId: second._id,
    });

    const filtered = await api(server, 'GET', `/catalogs/degree-programs?schoolId=${second.id}`, {
      cookie,
    });
    assert.deepEqual(names(filtered.body), ['Carrera B']);
    assert.equal(filtered.body.data[0].schoolId, second.id);

    const all = await api(server, 'GET', '/catalogs/degree-programs', { cookie });
    assert.equal(all.body.meta.total, 2);
    const malformed = await api(server, 'GET', '/catalogs/degree-programs?schoolId=x', { cookie });
    assert.equal(malformed.status, 400);
  });
});
