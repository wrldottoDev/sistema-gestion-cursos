import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { COURSE_STATUS } from '../../../../shared/domain/constants.js';
import { createSchoolWithDirector, insertCourse } from '../../support/course-fixtures.js';
import { createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const { DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION, INACTIVE } = COURSE_STATUS;
/** Instante a partir de una fecha y hora de Costa Rica (UTC−6). */
const cr = (localDateTime) => new Date(`${localDateTime}-06:00`);

describe('RF-042 production report', () => {
  let server;
  let users;
  let cookies;
  let software;
  let security;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    software = await createSchoolWithDirector(server.db, {
      name: 'Ingeniería del Software',
    });
    security = await createSchoolWithDirector(server.db, {
      name: 'Ciberseguridad',
    });
    const plan = [
      [software.director, DRAFT, 2],
      [software.director, IN_DEVELOPMENT, 1],
      [software.director, APPROVED, 3],
      [software.director, IN_PRODUCTION, 4],
      [software.director, INACTIVE, 1],
      [security.director, DRAFT, 1],
      [security.director, IN_PRODUCTION, 2],
    ];
    for (const [director, status, quantity] of plan) {
      for (let index = 0; index < quantity; index += 1) {
        await insertCourse(server.db, { director, status });
      }
    }
    cookies = {
      admin: await loginAs(server, users.admin),
      curriculum: await loginAs(server, users.curriculum),
      rector: await loginAs(server, users.rector),
      viceRector: await loginAs(server, users.viceRector),
      softwareDirector: await loginAs(server, software.director),
    };
  });
  after(() => server.close());

  const softwareRow = () => ({
    schoolId: software.school.id,
    schoolName: 'Ingeniería del Software',
    counts: {
      draft: 2,
      in_development: 1,
      approved: 3,
      in_production: 4,
      inactive: 1,
    },
    total: 11,
  });

  it('CA1 shows courses per status grouped by school with institutional totals', async () => {
    const startedAt = Date.now();
    const { status, body } = await api(server, 'GET', '/reports/production', {
      cookie: cookies.rector,
    });
    assert.equal(status, 200);
    assert.deepEqual(body.data.schools, [
      {
        schoolId: security.school.id,
        schoolName: 'Ciberseguridad',
        counts: {
          draft: 1,
          in_development: 0,
          approved: 0,
          in_production: 2,
          inactive: 0,
        },
        total: 3,
      },
      softwareRow(),
    ]);
    assert.deepEqual(body.data.totals, {
      counts: {
        draft: 3,
        in_development: 1,
        approved: 3,
        in_production: 6,
        inactive: 1,
      },
      total: 14,
    });
    assert.equal(body.data.schoolId, null);
    assert.ok(new Date(body.data.generatedAt).getTime() >= startedAt); // calculado al consultar
  });

  it('CA1 is available to the administrator and the vice-rector', async () => {
    for (const cookie of [cookies.admin, cookies.viceRector]) {
      const { status, body } = await api(server, 'GET', '/reports/production', {
        cookie,
      });
      assert.equal(status, 200);
      assert.equal(body.data.totals.total, 14);
    }
  });

  it('CA1 recalculates the totals on every request', async () => {
    const course = await insertCourse(server.db, {
      director: security.director,
      status: DRAFT,
    });
    const { body } = await api(server, 'GET', '/reports/production', {
      cookie: cookies.admin,
    });
    assert.equal(body.data.totals.total, 15);
    await server.db.collection('courses').deleteOne({ _id: course._id }); // limpieza del dato de prueba
  });

  it('CA2 limits the report to the selected school', async () => {
    const { status, body } = await api(
      server,
      'GET',
      `/reports/production?schoolId=${software.school.id}`,
      { cookie: cookies.rector },
    );
    assert.equal(status, 200);
    assert.deepEqual(body.data.schools, [softwareRow()]);
    assert.equal(body.data.totals.total, 11);
    assert.equal(body.data.schoolId, software.school.id);
  });

  it('CA2 answers an empty report for a school without courses', async () => {
    const { status, body } = await api(
      server,
      'GET',
      `/reports/production?schoolId=${new ObjectId()}`,
      { cookie: cookies.rector },
    );
    assert.equal(status, 200);
    assert.deepEqual(body.data.schools, []);
    assert.equal(body.data.totals.total, 0);
  });

  it('CA2 accepts degreeProgramId without filtering yet (PV-10) and rejects a malformed one', async () => {
    const valid = await api(
      server,
      'GET',
      `/reports/production?degreeProgramId=${new ObjectId()}`,
      {
        cookie: cookies.rector,
      },
    );
    assert.equal(valid.status, 200);
    assert.equal(valid.body.data.totals.total, 14);

    for (const query of ['degreeProgramId=abc', 'schoolId=123', 'schoolId=a&schoolId=b']) {
      const invalid = await api(server, 'GET', `/reports/production?${query}`, {
        cookie: cookies.rector,
      });
      assert.equal(invalid.status, 400, query);
      assert.equal(invalid.body.code, 'invalid_parameter');
    }
  });

  it('CA3 a director only sees their school even when asking for another one', async () => {
    for (const query of ['', `?schoolId=${security.school.id}`]) {
      const { status, body } = await api(server, 'GET', `/reports/production${query}`, {
        cookie: cookies.softwareDirector,
      });
      assert.equal(status, 200);
      assert.deepEqual(body.data.schools, [softwareRow()]);
      assert.equal(body.data.totals.total, 11);
      assert.equal(body.data.schoolId, software.school.id);
    }
  });

  it('answers 401 without session and 403 to curriculum development', async () => {
    assert.equal((await api(server, 'GET', '/reports/production')).status, 401);
    const { status, body } = await api(server, 'GET', '/reports/production', {
      cookie: cookies.curriculum,
    });
    assert.equal(status, 403);
    assert.equal(body.code, 'forbidden');
  });
});

