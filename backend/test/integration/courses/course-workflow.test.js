import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  completeCourseInput,
  createCourseCatalogs,
  createSchoolWithDirector,
  insertCourse,
} from '../../support/course-fixtures.js';
import { createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const fieldCodes = (body) => body.errors.map(({ field, code }) => `${field}:${code}`).sort();
const findStored = (server, course) => server.db.collection('courses').findOne({ _id: course._id });

/** Espera a que el doble del correo reciba los mensajes: los avisos salen después de responder. */
async function waitForEmails(server, count) {
  for (let attempt = 0; attempt < 100 && server.sentEmails.length < count; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return server.sentEmails;
}

/** Servidor con usuarios de cada rol, una escuela con Director, catálogos y sesiones abiertas. */
async function setUp(options) {
  const server = await startTestServer(options);
  const users = await createUsersOfEveryRole(server.db);
  const { school, director } = await createSchoolWithDirector(server.db, { code: 'SOFT' });
  const catalogs = await createCourseCatalogs(server.db);
  const cookies = {
    admin: await loginAs(server, users.admin),
    curriculum: await loginAs(server, users.curriculum),
    director: await loginAs(server, director),
  };
  const post = (course, action, role) =>
    api(server, 'POST', `/courses/${course.id}/${action}`, { cookie: cookies[role] });
  return { server, users, school, director, catalogs, cookies, post };
}

describe('RF-030 submitting a course for review', () => {
  let context;
  before(async () => {
    context = await setUp();
  });
  after(() => context.server.close());

  it('CA1 and CA2 answer 422 with every missing field and keep the draft', async () => {
    const { server, director, post } = context;
    const course = await insertCourse(server.db, { director });
    const { status, body } = await post(course, 'submit', 'director');
    assert.equal(status, 422);
    assert.equal(body.code, 'validation_failed');
    assert.equal(body.errors.length, 22);
    assert.ok(body.errors.every((error) => error.code === 'required'));
    assert.ok(fieldCodes(body).includes('topicId:required'));
    assert.ok(fieldCodes(body).includes('ecommerce.isOpen:required'));
    assert.ok(!fieldCodes(body).includes('sfiaAreaId:required')); // RN-21
    const stored = await findStored(server, course);
    assert.equal(stored.status, 'draft');
    assert.equal(stored.submittedAt, undefined);
  });

  it('RN-25 and RF-025 CA3 apply the conditional requirements', async () => {
    const { server, director, catalogs, cookies, post } = context;
    const course = await insertCourse(server.db, { director });
    await api(server, 'PATCH', `/courses/${course.id}`, {
      cookie: cookies.director,
      body: completeCourseInput(catalogs, {
        certificationId: catalogs.certification.id,
        belongsToProgram: true,
        ecommerce: { isOpen: true, startDate: '2027-01-10', endDate: null },
      }),
    });
    const { status, body } = await post(course, 'submit', 'director');
    assert.equal(status, 422);
    assert.deepEqual(fieldCodes(body), [
      'certifyingBodyId:required',
      'ecommerce.endDate:required',
      'programName:required',
    ]);
  });

  it('CA3 moves a complete course to in_development, notifies and locks it for the director', async () => {
    const { server, users, director, school, catalogs, cookies, post } = context;
    const created = await api(server, 'POST', '/courses', {
      cookie: cookies.director,
      body: { codeRequested: true, name: 'Curso completo', ...completeCourseInput(catalogs) },
    });
    const course = { id: created.body.data.id };
    server.sentEmails.length = 0;

    const { status, body } = await post(course, 'submit', 'director');
    assert.equal(status, 200);
    assert.equal(body.data.status, 'in_development');
    assert.ok(body.data.submittedAt);
    assert.equal(body.data.updatedAt, body.data.submittedAt);
    assert.deepEqual(
      body.data.statusHistory.map(({ from, to, by }) => ({ from, to, by })),
      [
        { from: null, to: 'draft', by: director.id },
        { from: 'draft', to: 'in_development', by: director.id },
      ],
    );

    // RF-036: correo a Desarrollo Curricular con la escuela, después de confirmar el cambio.
    const [email] = await waitForEmails(server, 1);
    assert.equal(email.to, users.curriculum.email);
    assert.ok(email.html.includes(school.name));

    const inbox = await api(server, 'GET', '/review-inbox', { cookie: cookies.curriculum });
    assert.ok(inbox.body.data.some((item) => item.id === course.id));

    // RN-09: el Director ya no lo edita ni lo vuelve a enviar.
    const edit = await api(server, 'PATCH', `/courses/${course.id}`, {
      cookie: cookies.director,
      body: { name: 'Cambio tardío' },
    });
    assert.equal(edit.status, 409);
    assert.equal(edit.body.code, 'course_not_editable');
    const again = await post(course, 'submit', 'director');
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'invalid_transition');
  });

  it('answers 401 without a session and 404 for an unknown course', async () => {
    const { server, director, cookies } = context;
    const course = await insertCourse(server.db, { director });
    assert.equal((await api(server, 'POST', `/courses/${course.id}/submit`)).status, 401);
    const unknown = await api(server, 'POST', '/courses/6740f1c2a9e3b54d2c1f0a11/submit', {
      cookie: cookies.director,
    });
    assert.equal(unknown.status, 404);
  });
});

describe('RF-036 CA2, RNF-024 a failing mail server never blocks the workflow', () => {
  let context;
  before(async () => {
    context = await setUp({
      integrations: {
        mailer: {
          sendMail: async () => {
            throw new Error('SMTP caído');
          },
        },
      },
    });
  });
  after(() => context.server.close());

  it('submits and approves with the same answer and keeps the new status', async () => {
    const { server, director, catalogs, post } = context;
    const course = await insertCourse(server.db, { director, catalogs });

    const submitted = await post(course, 'submit', 'director');
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.data.status, 'in_development');

    await server.db
      .collection('courses')
      .updateOne({ _id: course._id }, { $set: { codeValidated: true } });
    const approved = await post(course, 'approve', 'curriculum');
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data.status, 'approved');

    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal((await findStored(server, course)).status, 'approved');
  });
});

