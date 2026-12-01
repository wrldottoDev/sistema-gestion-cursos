import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import {
  completeCourseInput,
  createCourseCatalogs,
  createSchoolWithDirector,
  insertCourse,
} from '../../support/course-fixtures.js';
import { createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const fieldCodes = (body) => body.errors.map(({ field, code }) => `${field}:${code}`).sort();
const findStored = (server, id) =>
  server.db.collection('courses').findOne({ _id: new ObjectId(id) });

describe('RF-018 course creation as draft', () => {
  let server;
  let school;
  let director;
  let cookie;

  before(async () => {
    server = await startTestServer();
    ({ school, director } = await createSchoolWithDirector(server.db));
    cookie = await loginAs(server, director);
  });
  after(() => server.close());

  it('CA1 creates the draft in the school of the director profile', async () => {
    const { status, body, headers } = await api(server, 'POST', '/courses', {
      cookie,
      body: { code: 'WEB-101', name: '  Programación web  ' },
    });
    assert.equal(status, 201);
    assert.equal(headers.get('location'), `/api/v1/courses/${body.data.id}`);
    const course = body.data;
    assert.equal(course.schoolId, school.id);
    assert.equal(course.status, 'draft');
    assert.equal(course.name, 'Programación web');
    assert.equal(course.codeRequested, false);
    assert.equal(course.codeValidated, false);
    assert.equal(course.createdBy, director.id);
    assert.equal(course.createdByName, `${director.firstName} ${director.lastName}`);
    assert.match(course.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.deepEqual(
      course.statusHistory.map(({ from, to, by }) => ({ from, to, by })),
      [{ from: null, to: 'draft', by: director.id }],
    );

    const stored = await findStored(server, course.id);
    assert.equal(stored.searchText, 'web-101 programacion web');
    assert.ok(stored.schoolId.equals(school._id));
  });

  it('API-20 answers every known field with null or [] and never searchText or _id', async () => {
    const { body } = await api(server, 'POST', '/courses', {
      cookie,
      body: { code: 'WEB-102', name: 'Campos conocidos' },
    });
    assert.deepEqual(Object.keys(body.data).sort(), [
      'approvedAt',
      'approvedBy',
      'attachments',
      'belongsToProgram',
      'certificationId',
      'certifyingBodyId',
      'classHours',
      'code',
      'codeHistory',
      'codeRequested',
      'codeValidated',
      'competency',
      'complexityLevel',
      'createdAt',
      'createdBy',
      'createdByName',
      'credits',
      'currency',
      'deactivatedAt',
      'deactivatedBy',
      'desiredPrerequisites',
      'ecommerce',
      'entryProfile',
      'exitProfile',
      'extraClassHours',
      'id',
      'keywords',
      'learningMethodologyId',
      'longDescription',
      'metaDescription',
      'metadata',
      'metadataUpdatedAt',
      'modality',
      'name',
      'powerCampusName',
      'productionAt',
      'programName',
      'requiredPrerequisites',
      'schoolId',
      'sfiaAreaId',
      'shortDescription',
      'specificCapabilities',
      'status',
      'statusHistory',
      'submittedAt',
      'topicId',
      'totalHours',
      'updatedAt',
    ]);
    assert.equal(body.data.topicId, null);
    assert.equal(body.data.totalHours, null);
    assert.deepEqual(body.data.keywords, []);
    assert.deepEqual(body.data.attachments, []);
  });

  it('CA2 does not require the code when it is requested from curriculum development (RN-07)', async () => {
    const requested = await api(server, 'POST', '/courses', {
      cookie,
      body: { codeRequested: true, name: 'Introducción a la ciberseguridad' },
    });
    assert.equal(requested.status, 201);
    assert.equal(requested.body.data.code, null);
    assert.equal(requested.body.data.codeRequested, true);
    assert.equal(Object.hasOwn(await findStored(server, requested.body.data.id), 'code'), false);

    const missing = await api(server, 'POST', '/courses', { cookie, body: { name: 'Sin código' } });
    assert.equal(missing.status, 422);
    assert.deepEqual(fieldCodes(missing.body), ['code:required']);
  });

  it('CA3 rejects a malformed code, a short name and a duplicated code', async () => {
    const malformed = await api(server, 'POST', '/courses', {
      cookie,
      body: { code: 'WEB 101', name: 'ab' },
    });
    assert.equal(malformed.status, 422);
    assert.equal(malformed.body.code, 'validation_failed');
    assert.deepEqual(fieldCodes(malformed.body), ['code:invalid_format', 'name:min_length']);

    const duplicated = await api(server, 'POST', '/courses', {
      cookie,
      body: { code: 'WEB-101', name: 'Otro curso' },
    });
    assert.equal(duplicated.status, 409);
    assert.equal(duplicated.body.code, 'duplicate_value');
    assert.deepEqual(duplicated.body.errors, [{ field: 'code', code: 'duplicate_value' }]);
  });

  it('rejects mass assignment of system fields and unknown fields (SEC-04)', async () => {
    const { status, body } = await api(server, 'POST', '/courses', {
      cookie,
      body: {
        code: 'WEB-150',
        name: 'Asignación masiva',
        status: 'approved',
        schoolId: new ObjectId().toString(),
        codeValidated: true,
        isAdmin: true,
      },
    });
    assert.equal(status, 422);
    assert.deepEqual(fieldCodes(body), [
      'codeValidated:read_only_field',
      'isAdmin:unknown_field',
      'schoolId:read_only_field',
      'status:read_only_field',
    ]);
    assert.equal(await server.db.collection('courses').countDocuments({ code: 'WEB-150' }), 0);
  });

  it('answers 401 without a session', async () => {
    const { status, body } = await api(server, 'POST', '/courses', {
      body: { code: 'WEB-160', name: 'Sin sesión' },
    });
    assert.equal(status, 401);
    assert.equal(body.code, 'unauthenticated');
  });
});

describe('RF-019 to RF-026 saving a draft', () => {
  let server;
  let director;
  let cookie;
  let catalogs;
  let course;

  before(async () => {
    server = await startTestServer();
    ({ director } = await createSchoolWithDirector(server.db));
    catalogs = await createCourseCatalogs(server.db);
    cookie = await loginAs(server, director);
    course = await insertCourse(server.db, { director, code: 'ABC-101', name: 'Borrador' });
  });
  after(() => server.close());

  const patch = (body, id = course.id) => api(server, 'PATCH', `/courses/${id}`, { cookie, body });

  it('RF-019 CA1 and CA3 save partial changes and update the modification date', async () => {
    const { status, body } = await patch({ credits: 4, classHours: 30, extraClassHours: 15 });
    assert.equal(status, 200);
    assert.equal(body.data.credits, 4);
    assert.equal(body.data.totalHours, 45); // RN-16
    assert.equal(body.data.status, 'draft');
    assert.ok(new Date(body.data.updatedAt) > course.updatedAt);

    const stored = await server.db
      .collection('courses')
      .findOne({ _id: course._id, credits: { $type: 'int' }, classHours: { $type: 'int' } });
    assert.ok(stored, 'los enteros se guardan como int');
  });

  it('RF-020 to RF-026 save a complete form and answer it with the API shape', async () => {
    const input = completeCourseInput(catalogs, {
      sfiaAreaId: catalogs.sfiaArea.id,
      certificationId: catalogs.certification.id,
      certifyingBodyId: catalogs.certifyingBody.id,
      currency: 'USD',
      belongsToProgram: true,
      programName: 'Técnico en desarrollo web',
      keywords: [' html ', 'css'],
    });
    const { status, body } = await patch(input);
    assert.equal(status, 200);
    for (const [field, value] of Object.entries({ ...input, keywords: ['html', 'css'] })) {
      assert.deepEqual(body.data[field], value, field);
    }
    const stored = await findStored(server, course.id);
    assert.ok(stored.topicId.equals(catalogs.topic._id));
    assert.equal(stored.ecommerce.startDate.toISOString(), '2027-01-10T06:00:00.000Z');

    const detail = await api(server, 'GET', `/courses/${course.id}`, { cookie });
    assert.deepEqual(detail.body.data.ecommerce, input.ecommerce); // RF-019 CA2
  });

  it('API-20 null empties an optional field and a missing field stays unchanged', async () => {
    const { body } = await patch({ currency: null, sfiaAreaId: null, programName: '  ' });
    assert.equal(body.data.currency, null);
    assert.equal(body.data.sfiaAreaId, null);
    assert.equal(body.data.programName, null);
    assert.equal(body.data.modality, 'hybrid');
    assert.equal(body.data.topicId, catalogs.topic.id);
  });

  it('RF-026 CA2 changes metadataUpdatedAt only when the metadata changes', async () => {
    const first = await patch({ metadata: 'Primera versión' });
    const { metadataUpdatedAt } = first.body.data;
    assert.ok(metadataUpdatedAt);

    const other = await patch({ competency: 'Otra competencia' });
    assert.equal(other.body.data.metadataUpdatedAt, metadataUpdatedAt);
    assert.notEqual(other.body.data.updatedAt, first.body.data.updatedAt);
    const same = await patch({ metadata: 'Primera versión' });
    assert.equal(same.body.data.metadataUpdatedAt, metadataUpdatedAt);

    const changed = await patch({ metadata: 'Segunda versión' });
    assert.ok(new Date(changed.body.data.metadataUpdatedAt) > new Date(metadataUpdatedAt));
  });

  it('RF-021 and RF-022 answer 422 for values out of range and never trim a long text', async () => {
    const tooLong = 'a'.repeat(41);
    const { status, body } = await patch({
      powerCampusName: tooLong,
      shortDescription: 'b'.repeat(251),
      metaDescription: 'c'.repeat(156),
      credits: 'abc',
      classHours: 301,
      modality: 'remote',
      ecommerce: { isOpen: true, startDate: '2027-02-10', endDate: '2027-02-09' },
    });
    assert.equal(status, 422);
    assert.deepEqual(fieldCodes(body), [
      'classHours:out_of_range',
      'credits:not_integer',
      'ecommerce.endDate:date_range_invalid',
      'metaDescription:max_length',
      'modality:invalid_option',
      'powerCampusName:max_length',
      'shortDescription:max_length',
    ]);
    assert.deepEqual(body.errors.find(({ field }) => field === 'powerCampusName').params, {
      max: 40,
      actual: 41,
    });
    assert.equal((await findStored(server, course.id)).powerCampusName, 'PROGRAMACION WEB');

    const atLimit = await patch({ powerCampusName: 'a'.repeat(40), classHours: 300 });
    assert.equal(atLimit.status, 200);
    assert.equal(atLimit.body.data.powerCampusName, 'a'.repeat(40));
  });

  it('RF-020 CA1 rejects references that are not in the catalog', async () => {
    const { status, body } = await patch({
      topicId: new ObjectId().toString(),
      // Un id de otro catálogo tampoco es una certificación válida.
      certificationId: catalogs.topic.id,
      certifyingBodyId: 'no-es-id',
    });
    assert.equal(status, 422);
    assert.deepEqual(fieldCodes(body), ['certifyingBodyId:invalid_reference']);

    const unknown = await patch({
      topicId: new ObjectId().toString(),
      certificationId: catalogs.topic.id,
    });
    assert.deepEqual(fieldCodes(unknown.body), [
      'certificationId:invalid_reference',
      'topicId:invalid_reference',
    ]);
  });

  it('RF-018 CA3 and RN-07 keep the code unique and present unless requested', async () => {
    const other = await insertCourse(server.db, { director });
    const duplicated = await patch({ code: other.code });
    assert.equal(duplicated.status, 409);
    assert.deepEqual(duplicated.body.errors, [{ field: 'code', code: 'duplicate_value' }]);

    const removed = await patch({ code: null });
    assert.deepEqual(fieldCodes(removed.body), ['code:required']);

    const requested = await patch({ code: null, codeRequested: true });
    assert.equal(requested.status, 200);
    assert.equal(requested.body.data.code, null);
    assert.equal((await findStored(server, course.id)).searchText, 'borrador');

    const renamed = await patch({ code: 'ABC-202', codeRequested: false, name: 'Diseño ágil' });
    assert.equal((await findStored(server, course.id)).searchText, 'abc-202 diseno agil');
    assert.equal(renamed.body.data.codeValidated, false);
  });

  it('rejects mass assignment of status, schoolId, codeValidated and other system fields', async () => {
    const { status, body } = await patch({
      status: 'approved',
      schoolId: new ObjectId().toString(),
      codeValidated: true,
      updatedAt: '2020-01-01T00:00:00.000Z',
      totalHours: 999,
      statusHistory: [],
      searchText: 'x',
      $set: { status: 'approved' },
    });
    assert.equal(status, 422);
    assert.deepEqual(fieldCodes(body), [
      '$set:unknown_field',
      'codeValidated:read_only_field',
      'schoolId:read_only_field',
      'searchText:read_only_field',
      'status:read_only_field',
      'statusHistory:read_only_field',
      'totalHours:read_only_field',
      'updatedAt:read_only_field',
    ]);
    const stored = await findStored(server, course.id);
    assert.equal(stored.status, 'draft');
    assert.equal(stored.codeValidated, false);
    assert.ok(stored.schoolId.equals(director.schoolId));
  });

  it('RF-019 CA4 answers 409 when the course is no longer a draft', async () => {
    for (const status of ['in_development', 'approved', 'in_production', 'inactive']) {
      const sent = await insertCourse(server.db, { director, status });
      const result = await patch({ name: 'Cambio tardío' }, sent.id);
      assert.equal(result.status, 409, status);
      assert.equal(result.body.code, 'course_not_editable');
      assert.equal((await findStored(server, sent.id)).name, sent.name);
    }
  });

  it('answers 404 for an unknown or malformed id and 401 without a session', async () => {
    assert.equal((await patch({ name: 'Nada' }, new ObjectId().toString())).status, 404);
    assert.equal((await patch({ name: 'Nada' }, 'abc')).status, 404);
    const anonymous = await api(server, 'PATCH', `/courses/${course.id}`, { body: { name: 'x' } });
    assert.equal(anonymous.status, 401);
  });
});

describe('RF-039 to RF-041 course list, detail and search', () => {
  let server;
  let users;
  let cookies;
  let schoolA;
  let schoolB;
  let directorA;
  let directorB;
  let courses;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    ({ school: schoolA, director: directorA } = await createSchoolWithDirector(server.db));
    ({ school: schoolB, director: directorB } = await createSchoolWithDirector(server.db));
    courses = {
      agile: await insertCourse(server.db, {
        director: directorA,
        code: 'AAA-101',
        name: 'DISENO AGIL',
        updatedAt: new Date('2026-11-01T10:00:00.000Z'),
      }),
      web: await insertCourse(server.db, {
        director: directorA,
        code: 'AAA-102',
        name: 'Programación web',
        status: 'in_development',
        updatedAt: new Date('2026-11-02T10:00:00.000Z'),
      }),
      inactive: await insertCourse(server.db, {
        director: directorA,
        code: 'AAA-103',
        name: 'Curso retirado',
        status: 'inactive',
      }),
      networks: await insertCourse(server.db, {
        director: directorB,
        code: 'BBB-101',
        name: 'Redes (básico) c++',
        status: 'approved',
        updatedAt: new Date('2026-11-03T10:00:00.000Z'),
      }),
    };
    cookies = {
      admin: await loginAs(server, users.admin),
      rector: await loginAs(server, users.rector),
      directorA: await loginAs(server, directorA),
      directorB: await loginAs(server, directorB),
    };
  });
  after(() => server.close());

  const list = (query, cookie = cookies.admin) =>
    api(server, 'GET', `/courses${query}`, { cookie });
  const codes = ({ body }) => body.data.map((course) => course.code);

  it('RF-039 CA1 and CA3 list the courses of every school with their key data', async () => {
    const result = await list('');
    assert.equal(result.status, 200);
    assert.deepEqual(codes(result), ['BBB-101', 'AAA-102', 'AAA-101']); // -updatedAt por defecto
    assert.deepEqual(result.body.meta, { page: 1, pageSize: 10, total: 3, totalPages: 1 });
    assert.deepEqual(result.body.data[0], {
      id: courses.networks.id,
      code: 'BBB-101',
      codeRequested: false,
      codeValidated: true,
      name: 'Redes (básico) c++',
      schoolId: schoolB.id,
      status: 'approved',
      updatedAt: '2026-11-03T10:00:00.000Z',
      submittedAt: courses.networks.submittedAt.toISOString(),
    });
    assert.equal(result.headers.get('cache-control'), 'no-store');
  });

  it('RF-039 CA2 and RF-041 CA3 limit a director to their school even if they ask for another', async () => {
    assert.deepEqual(codes(await list('', cookies.directorA)), ['AAA-102', 'AAA-101']);
    assert.deepEqual(codes(await list(`?schoolId=${schoolB.id}`, cookies.directorA)), [
      'AAA-102',
      'AAA-101',
    ]);
    assert.deepEqual(codes(await list('?q=redes', cookies.directorA)), []);
    assert.deepEqual(codes(await list('', cookies.directorB)), ['BBB-101']);
  });

  it('RF-041 CA1 searches by code or name ignoring case and accents', async () => {
    assert.deepEqual(codes(await list(`?q=${encodeURIComponent('diseño ágil')}`)), ['AAA-101']);
    assert.deepEqual(codes(await list('?q=PROGRAMACION')), ['AAA-102']);
    assert.deepEqual(codes(await list('?q=bbb-1')), ['BBB-101']);
    // Los caracteres especiales de regex se buscan como texto (DB-10).
    assert.deepEqual(codes(await list(`?q=${encodeURIComponent('c++')}`)), ['BBB-101']);
    assert.deepEqual(codes(await list(`?q=${encodeURIComponent('(básico)')}`)), ['BBB-101']);
    assert.deepEqual(codes(await list('?q=.*')), []);
  });

  it('RF-041 CA2 combines the school and status filters', async () => {
    assert.deepEqual(codes(await list(`?schoolId=${schoolA.id}`)), ['AAA-102', 'AAA-101']);
    assert.deepEqual(codes(await list('?status=draft')), ['AAA-101']);
    assert.deepEqual(codes(await list(`?schoolId=${schoolB.id}&status=draft`)), []);
    assert.equal((await list('?status=borrador')).status, 400);
    assert.equal((await list('?schoolId=abc')).status, 400);
    // Express no interpreta operadores en la query: el parámetro desconocido se ignora (API-21).
    assert.deepEqual(codes(await list('?status[$ne]=draft')), ['BBB-101', 'AAA-102', 'AAA-101']);
  });

  it('RF-035 CA1 and CA3 hide inactive courses unless the filter asks for them', async () => {
    assert.ok(!codes(await list('')).includes('AAA-103'));
    assert.deepEqual(codes(await list('?status=inactive')), ['AAA-103']);
    const detail = await api(server, 'GET', `/courses/${courses.inactive.id}`, {
      cookie: cookies.rector,
    });
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.status, 'inactive');
  });

  it('API-14 and API-15 paginate and sort with a whitelist', async () => {
    const page = await list('?sort=code&page=2&pageSize=2');
    assert.deepEqual(codes(page), ['BBB-101']);
    assert.deepEqual(page.body.meta, { page: 2, pageSize: 2, total: 3, totalPages: 2 });
    assert.deepEqual(codes(await list('?sort=-name')), ['BBB-101', 'AAA-102', 'AAA-101']);
    assert.deepEqual((await list('?page=9')).body.data, []);
    const invalid = await list('?sort=searchText');
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, 'invalid_parameter');
    assert.equal((await list('?pageSize=101')).status, 400);
  });

  it('RF-040 CA1 shows the full detail to every role that can see the course', async () => {
    for (const cookie of [cookies.admin, cookies.rector, cookies.directorA]) {
      const { status, body } = await api(server, 'GET', `/courses/${courses.web.id}`, { cookie });
      assert.equal(status, 200);
      assert.equal(body.data.id, courses.web.id);
      assert.equal(body.data.status, 'in_development');
      assert.equal(body.data.statusHistory.length, 2);
    }
    assert.equal((await api(server, 'GET', `/courses/${courses.web.id}`)).status, 401);
  });

  it('RNF-014 and PV-26 expose only the full name of the author', async () => {
    const { body } = await api(server, 'GET', `/courses/${courses.web.id}`, {
      cookie: cookies.rector,
    });
    assert.equal(body.data.createdByName, `${directorA.firstName} ${directorA.lastName}`);
    const text = JSON.stringify(body);
    for (const personal of [
      directorA.email,
      directorA.nationalId,
      directorA.phone,
      'passwordHash',
    ]) {
      assert.ok(!text.includes(personal), personal);
    }
    assert.ok(!text.includes('searchText'));
  });
});