describe('RF-043 history and comparison reports', () => {
  let server;
  let users;
  let cookies;
  let school;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    school = await createSchoolWithDirector(server.db);
    const { director } = school;
    const courses = [
      // Último instante del 31 de enero en Costa Rica: en UTC ya es 1 de febrero.
      { status: DRAFT, createdAt: cr('2026-01-31T23:59:59') },
      // Primer instante del 1 de febrero en Costa Rica.
      { status: DRAFT, createdAt: cr('2026-02-01T00:00:00') },
      {
        status: APPROVED,
        createdAt: cr('2026-02-10T09:00:00'),
        approvedAt: cr('2026-03-05T10:00:00'),
      },
      // CA4: inactivo, pero sigue contando donde se creó y se aprobó.
      {
        status: INACTIVE,
        createdAt: cr('2026-01-15T08:00:00'),
        approvedAt: cr('2026-02-20T08:00:00'),
        deactivatedAt: cr('2026-03-31T23:30:00'),
      },
      {
        status: IN_PRODUCTION,
        createdAt: cr('2025-03-02T12:00:00'),
        approvedAt: cr('2025-03-20T12:00:00'),
      },
      {
        status: INACTIVE,
        createdAt: cr('2025-03-03T12:00:00'),
        deactivatedAt: cr('2025-03-28T12:00:00'),
      },
      { status: DRAFT, createdAt: cr('2025-03-04T12:00:00') },
      { status: DRAFT, createdAt: cr('2025-04-01T00:00:00') }, // fuera de marzo
    ];
    for (const fields of courses) await insertCourse(server.db, { director, ...fields });
    cookies = {
      admin: await loginAs(server, users.admin),
      curriculum: await loginAs(server, users.curriculum),
      rector: await loginAs(server, users.rector),
      viceRector: await loginAs(server, users.viceRector),
      director: await loginAs(server, director),
    };
  });
  after(() => server.close());

  const history = (query, cookie = cookies.rector) =>
    api(server, 'GET', `/reports/history${query}`, { cookie });
  const comparison = (query, cookie = cookies.rector) =>
    api(server, 'GET', `/reports/history/comparison${query}`, { cookie });

  it('CA1 counts created, approved and deactivated courses of a valid range by month', async () => {
    const { status, body } = await history('?from=2026-01-01&to=2026-03-31');
    assert.equal(status, 200);
    assert.equal(body.data.from, '2026-01-01');
    assert.equal(body.data.to, '2026-03-31');
    assert.deepEqual(body.data.totals, {
      created: 4,
      approved: 2,
      deactivated: 1,
    });
    assert.deepEqual(body.data.months, [
      { year: 2026, month: 1, created: 2, approved: 0, deactivated: 0 },
      { year: 2026, month: 2, created: 2, approved: 1, deactivated: 0 },
      { year: 2026, month: 3, created: 0, approved: 1, deactivated: 1 },
    ]);
    assert.ok(!Number.isNaN(Date.parse(body.data.generatedAt)));
  });

  it('CA1 uses Costa Rica days for the limits of the range', async () => {
    const january = await history('?from=2026-01-31&to=2026-01-31');
    assert.deepEqual(january.body.data.totals, {
      created: 1,
      approved: 0,
      deactivated: 0,
    });
    assert.deepEqual(january.body.data.months, [
      { year: 2026, month: 1, created: 1, approved: 0, deactivated: 0 },
    ]);

    const february = await history('?from=2026-02-01&to=2026-02-01');
    assert.deepEqual(february.body.data.totals, {
      created: 1,
      approved: 0,
      deactivated: 0,
    });

    // El inactivado a las 23:30 del 31 de marzo pertenece a marzo, no a abril.
    const april = await history('?from=2026-04-01&to=2026-04-30');
    assert.deepEqual(april.body.data.totals, {
      created: 0,
      approved: 0,
      deactivated: 0,
    });
  });

  it('CA4 keeps inactive courses in the periods where they were created or approved', async () => {
    const created = await history('?from=2026-01-15&to=2026-01-15');
    assert.equal(created.body.data.totals.created, 1);
    const approved = await history('?from=2026-02-20&to=2026-02-20');
    assert.equal(approved.body.data.totals.approved, 1);
  });

  it('CA3 rejects an invalid range with 422 date_range_invalid', async () => {
    const { status, body } = await history('?from=2026-10-31&to=2026-01-01');
    assert.equal(status, 422);
    assert.equal(body.code, 'validation_failed');
    assert.deepEqual(body.errors, [{ field: 'from', code: 'date_range_invalid' }]);
  });

  it('CA3 answers 400 for missing or malformed dates', async () => {
    for (const query of [
      '',
      '?from=2026-01-01',
      '?from=ayer&to=2026-01-01',
      '?from=2026-02-30&to=2026-03-01',
    ]) {
      const { status, body } = await history(query);
      assert.equal(status, 400, query);
      assert.equal(body.code, 'invalid_parameter');
    }
  });

  it('CA2 shows the same month of two years side by side with the difference', async () => {
    const { status, body } = await comparison('?month=3&years=2025,2026');
    assert.equal(status, 200);
    assert.equal(body.data.month, 3);
    assert.deepEqual(body.data.periods, [
      { year: 2025, created: 3, approved: 1, deactivated: 1 },
      { year: 2026, created: 0, approved: 1, deactivated: 1 },
    ]);
    assert.deepEqual(body.data.difference, {
      created: -3,
      approved: 0,
      deactivated: 0,
    });
  });

  it('CA2 keeps the order of the requested years', async () => {
    const { body } = await comparison('?month=3&years=2026,2025');
    assert.deepEqual(
      body.data.periods.map(({ year }) => year),
      [2026, 2025],
    );
    assert.equal(body.data.difference.created, 3);
  });

  it('CA2 answers 400 for month and years out of limits', async () => {
    const queries = [
      '?month=0&years=2025,2026',
      '?month=13&years=2025,2026',
      '?month=3',
      '?years=2025,2026',
      '?month=3&years=2025',
      '?month=3&years=2025,2025',
      '?month=3&years=2024,2025,2026',
      '?month=3&years=2025&years=2026',
    ];
    for (const query of queries) {
      const { status, body } = await comparison(query);
      assert.equal(status, 400, query);
      assert.equal(body.code, 'invalid_parameter');
    }
    assert.equal((await comparison('?month=1&years=2025,2026')).status, 200);
    assert.equal((await comparison('?month=12&years=2025,2026')).status, 200);
  });

  it('is available to administrator, rector and vice-rector', async () => {
    for (const cookie of [cookies.admin, cookies.rector, cookies.viceRector]) {
      assert.equal((await history('?from=2026-01-01&to=2026-01-31', cookie)).status, 200);
      assert.equal((await comparison('?month=3&years=2025,2026', cookie)).status, 200);
    }
  });

  it('answers 401 without session and 403 to directors and curriculum development', async () => {
    assert.equal(
      (await api(server, 'GET', '/reports/history?from=2026-01-01&to=2026-01-31')).status,
      401,
    );
    assert.equal(
      (await api(server, 'GET', '/reports/history/comparison?month=3&years=2025,2026')).status,
      401,
    );
    for (const cookie of [cookies.director, cookies.curriculum]) {
      const period = await history('?from=2026-01-01&to=2026-01-31', cookie);
      assert.equal(period.status, 403);
      assert.equal(period.body.code, 'forbidden');
      assert.equal((await comparison('?month=3&years=2025,2026', cookie)).status, 403);
    }
  });
});
