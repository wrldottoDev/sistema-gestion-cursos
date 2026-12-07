import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createCatalogItem, createSchool } from '../../support/catalog-fixtures.js';
import { createUser, createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const NON_ADMIN_ROLES = ['curriculum', 'director', 'rector', 'viceRector'];

/** Arranca el servidor con un usuario por rol y la cookie de cada uno. */
async function startWithSessions() {
  const server = await startTestServer();
  const users = await createUsersOfEveryRole(server.db);
  const cookies = {};
  for (const [name, user] of Object.entries(users)) cookies[name] = await loginAs(server, user);
  return { server, users, cookies };
}

describe('RF-008, RN-05 catalog access control', () => {
  let server;
  let cookies;
  let topic;

  before(async () => {
    ({ server, cookies } = await startWithSessions());
    topic = await createCatalogItem(server.db, 'topics', { code: '1', description: null });
  });
  after(() => server.close());

  it('answers 401 without a session', async () => {
    const requests = [
      ['GET', '/catalogs/topics'],
      ['GET', '/catalogs/currencies'],
      ['GET', `/catalogs/topics/${topic.id}`],
      ['POST', '/catalogs/topics'],
      ['PATCH', `/catalogs/topics/${topic.id}`],
      ['DELETE', `/catalogs/topics/${topic.id}`],
      ['POST', '/catalogs/topics/imports'],
    ];
    for (const [method, path] of requests) {
      const { status, body } = await api(server, method, path, {
        body: method === 'GET' || method === 'DELETE' ? undefined : { name: 'X' },
      });
      assert.equal(status, 401, `${method} ${path}`);
      assert.equal(body.code, 'unauthenticated');
    }
  });

  for (const role of NON_ADMIN_ROLES) {
    it(`RF-010 CA5 answers 403 to ${role} on every write and keeps the data`, async () => {
      const cookie = cookies[role];
      const writes = [
        ['POST', '/catalogs/topics', { name: 'Intento' }],
        ['PATCH', `/catalogs/topics/${topic.id}`, { name: 'Intento' }],
        ['DELETE', `/catalogs/topics/${topic.id}`, undefined],
        ['POST', '/catalogs/topics/imports', { name: 'Intento' }],
      ];
      for (const [method, path, body] of writes) {
        const response = await api(server, method, path, { cookie, body });
        assert.equal(response.status, 403, `${method} ${path}`);
        assert.equal(response.body.code, 'forbidden');
      }
      assert.equal(await server.db.collection('topics').countDocuments(), 1);
    });

    it(`lets ${role} read catalogs for the course forms`, async () => {
      const cookie = cookies[role];
      const list = await api(server, 'GET', '/catalogs/topics', { cookie });
      assert.equal(list.status, 200);
      assert.equal(list.body.data[0].id, topic.id);
      assert.equal(
        (await api(server, 'GET', `/catalogs/topics/${topic.id}`, { cookie })).status,
        200,
      );
      assert.equal((await api(server, 'GET', '/catalogs/modalities', { cookie })).status, 200);
    });
  }
});

describe('RF-012 CA3, RF-014 fixed catalogs', () => {
  let server;
  let cookie;

  before(async () => {
    const context = await startWithSessions();
    server = context.server;
    cookie = context.cookies.admin;
  });
  after(() => server.close());

  const expected = {
    'course-statuses': ['draft', 'in_development', 'approved', 'in_production', 'inactive'],
    'complexity-levels': ['basic', 'intermediate', 'advanced', 'certification', 'variable'],
    modalities: ['in_person', 'online_synchronous', 'online_asynchronous', 'hybrid'],
    currencies: ['CRC', 'USD'],
  };

  for (const [key, values] of Object.entries(expected)) {
    it(`serves ${key} in the ERS order and answers 405 to any write`, async () => {
      const list = await api(server, 'GET', `/catalogs/${key}`, { cookie });
      assert.equal(list.status, 200);
      assert.deepEqual(
        list.body.data,
        values.map((value) => ({ id: value, value })),
      );
      const one = await api(server, 'GET', `/catalogs/${key}/${values[0]}`, { cookie });
      assert.deepEqual(one.body.data, { id: values[0], value: values[0] });
      assert.equal((await api(server, 'GET', `/catalogs/${key}/otro`, { cookie })).status, 404);

      const writes = [
        ['POST', `/catalogs/${key}`, { name: 'Nuevo' }],
        ['PATCH', `/catalogs/${key}/${values[0]}`, { name: 'Renombrado' }],
        ['DELETE', `/catalogs/${key}/${values[0]}`, undefined],
        ['POST', `/catalogs/${key}/imports`, { name: 'Nuevo' }],
      ];
      for (const [method, path, body] of writes) {
        const response = await api(server, method, path, { cookie, body });
        assert.equal(response.status, 405, `${method} ${path}`);
        assert.equal(response.body.code, 'method_not_allowed');
      }
    });
  }
});

describe('RF-015, RN-27 catalog item deletion', () => {
  let server;
  let cookie;

  before(async () => {
    const context = await startWithSessions();
    server = context.server;
    cookie = context.cookies.admin;
  });
  after(() => server.close());

  it('CA2 keeps a school used by a director or a degree program and reports how many use it', async () => {
    const school = await createSchool(server.db);
    await createUser(server.db, { role: 'school_director', schoolId: school._id });
    const program = await createCatalogItem(server.db, 'degreePrograms', {
      code: 'USO',
      schoolId: school._id,
    });

    const inUse = await api(server, 'DELETE', `/catalogs/schools/${school.id}`, { cookie });
    assert.equal(inUse.status, 409);
    assert.equal(inUse.body.code, 'catalog_item_in_use');
    assert.deepEqual(inUse.body.errors, [
      { field: 'schoolId', code: 'catalog_item_in_use', params: { count: 2 } },
    ]);
    assert.equal(
      (await api(server, 'GET', `/catalogs/schools/${school.id}`, { cookie })).status,
      200,
    );

    // CA1: la carrera sin uso se elimina; la escuela sigue en uso por su Director.
    const removed = await api(server, 'DELETE', `/catalogs/degree-programs/${program.id}`, {
      cookie,
    });
    assert.equal(removed.status, 204);
    const still = await api(server, 'DELETE', `/catalogs/schools/${school.id}`, { cookie });
    assert.equal(still.body.errors[0].params.count, 1);
  });

  it('CA1 deletes an unused item', async () => {
    const school = await createSchool(server.db);
    const { status } = await api(server, 'DELETE', `/catalogs/schools/${school.id}`, { cookie });
    assert.equal(status, 204);
    assert.equal(await server.db.collection('schools').countDocuments({ _id: school._id }), 0);
  });

  it('RF-013 CA3 always offers "No tiene" and never lets it be edited or deleted', async () => {
    const list = await api(server, 'GET', '/catalogs/certifications', { cookie });
    const none = list.body.data.find((item) => item.systemKey === 'none');
    assert.equal(none.name, 'No tiene');

    const edited = await api(server, 'PATCH', `/catalogs/certifications/${none.id}`, {
      cookie,
      body: { name: 'Ninguna' },
    });
    assert.equal(edited.status, 405);
    assert.equal(edited.body.code, 'method_not_allowed');
    const removed = await api(server, 'DELETE', `/catalogs/certifications/${none.id}`, { cookie });
    assert.equal(removed.status, 405);

    const stored = await server.db.collection('certifications').findOne({ systemKey: 'none' });
    assert.equal(stored.name, 'No tiene');

    // Otra certificación no puede usar el nombre del elemento de sistema.
    const copy = await api(server, 'POST', '/catalogs/certifications', {
      cookie,
      body: { name: 'NO TIENE' },
    });
    assert.equal(copy.status, 409);
    const other = await api(server, 'POST', '/catalogs/certifications', {
      cookie,
      body: { name: 'Scrum Fundamentals' },
    });
    assert.equal(other.body.data.systemKey, null);
  });
});
