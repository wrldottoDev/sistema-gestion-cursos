import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { createSchool } from '../../support/catalog-fixtures.js';
import { createUser, createUsersOfEveryRole, validUserInput } from '../../support/fixtures.js';
import { api, loginAs, startTestServer, TEST_PASSWORD } from '../../support/server.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function photoForm(buffer, name = 'foto.png', type = 'image/png') {
  const form = new FormData();
  form.append('photo', new Blob([buffer], { type }), name);
  return form;
}

describe('RF-003, RF-004 user registration', () => {
  let server;
  let users;
  let cookie;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    await createSchool(server.db, { _id: users.director.schoolId });
    cookie = await loginAs(server, users.admin);
  });
  after(() => server.close());

  it('CA1 creates a user, stores only the hash and lets them sign in', async () => {
    const input = validUserInput({ email: 'Nueva.Persona@UCENFOTEC.ac.cr' });
    const { status, body, headers } = await api(server, 'POST', '/users', { cookie, body: input });
    assert.equal(status, 201);
    assert.equal(headers.get('location'), `/api/v1/users/${body.data.id}`);
    assert.equal(body.data.email, 'nueva.persona@ucenfotec.ac.cr');
    assert.equal(body.data.passwordHash, undefined);
    assert.equal(body.data.password, undefined);
    assert.equal(typeof body.data.age, 'number');

    const stored = await server.db.collection('users').findOne({ _id: new ObjectId(body.data.id) });
    assert.match(stored.passwordHash, /^pbkdf2_sha256\$600000\$/);
    assert.ok(stored.birthDate instanceof Date);

    const login = await api(server, 'POST', '/auth/login', {
      body: { email: 'nueva.persona@ucenfotec.ac.cr', password: input.password },
    });
    assert.equal(login.status, 200);
  });

  it('CA2 rejects a duplicated email or national id and names the field', async () => {
    const email = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ email: users.rector.email }),
    });
    assert.equal(email.status, 409);
    assert.deepEqual(email.body.errors, [{ field: 'email', code: 'duplicate_value' }]);

    const nationalId = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ nationalId: users.rector.nationalId }),
    });
    assert.deepEqual(nationalId.body.errors, [{ field: 'nationalId', code: 'duplicate_value' }]);
  });

  it('CA4 and CA5 answer 422 with one error per invalid field', async () => {
    const { status, body } = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({
        birthDate: '2015-01-01',
        password: 'sinmayuscula1',
        phone: '123',
        nationalId: '12-34',
      }),
    });
    assert.equal(status, 422);
    assert.equal(body.code, 'validation_failed');
    assert.deepEqual(body.errors.map((error) => `${error.field}:${error.code}`).sort(), [
      'birthDate:age_out_of_range',
      'nationalId:invalid_format',
      'password:password_policy',
      'phone:invalid_format',
    ]);
  });

  it('RN-03 rejects a second admin, rector or vice rector', async () => {
    for (const role of ['admin', 'rector', 'vice_rector']) {
      const { status, body } = await api(server, 'POST', '/users', {
        cookie,
        body: validUserInput({ role }),
      });
      assert.equal(status, 409, role);
      assert.deepEqual(body.errors, [{ field: 'role', code: 'unique_role_taken' }]);
    }
  });

  it('RF-004 CA3 requires a school for a director and allows one director per school', async () => {
    const missing = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ role: 'school_director' }),
    });
    assert.deepEqual(
      missing.body.errors.map((error) => `${error.field}:${error.code}`),
      ['schoolId:required'],
    );

    const malformed = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ role: 'school_director', schoolId: 'no-es-id' }),
    });
    assert.equal(malformed.body.errors[0].code, 'invalid_reference');

    const taken = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({
        role: 'school_director',
        schoolId: users.director.schoolId.toString(),
      }),
    });
    assert.equal(taken.status, 409);
    assert.deepEqual(taken.body.errors, [{ field: 'schoolId', code: 'duplicate_value' }]);

    const created = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({
        role: 'school_director',
        schoolId: (await createSchool(server.db)).id,
      }),
    });
    assert.equal(created.status, 201);
  });

  it('rejects mass assignment and non text values', async () => {
    const system = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ passwordHash: 'x', isAdmin: true }),
    });
    assert.equal(system.status, 422);
    assert.deepEqual(system.body.errors, [
      { field: 'passwordHash', code: 'read_only_field' },
      { field: 'isAdmin', code: 'unknown_field' },
    ]);

    const operator = await api(server, 'POST', '/users', {
      cookie,
      body: validUserInput({ email: { $ne: null } }),
    });
    assert.equal(operator.status, 422);
  });
});