describe('RF-032 validating, correcting and generating the course code', () => {
  let context;
  before(async () => {
    context = await setUp();
  });
  after(() => context.server.close());

  const setCode = ({ server, cookies }, course, code, role = 'curriculum') =>
    api(server, 'PATCH', `/courses/${course.id}/code`, { cookie: cookies[role], body: { code } });

  it('CA1 marks the code as validated when the same code is confirmed', async () => {
    const { server, director } = context;
    const course = await insertCourse(server.db, {
      director,
      status: 'in_development',
      code: 'SOFT-301',
    });
    const { status, body } = await setCode(context, course, 'SOFT-301');
    assert.equal(status, 200);
    assert.equal(body.data.code, 'SOFT-301');
    assert.equal(body.data.codeValidated, true);
    assert.deepEqual(body.data.codeHistory, []);
  });

  it('CA2 replaces the code and records who changed it and when', async () => {
    const { server, director, users } = context;
    const course = await insertCourse(server.db, {
      director,
      status: 'in_development',
      code: 'SOFT-302',
      name: 'Código por corregir',
    });
    const { status, body } = await setCode(context, course, 'SOFT-303');
    assert.equal(status, 200);
    assert.equal(body.data.code, 'SOFT-303');
    assert.equal(body.data.codeValidated, true);
    assert.equal(body.data.codeHistory.length, 1);
    const [entry] = body.data.codeHistory;
    assert.deepEqual(
      { from: entry.from, to: entry.to, by: entry.by },
      { from: 'SOFT-302', to: 'SOFT-303', by: users.curriculum.id },
    );
    assert.ok(!Number.isNaN(Date.parse(entry.at)));
    assert.equal((await findStored(server, course)).searchText, 'soft-303 codigo por corregir');
  });

  it('CA2 rejects a malformed or duplicated code', async () => {
    const { server, director } = context;
    const other = await insertCourse(server.db, { director, code: 'SOFT-310' });
    const course = await insertCourse(server.db, {
      director,
      status: 'in_development',
      code: 'SOFT-311',
    });
    for (const code of ['SOFT 312', 'soft-312', '', null, 312]) {
      const malformed = await setCode(context, course, code);
      assert.equal(malformed.status, 422, String(code));
      assert.equal(malformed.body.errors[0].field, 'code');
    }
    const duplicated = await setCode(context, course, other.code);
    assert.equal(duplicated.status, 409);
    assert.equal(duplicated.body.code, 'duplicate_value');
    assert.deepEqual(duplicated.body.errors, [{ field: 'code', code: 'duplicate_value' }]);
    const stored = await findStored(server, course);
    assert.equal(stored.code, 'SOFT-311');
    assert.equal(stored.codeValidated, false);

    const extra = await api(server, 'PATCH', `/courses/${course.id}/code`, {
      cookie: context.cookies.curriculum,
      body: { code: 'SOFT-312', codeValidated: false },
    });
    assert.equal(extra.status, 422);
  });

  it('only works while the course is in review', async () => {
    const { server, director } = context;
    for (const status of ['draft', 'approved', 'inactive']) {
      const course = await insertCourse(server.db, { director, status });
      const result = await setCode(context, course, course.code);
      assert.equal(result.status, 409, status);
      assert.equal(result.body.code, 'invalid_transition');
      assert.equal((await post(context, course, 'code/generate')).status, 409, status);
    }
  });

  const post = ({ post: send }, course, action) => send(course, action, 'curriculum');

  it('CA3 proposes the next free code with the school prefix without saving it (PV-08)', async () => {
    const context2 = await setUp();
    try {
      const { server, director } = context2;
      const course = await insertCourse(server.db, {
        director,
        status: 'in_development',
        code: undefined,
        codeRequested: true,
      });
      const first = await post(context2, course, 'code/generate');
      assert.equal(first.status, 200);
      assert.deepEqual(first.body, { data: { code: 'SOFT-101' } });
      assert.equal(Object.hasOwn(await findStored(server, course), 'code'), false);

      await insertCourse(server.db, { director, code: 'SOFT-101' });
      await insertCourse(server.db, { director, code: 'SOFT-250', status: 'inactive' });
      await insertCourse(server.db, { director, code: 'SOFTX-900' }); // otro prefijo
      const next = await post(context2, course, 'code/generate');
      assert.deepEqual(next.body, { data: { code: 'SOFT-251' } });

      // Se confirma con PATCH /code; queda en el historial como código generado.
      const confirmed = await setCode(context2, course, 'SOFT-251');
      assert.equal(confirmed.body.data.codeValidated, true);
      assert.equal(confirmed.body.data.codeRequested, true);
      assert.equal(confirmed.body.data.codeHistory[0].from, null);
    } finally {
      await context2.server.close();
    }
  });
});