describe('RN-29 and DB-12 public functions used by other modules', () => {
  let server;
  let cookie;
  let director;
  let school;
  let catalogs;

  before(async () => {
    server = await startTestServer();
    const users = await createUsersOfEveryRole(server.db);
    ({ school, director } = await createSchoolWithDirector(server.db));
    catalogs = await createCourseCatalogs(server.db);
    // Inactivo a propósito: los cursos de cualquier estado cuentan como uso.
    await insertCourse(server.db, { director, catalogs, status: 'inactive' });
    cookie = await loginAs(server, users.admin);
  });
  after(() => server.close());

  it('countCoursesCreatedBy blocks deleting a director with courses', async () => {
    const { status, body } = await api(server, 'DELETE', `/users/${director.id}`, { cookie });
    assert.equal(status, 409);
    assert.equal(body.code, 'director_has_courses');
    assert.deepEqual(body.errors[0].params, { count: 1 });
  });

  it('countCoursesUsing blocks deleting catalog items and schools used by a course', async () => {
    const used = [
      `/catalogs/topics/${catalogs.topic.id}`,
      `/catalogs/learning-methodologies/${catalogs.learningMethodology.id}`,
      `/catalogs/schools/${school.id}`,
    ];
    for (const path of used) {
      const { status, body } = await api(server, 'DELETE', path, { cookie });
      assert.equal(status, 409, path);
      assert.equal(body.code, 'catalog_item_in_use');
    }
    const unused = await api(server, 'DELETE', `/catalogs/sfia-areas/${catalogs.sfiaArea.id}`, {
      cookie,
    });
    assert.equal(unused.status, 204);
  });
});
