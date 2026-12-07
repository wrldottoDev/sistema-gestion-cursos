import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ROLES } from '../../../../shared/domain/constants.js';
import { can } from '../../../src/modules/auth/permissions.js';
import {
  completeCourseInput,
  createCourseCatalogs,
  createSchoolWithDirector,
  insertCourse,
} from '../../support/course-fixtures.js';
import { createUser } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const PDF = Buffer.from('%PDF-1.7\nprueba');
const ID = ':courseId';
const ATTACHMENT = ':attachmentId';

// Catálogo de endpoints de cursos con su permiso (10 §7.1).
const ENDPOINTS = [
  ['GET', '/courses', 'courses:read'],
  ['POST', '/courses', 'courses:create'],
  ['GET', `/courses/${ID}`, 'courses:read'],
  ['PATCH', `/courses/${ID}`, 'courses:update-draft'],
  ['POST', `/courses/${ID}/submit`, 'courses:submit'],
  ['PATCH', `/courses/${ID}/code`, 'courses:review'],
  ['POST', `/courses/${ID}/code/generate`, 'courses:review'],
  ['POST', `/courses/${ID}/approve`, 'courses:approve'],
  ['POST', `/courses/${ID}/move-to-production`, 'courses:move-to-production'],
  ['POST', `/courses/${ID}/deactivate`, 'courses:deactivate'],
  ['GET', `/courses/${ID}/attachments`, 'courses:read'],
  ['POST', `/courses/${ID}/attachments`, 'courses:update-draft'],
  ['GET', `/courses/${ID}/attachments/${ATTACHMENT}`, 'courses:read'],
  ['DELETE', `/courses/${ID}/attachments/${ATTACHMENT}`, 'courses:update-draft'],
  ['GET', '/review-inbox', 'courses:review'],
  ['POST', '/ai/suggestions', 'ai:suggest'],
];

function pdfForm() {
  const form = new FormData();
  form.append('file', new Blob([PDF], { type: 'application/pdf' }), 'programa.pdf');
  return form;
}

async function attach(server, course, cookie) {
  const { body } = await api(server, 'POST', `/courses/${course.id}/attachments`, {
    cookie,
    form: pdfForm(),
  });
  return body.data.id;
}

describe('RF-008, RNF-007 permission matrix over the course endpoints (13 §7.1)', () => {
  let server;
  let cookies;
  let course;
  let attachmentId;

  before(async () => {
    server = await startTestServer();
    const { director } = await createSchoolWithDirector(server.db);
    const users = { [ROLES.SCHOOL_DIRECTOR]: director };
    for (const role of Object.values(ROLES).filter((value) => value !== ROLES.SCHOOL_DIRECTOR)) {
      users[role] = await createUser(server.db, { role });
    }
    cookies = {};
    for (const role of Object.values(ROLES)) cookies[role] = await loginAs(server, users[role]);
    course = await insertCourse(server.db, { director });
    attachmentId = await attach(server, course, cookies[ROLES.SCHOOL_DIRECTOR]);
  });
  after(() => server.close());

  const request = (method, path, cookie) => {
    const url = path.replace(ID, course.id).replace(ATTACHMENT, attachmentId);
    const isUpload = method === 'POST' && path.endsWith('/attachments');
    const body = ['POST', 'PATCH'].includes(method) && !isUpload ? {} : undefined;
    return api(server, method, url, { cookie, body, ...(isUpload && { form: new FormData() }) });
  };

  for (const [method, path, permission] of ENDPOINTS) {
    it(`${method} ${path} requires a session (401)`, async () => {
      const { status, body } = await request(method, path);
      assert.equal(status, 401);
      assert.equal(body.code, 'unauthenticated');
    });

    for (const role of Object.values(ROLES)) {
      const allowed = can(role, permission);
      it(`${method} ${path} as ${role}: ${allowed ? 'allowed' : '403'} (${permission})`, async () => {
        const { status, body } = await request(method, path, cookies[role]);
        if (allowed) assert.ok(![401, 403].includes(status), `status ${status}`);
        else {
          assert.equal(status, 403);
          assert.equal(body.code, 'forbidden');
        }
      });
    }
  }

  it('13 §7.3 minimum negative cases', async () => {
    const approve = `/courses/${course.id}/approve`;
    assert.equal((await api(server, 'POST', approve, { cookie: cookies.rector })).status, 403);
    assert.equal((await api(server, 'POST', approve, { cookie: cookies.admin })).status, 403);
    const create = await api(server, 'POST', '/courses', {
      cookie: cookies.vice_rector,
      body: { code: 'NEG-101', name: 'No permitido' },
    });
    assert.equal(create.status, 403);
    assert.equal(await server.db.collection('courses').countDocuments({ code: 'NEG-101' }), 0);
  });
});