describe('RF-033 approving a course', () => {
  let context;
  before(async () => {
    context = await setUp();
  });
  after(() => context.server.close());

  it('CA4 of RF-032 and RN-10 answer 409 without a validated code', async () => {
    const { server, director, catalogs, post } = context;
    const course = await insertCourse(server.db, { director, catalogs, status: 'in_development' });
    const { status, body } = await post(course, 'approve', 'curriculum');
    assert.equal(status, 409);
    assert.equal(body.code, 'code_not_validated');
    assert.equal((await findStored(server, course)).status, 'in_development');
  });

  it('CA1 and CA2 approve, record who and when, and notify the director and the vice rector', async () => {
    const { server, users, director, catalogs, post } = context;
    const course = await insertCourse(server.db, {
      director,
      catalogs,
      status: 'in_development',
      codeValidated: true,
    });
    server.sentEmails.length = 0;
    const { status, body } = await post(course, 'approve', 'curriculum');
    assert.equal(status, 200);
    assert.equal(body.data.status, 'approved');
    assert.equal(body.data.approvedBy, users.curriculum.id);
    assert.equal(body.data.approvedAt, body.data.updatedAt);
    assert.deepEqual(body.data.statusHistory.at(-1).to, 'approved');

    const emails = await waitForEmails(server, 2);
    assert.deepEqual(
      emails.map((email) => email.to).sort(),
      [director.email, users.viceRector.email].sort(),
    );

    // API-22: repetir la aprobación responde 409 y no duplica el historial.
    const again = await post(course, 'approve', 'curriculum');
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'invalid_transition');
    assert.equal((await findStored(server, course)).statusHistory.length, 3);
  });

  it('answers 409 for a course that is not in review', async () => {
    const { server, director, post } = context;
    const draft = await insertCourse(server.db, { director, codeValidated: true });
    const result = await post(draft, 'approve', 'curriculum');
    assert.equal(result.status, 409);
    assert.equal(result.body.code, 'invalid_transition');
  });
});

describe('RF-034 moving an approved course to production', () => {
  let context;
  before(async () => {
    context = await setUp();
  });
  after(() => context.server.close());

  it('CA1 changes the status and records the date and the user', async () => {
    const { server, users, director, post } = context;
    const course = await insertCourse(server.db, { director, status: 'approved' });
    const { status, body } = await post(course, 'move-to-production', 'curriculum');
    assert.equal(status, 200);
    assert.equal(body.data.status, 'in_production');
    assert.ok(body.data.productionAt);
    const last = body.data.statusHistory.at(-1);
    assert.deepEqual(
      { from: last.from, to: last.to, by: last.by },
      { from: 'approved', to: 'in_production', by: users.curriculum.id },
    );
    assert.equal((await post(course, 'move-to-production', 'curriculum')).status, 409);
  });

  it('CA2 rejects any other status', async () => {
    const { server, director, post } = context;
    for (const status of ['draft', 'in_development', 'inactive']) {
      const course = await insertCourse(server.db, { director, status });
      const result = await post(course, 'move-to-production', 'curriculum');
      assert.equal(result.status, 409, status);
      assert.equal(result.body.code, 'invalid_transition');
    }
  });
});