describe('RF-005, RF-007 user list, search and edition', () => {
  let server;
  let users;
  let cookie;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    await createUser(server.db, {
      role: 'curriculum_development',
      firstName: 'José',
      lastName: 'Peñaranda Núñez',
    });
    cookie = await loginAs(server, users.admin);
  });
  after(() => server.close());

  it('CA1 lists users with pagination and without sensitive fields', async () => {
    const { status, body } = await api(server, 'GET', '/users?pageSize=2&page=1', { cookie });
    assert.equal(status, 200);
    assert.equal(body.data.length, 2);
    assert.deepEqual(body.meta, { page: 1, pageSize: 2, total: 6, totalPages: 3 });
    assert.ok(
      body.data.every((user) => user.passwordHash === undefined && user.searchText === undefined),
    );
    assert.ok(body.data.every((user) => Number.isInteger(user.age)));

    const beyond = await api(server, 'GET', '/users?page=99', { cookie });
    assert.deepEqual(beyond.body.data, []);
  });

  it('RF-007 CA1 searches without case or accents', async () => {
    const { body } = await api(server, 'GET', `/users?q=${encodeURIComponent('PENARANDA nunez')}`, {
      cookie,
    });
    assert.deepEqual(
      body.data.map((user) => user.lastName),
      ['Peñaranda Núñez'],
    );
    const byId = await api(server, 'GET', `/users?q=${users.rector.nationalId}`, { cookie });
    assert.equal(byId.body.data[0].id, users.rector.id);
  });

  it('RF-007 CA2 combines the role filter with the text and CA3 returns an empty list', async () => {
    const combined = await api(server, 'GET', '/users?role=curriculum_development&q=jose', {
      cookie,
    });
    assert.equal(combined.body.data.length, 1);
    const empty = await api(server, 'GET', '/users?role=rector&q=jose', { cookie });
    assert.deepEqual(empty.body.data, []);
    assert.equal(empty.body.meta.total, 0);
  });

  it('answers 400 for invalid query parameters and ignores regex characters', async () => {
    assert.equal((await api(server, 'GET', '/users?role=superuser', { cookie })).status, 400);
    assert.equal((await api(server, 'GET', '/users?sort=passwordHash', { cookie })).status, 400);
    assert.equal((await api(server, 'GET', '/users?q=(((', { cookie })).status, 200);
  });

  it('CA2 edits a user with the same validations', async () => {
    const edited = await api(server, 'PATCH', `/users/${users.curriculum.id}`, {
      cookie,
      body: { firstName: 'Laura', phone: '70001122' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.data.firstName, 'Laura');
    assert.equal(edited.body.data.phone, '70001122');

    const invalid = await api(server, 'PATCH', `/users/${users.curriculum.id}`, {
      cookie,
      body: { phone: '1' },
    });
    assert.equal(invalid.status, 422);
    assert.equal(invalid.body.errors[0].field, 'phone');

    const found = await api(server, 'GET', '/users?q=laura', { cookie });
    assert.equal(found.body.data[0].id, users.curriculum.id);
  });

  it('CA3 keeps the password when empty and replaces it when provided', async () => {
    await api(server, 'PATCH', `/users/${users.rector.id}`, { cookie, body: { password: '' } });
    assert.equal((await loginAs(server, users.rector)).length > 0, true);

    const changed = await api(server, 'PATCH', `/users/${users.rector.id}`, {
      cookie,
      body: { password: 'Nueva1234' },
    });
    assert.equal(changed.status, 200);
    const oldPassword = await api(server, 'POST', '/auth/login', {
      body: { email: users.rector.email, password: TEST_PASSWORD },
    });
    assert.equal(oldPassword.status, 401);
  });

  it('AUTH-16 and AUTH-22 protect the admin role and revoke sessions on role change', async () => {
    const own = await api(server, 'PATCH', `/users/${users.admin.id}`, {
      cookie,
      body: { role: 'rector' },
    });
    assert.equal(own.status, 409);
    assert.equal(own.body.code, 'self_deletion_forbidden');

    const target = await createUser(server.db, { role: 'curriculum_development' });
    const targetCookie = await loginAs(server, target);
    const changed = await api(server, 'PATCH', `/users/${target.id}`, {
      cookie,
      body: { role: 'school_director', schoolId: (await createSchool(server.db)).id },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.role, 'school_director');
    assert.equal((await api(server, 'GET', '/auth/me', { cookie: targetCookie })).status, 401);

    const back = await api(server, 'PATCH', `/users/${target.id}`, {
      cookie,
      body: { role: 'curriculum_development' },
    });
    assert.equal(back.body.data.schoolId, null);
  });

  it('answers 404 for an unknown or malformed identifier', async () => {
    assert.equal((await api(server, 'GET', `/users/${new ObjectId()}`, { cookie })).status, 404);
    assert.equal((await api(server, 'GET', '/users/abc', { cookie })).status, 404);
  });
});

describe('RF-006 user deletion and photo', () => {
  let server;
  let users;
  let cookie;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    await createSchool(server.db, { _id: users.director.schoolId });
    cookie = await loginAs(server, users.admin);
  });
  after(() => server.close());

  it('CA3 RN-29 the admin cannot delete their own account', async () => {
    const { status, body } = await api(server, 'DELETE', `/users/${users.admin.id}`, { cookie });
    assert.equal(status, 409);
    assert.equal(body.code, 'self_deletion_forbidden');
  });

  it('CA1 deletes the user, who can no longer sign in', async () => {
    const target = await createUser(server.db, { role: 'curriculum_development' });
    const targetCookie = await loginAs(server, target);
    assert.equal((await api(server, 'DELETE', `/users/${target.id}`, { cookie })).status, 204);
    assert.equal(await server.db.collection('users').countDocuments({ _id: target._id }), 0);
    assert.equal((await api(server, 'GET', '/auth/me', { cookie: targetCookie })).status, 401);
    const login = await api(server, 'POST', '/auth/login', {
      body: { email: target.email, password: TEST_PASSWORD },
    });
    assert.equal(login.status, 401);
    assert.equal((await api(server, 'DELETE', `/users/${target.id}`, { cookie })).status, 404);
  });

  it('RF-003 CA3 stores, serves and removes a PNG photo', async () => {
    const path = `/users/${users.rector.id}/photo`;
    assert.equal((await api(server, 'GET', path, { cookie })).status, 404);
    assert.equal((await api(server, 'PUT', path, { cookie, form: photoForm(PNG) })).status, 204);

    const photo = await api(server, 'GET', path, { cookie });
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    const detail = await api(server, 'GET', `/users/${users.rector.id}`, { cookie });
    assert.equal(detail.body.data.hasPhoto, true);

    assert.equal((await api(server, 'DELETE', path, { cookie })).status, 204);
    assert.equal((await api(server, 'GET', path, { cookie })).status, 404);
    assert.equal(await server.db.collection('files.files').countDocuments(), 0);
  });

  it('RN-20 rejects a GIF, a renamed file and 500 KB plus one byte', async () => {
    const path = `/users/${users.rector.id}/photo`;
    const gif = await api(server, 'PUT', path, {
      cookie,
      form: photoForm(Buffer.from('GIF89a'), 'foto.gif', 'image/gif'),
    });
    assert.equal(gif.status, 415);
    assert.equal(gif.body.code, 'file_type_not_allowed');

    const renamed = await api(server, 'PUT', path, {
      cookie,
      form: photoForm(Buffer.from('MZ ejecutable'), 'foto.png'),
    });
    assert.equal(renamed.status, 415);

    const exact = Buffer.concat([PNG, Buffer.alloc(500 * 1024 - PNG.length)]);
    assert.equal((await api(server, 'PUT', path, { cookie, form: photoForm(exact) })).status, 204);
    const tooBig = await api(server, 'PUT', path, {
      cookie,
      form: photoForm(Buffer.concat([exact, Buffer.alloc(1)])),
    });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.body.code, 'file_too_large');
  });
});

describe('RN-04 only the administrator manages users', () => {
  let server;
  let users;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
  });
  after(() => server.close());

  for (const role of ['curriculum', 'director', 'rector', 'viceRector']) {
    it(`${role} gets 403 on every users endpoint`, async () => {
      const cookie = await loginAs(server, users[role]);
      const requests = [
        ['GET', '/users'],
        ['POST', '/users', { body: validUserInput() }],
        ['GET', `/users/${users.admin.id}`],
        ['PATCH', `/users/${users[role].id}`, { body: { role: 'admin' } }],
        ['DELETE', `/users/${users.admin.id}`],
        ['GET', `/users/${users.admin.id}/photo`],
      ];
      for (const [method, path, options] of requests) {
        const response = await api(server, method, path, { cookie, ...options });
        assert.equal(response.status, 403, `${method} ${path}`);
        assert.equal(response.body.code, 'forbidden');
      }
    });
  }
});
