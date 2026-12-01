import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { AppError } from '../../../src/lib/errors.js';
import {
  createCourseCatalogs,
  createSchoolWithDirector,
  insertCourse,
} from '../../support/course-fixtures.js';
import { createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

describe('RF-028, RF-029 Gemini writing assistance', () => {
  let server;
  let users;
  let director;
  let cookie;
  let course;
  let requests;
  let reply;

  before(async () => {
    requests = [];
    reply = async () => 'Propuesta de redacción.';
    server = await startTestServer({
      integrations: {
        gemini: {
          generateText: async (request) => {
            requests.push(request);
            return reply(request);
          },
        },
      },
    });
    users = await createUsersOfEveryRole(server.db);
    ({ director } = await createSchoolWithDirector(server.db));
    const catalogs = await createCourseCatalogs(server.db);
    course = await insertCourse(server.db, { director, catalogs, name: 'Programación web' });
    cookie = await loginAs(server, director);
  });
  after(() => server.close());

  const suggest = (body, options = { cookie }) =>
    api(server, 'POST', '/ai/suggestions', { ...options, body });
  const findStored = () => server.db.collection('courses').findOne({ _id: course._id });

  it('RF-028 CA1 answers a proposal built from the course name and the current text', async () => {
    const { status, body } = await suggest({ field: 'longDescription', courseId: course.id });
    assert.equal(status, 200);
    assert.deepEqual(body, {
      data: {
        field: 'longDescription',
        suggestion: 'Propuesta de redacción.',
        length: 23,
        limit: null,
      },
    });
    const { prompt, systemInstruction } = requests.at(-1);
    assert.ok(prompt.includes('<<<Programación web>>>'));
    assert.ok(prompt.includes(course.longDescription));
    assert.match(systemInstruction, /Descripción larga/);
    // SEC-18: nada personal ni identificadores internos.
    for (const secret of [director.email, director.firstName, director.id, course.id]) {
      assert.ok(!prompt.includes(secret) && !systemInstruction.includes(secret), secret);
    }
  });

  it('RF-029 CA1 and CA2 report the limit and never trim a longer proposal', async () => {
    reply = async () => 'x'.repeat(260);
    const short = await suggest({ field: 'shortDescription', courseId: course.id });
    assert.equal(short.body.data.limit, 250);
    assert.equal(short.body.data.length, 260);
    assert.equal(short.body.data.suggestion.length, 260);
    const meta = await suggest({ field: 'metaDescription', courseId: course.id });
    assert.equal(meta.body.data.limit, 155);
    reply = async () => 'Propuesta de redacción.';
  });

  it('PV-11 suggests a text for the learning methodology from the selected catalog item', async () => {
    const { status, body } = await suggest({ field: 'learningMethodology', courseId: course.id });
    assert.equal(status, 200);
    assert.equal(body.data.limit, null);
    assert.ok(requests.at(-1).prompt.includes('Proyecto integrador por equipos.'));
  });

  it('RN-22 rejects competency and any field outside the list with 422', async () => {
    const calls = requests.length;
    for (const field of ['competency', 'name', 'metadata', '']) {
      const { status, body } = await suggest({ field, courseId: course.id });
      assert.equal(status, 422, field);
      assert.equal(body.code, 'validation_failed');
      assert.deepEqual(
        body.errors.map((error) => `${error.field}:${error.code}`),
        ['field:field_not_allowed'],
      );
    }
    assert.equal(requests.length, calls);
  });

  it('validates the body', async () => {
    const missing = await suggest({ field: 'longDescription' });
    assert.equal(missing.status, 422);
    assert.deepEqual(
      missing.body.errors.map((error) => `${error.field}:${error.code}`),
      ['courseId:required'],
    );
    const malformed = await suggest({ field: 'longDescription', courseId: { $ne: null } });
    assert.equal(malformed.body.errors[0].code, 'invalid_reference');
    const extra = await suggest({ field: 'longDescription', courseId: course.id, text: 'x' });
    assert.deepEqual(extra.body.errors, [{ field: 'text', code: 'unknown_field' }]);
  });

  it('RNF-023 answers 502 or 504 when Gemini fails and leaves the course intact', async () => {
    const initial = await findStored();
    const failures = [
      [502, 'ai_unavailable'],
      [504, 'ai_timeout'],
      [503, 'integration_not_configured'],
    ];
    for (const [expectedStatus, code] of failures) {
      reply = async () => {
        throw new AppError(expectedStatus, code);
      };
      const { status, body } = await suggest({ field: 'longDescription', courseId: course.id });
      assert.equal(status, expectedStatus);
      assert.equal(body.code, code);
      assert.equal(body.detail, undefined);
    }
    reply = async () => 'Propuesta de redacción.';
    await suggest({ field: 'longDescription', courseId: course.id });
    assert.deepEqual(await findStored(), initial); // tampoco persiste la propuesta aceptable
  });

  it('RN-06 answers 404 for a course of another school or an unknown course', async () => {
    const other = await createSchoolWithDirector(server.db);
    const foreign = await insertCourse(server.db, { director: other.director });
    const calls = requests.length;
    for (const courseId of [foreign.id, new ObjectId().toString()]) {
      const { status, body } = await suggest({ field: 'longDescription', courseId });
      assert.equal(status, 404);
      assert.equal(body.code, 'not_found');
    }
    assert.equal(requests.length, calls);
  });

  it('answers 401 without a session and 403 for every role but the director', async () => {
    const body = { field: 'longDescription', courseId: course.id };
    assert.equal((await suggest(body, {})).status, 401);
    for (const user of [users.admin, users.curriculum, users.rector, users.viceRector]) {
      const result = await suggest(body, { cookie: await loginAs(server, user) });
      assert.equal(result.status, 403, user.role);
      assert.equal(result.body.code, 'forbidden');
    }
  });
});