describe('RF-035 logical deletion of courses', () => {
  let context;
  before(async () => {
    context = await setUp();
  });
  after(() => context.server.close());

  it('CA1 lets the admin and curriculum development deactivate a course in any status', async () => {
    const { server, users, director, cookies, post } = context;
    const statuses = ['draft', 'in_development', 'approved', 'in_production'];
    for (const [index, status] of statuses.entries()) {
      const role = index % 2 === 0 ? 'admin' : 'curriculum';
      const course = await insertCourse(server.db, { director, status });
      const { status: httpStatus, body } = await post(course, 'deactivate', role);
      assert.equal(httpStatus, 200, status);
      assert.equal(body.data.status, 'inactive');
      assert.equal(body.data.deactivatedBy, users[role].id);
      assert.ok(body.data.deactivatedAt);
      assert.deepEqual(body.data.statusHistory.at(-1).from, status);

      // RN-12: el registro se conserva y sale del listado por defecto.
      assert.ok(await findStored(server, course));
      const list = await api(server, 'GET', '/courses?pageSize=100', { cookie: cookies.admin });
      assert.ok(!list.body.data.some((item) => item.id === course.id));
    }
  });

  it('answers 409 when the course is already inactive', async () => {
    const { server, director, post } = context;
    const course = await insertCourse(server.db, { director, status: 'inactive' });
    const result = await post(course, 'deactivate', 'admin');
    assert.equal(result.status, 409);
    assert.equal(result.body.code, 'invalid_transition');
  });

  it('API-04 has no DELETE for courses', async () => {
    const { server, director, cookies } = context;
    const course = await insertCourse(server.db, { director });
    const result = await api(server, 'DELETE', `/courses/${course.id}`, { cookie: cookies.admin });
    assert.equal(result.status, 404);
    assert.ok(await findStored(server, course));
  });
});

describe('RF-031 review inbox', () => {
  let context;
  let other;
  let courses;

  before(async () => {
    context = await setUp();
    const { server, director } = context;
    other = await createSchoolWithDirector(server.db);
    const inReview = (owner, name, submittedAt, extra = {}) =>
      insertCourse(server.db, {
        director: owner,
        status: 'in_development',
        name,
        submittedAt,
        ...extra,
      });
    courses = {
      newest: await inReview(director, 'Diseño ágil', new Date('2026-11-20T10:00:00.000Z')),
      oldest: await inReview(other.director, 'Redes', new Date('2026-11-18T10:00:00.000Z'), {
        code: undefined,
        codeRequested: true,
      }),
      middle: await inReview(director, 'Programación web', new Date('2026-11-19T10:00:00.000Z')),
    };
    await insertCourse(server.db, { director, status: 'draft', name: 'Borrador' });
    await insertCourse(server.db, { director, status: 'approved', name: 'Aprobado' });
    await insertCourse(server.db, { director, status: 'inactive', name: 'Inactivo' });
  });
  after(() => context.server.close());

  const inbox = (query = '', role = 'curriculum') =>
    api(context.server, 'GET', `/review-inbox${query}`, { cookie: context.cookies[role] });
  const names = ({ body }) => body.data.map((course) => course.name);

  it('CA1 lists only courses in review from every school, oldest submission first', async () => {
    const result = await inbox();
    assert.equal(result.status, 200);
    assert.deepEqual(names(result), ['Redes', 'Programación web', 'Diseño ágil']);
    assert.deepEqual(result.body.meta, { page: 1, pageSize: 10, total: 3, totalPages: 1 });
    assert.deepEqual(result.body.data[0], {
      id: courses.oldest.id,
      code: null, // "Código pendiente"
      codeRequested: true,
      codeValidated: false,
      name: 'Redes',
      schoolId: other.school.id,
      status: 'in_development',
      updatedAt: courses.oldest.updatedAt.toISOString(),
      submittedAt: '2026-11-18T10:00:00.000Z',
    });
  });

  it('keeps the fixed order and filters by text and school', async () => {
    assert.deepEqual(names(await inbox('?sort=-submittedAt')), names(await inbox()));
    assert.deepEqual(names(await inbox('?sort=name')), names(await inbox()));
    assert.deepEqual(names(await inbox(`?q=${encodeURIComponent('DISEÑO')}`)), ['Diseño ágil']);
    assert.deepEqual(names(await inbox(`?schoolId=${other.school.id}`)), ['Redes']);
    assert.deepEqual(names(await inbox('?pageSize=2&page=2')), ['Diseño ágil']);
    assert.equal((await inbox('?schoolId=abc')).status, 400);
  });

  it('CA2 opens the full course with the code request flag', async () => {
    const { body } = await api(context.server, 'GET', `/courses/${courses.oldest.id}`, {
      cookie: context.cookies.curriculum,
    });
    assert.equal(body.data.codeRequested, true);
    assert.deepEqual(body.data.attachments, []);
  });

  it('CA3 rejects every other role and anonymous requests', async () => {
    assert.equal((await inbox('', 'admin')).status, 403);
    assert.equal((await inbox('', 'director')).status, 403);
    assert.equal((await api(context.server, 'GET', '/review-inbox')).status, 401);
  });
});