describe('RN-06, RNF-008 school scope with two schools and two directors', () => {
  let server;
  let schoolB;
  let directorA;
  let directorB;
  let cookieA;
  let cookieB;
  let catalogs;
  let courseB;
  let attachmentB;

  before(async () => {
    server = await startTestServer();
    ({ director: directorA } = await createSchoolWithDirector(server.db));
    ({ school: schoolB, director: directorB } = await createSchoolWithDirector(server.db));
    catalogs = await createCourseCatalogs(server.db);
    cookieA = await loginAs(server, directorA);
    cookieB = await loginAs(server, directorB);
    await insertCourse(server.db, { director: directorA, name: 'Curso de la escuela A' });
    courseB = await insertCourse(server.db, {
      director: directorB,
      catalogs,
      name: 'Curso de la escuela B',
    });
    attachmentB = await attach(server, courseB, cookieB);
  });
  after(() => server.close());

  const asA = (method, path, options = {}) =>
    api(server, method, path, { cookie: cookieA, ...options });
  const findCourseB = () => server.db.collection('courses').findOne({ _id: courseB._id });

  it('lists only the own school, even when asking for the other one', async () => {
    for (const query of ['', `?schoolId=${schoolB.id}`, '?q=escuela', '?status=draft']) {
      const { body } = await asA('GET', `/courses${query}`);
      assert.deepEqual(
        body.data.map((course) => course.name),
        ['Curso de la escuela A'],
        query,
      );
    }
  });

  it('answers 404 when reading, modifying, attaching, submitting or asking Gemini about a foreign course', async () => {
    const base = `/courses/${courseB.id}`;
    const initial = await findCourseB();
    const attempts = [
      ['GET', base],
      ['PATCH', base, { body: { name: 'Intruso' } }],
      ['PATCH', base, { body: completeCourseInput(catalogs) }],
      ['POST', `${base}/submit`],
      ['GET', `${base}/attachments`],
      ['POST', `${base}/attachments`, { form: pdfForm() }],
      ['GET', `${base}/attachments/${attachmentB}`],
      ['DELETE', `${base}/attachments/${attachmentB}`],
      ['POST', '/ai/suggestions', { body: { field: 'longDescription', courseId: courseB.id } }],
    ];
    for (const [method, path, options] of attempts) {
      const { status, body } = await asA(method, path, options);
      assert.equal(status, 404, `${method} ${path}`);
      assert.equal(body.code, 'not_found');
    }
    assert.deepEqual(await findCourseB(), initial);
  });

  it('answers the same 404 as for a course that does not exist (API-12)', async () => {
    const foreign = await asA('GET', `/courses/${courseB.id}`);
    const missing = await asA('GET', '/courses/6740f1c2a9e3b54d2c1f0a11');
    const comparable = ({ status, body: { title, code, detail, errors } }) => ({
      status,
      title,
      code,
      detail,
      errors,
    });
    assert.deepEqual(comparable(foreign), comparable(missing));
  });

  it('lets the owner operate the same course', async () => {
    const owner = (method, path, options = {}) =>
      api(server, method, path, { cookie: cookieB, ...options });
    assert.equal((await owner('GET', `/courses/${courseB.id}`)).status, 200);
    assert.equal(
      (await owner('GET', `/courses/${courseB.id}/attachments/${attachmentB}`)).status,
      200,
    );
    const submitted = await owner('POST', `/courses/${courseB.id}/submit`);
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.data.schoolId, schoolB.id);
  });
});
