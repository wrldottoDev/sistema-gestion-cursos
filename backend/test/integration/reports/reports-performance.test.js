import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { COURSE_STATUS, ROLES } from '../../../../shared/domain/constants.js';
import { createSchoolWithDirector } from '../../support/course-fixtures.js';
import { createUser } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const STATUSES = Object.values(COURSE_STATUS);
const SCHOOLS = 7;
const TOTAL = 5000;
const MAX_MS = 3000; // RNF-019

describe('RF-042 CA4, RNF-019 reports with 5 000 courses', () => {
  let server;
  let cookie;

  before(async () => {
    server = await startTestServer();
    const schools = [];
    for (let index = 0; index < SCHOOLS; index += 1) {
      schools.push(await createSchoolWithDirector(server.db));
    }
    const courses = Array.from({ length: TOTAL }, (_, index) => {
      const { director } = schools[index % SCHOOLS];
      const createdAt = new Date(Date.UTC(2025, index % 24, 1 + (index % 28), 15));
      return {
        schoolId: director.schoolId,
        code: `PRF-${String(index).padStart(4, '0')}`,
        codeRequested: false,
        codeValidated: false,
        name: `Curso de carga ${index}`,
        status: STATUSES[index % STATUSES.length],
        keywords: [],
        attachments: [],
        statusHistory: [],
        codeHistory: [],
        searchText: `prf-${index} curso de carga ${index}`,
        createdBy: director._id,
        createdAt,
        updatedAt: createdAt,
        approvedAt: index % 2 === 0 ? createdAt : null,
        deactivatedAt: index % 5 === 4 ? createdAt : null,
      };
    });
    await server.db.collection('courses').insertMany(courses);
    cookie = await loginAs(server, await createUser(server.db, { role: ROLES.RECTOR }));
  });
  after(() => server.close());

  async function timed(path) {
    const start = performance.now();
    const response = await api(server, 'GET', path, { cookie });
    return { ...response, elapsed: performance.now() - start };
  }

  it('CA4 the production report answers in 3 seconds or less', async () => {
    const { status, body, elapsed } = await timed('/reports/production');
    assert.equal(status, 200);
    assert.equal(body.data.totals.total, TOTAL);
    assert.equal(body.data.schools.length, SCHOOLS);
    assert.equal(body.data.totals.counts.draft, TOTAL / STATUSES.length);
    assert.ok(elapsed <= MAX_MS, `tardó ${Math.round(elapsed)} ms`);
  });

  it('RNF-019 the history and comparison reports answer in 3 seconds or less', async () => {
    const history = await timed('/reports/history?from=2025-01-01&to=2026-12-31');
    assert.equal(history.status, 200);
    assert.equal(history.body.data.totals.created, TOTAL);
    assert.equal(history.body.data.months.length, 24);
    assert.ok(history.elapsed <= MAX_MS, `tardó ${Math.round(history.elapsed)} ms`);

    const comparison = await timed('/reports/history/comparison?month=6&years=2025,2026');
    assert.equal(comparison.status, 200);
    assert.ok(comparison.elapsed <= MAX_MS, `tardó ${Math.round(comparison.elapsed)} ms`);
  });
});
