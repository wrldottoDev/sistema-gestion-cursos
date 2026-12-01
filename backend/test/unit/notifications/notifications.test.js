import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { buildCourseEmail } from '../../../src/modules/notifications/email-templates.js';
import { createNotificationsService } from '../../../src/modules/notifications/notifications.service.js';

const course = {
  _id: new ObjectId('6740f1c2a9e3b54d2c1f0a11'),
  schoolId: new ObjectId('6740f0aaa9e3b54d2c1f09f0'),
  code: 'SOFT-210',
  name: 'Arquitectura <b>de</b> software',
  powerCampusName: 'ARQ SOFTWARE',
};
const data = { course, schoolName: 'Ingeniería del Software', appBaseUrl: 'https://sgc.test' };

function createService({ sendMail }) {
  const logged = [];
  const published = [];
  const service = createNotificationsService({
    mailer: { sendMail },
    usersService: {
      listRecipientsByRole: async (role) => [
        { _id: new ObjectId(), email: `${role}@ucenfotec.ac.cr`, preferredLanguage: 'en' },
      ],
      findDirectorBySchool: async () => ({
        _id: new ObjectId(),
        email: 'director@ucenfotec.ac.cr',
        preferredLanguage: 'es',
      }),
    },
    publish: (...args) => published.push(args),
    logger: { error: (msg, fields) => logged.push({ msg, fields }) },
    env: { appBaseUrl: 'https://sgc.test' },
  });
  return { service, logged, published };
}

describe('RF-036 email to curriculum development', () => {
  it('CA1 includes code, name, school and a link built from APP_BASE_URL', () => {
    const email = buildCourseEmail('submitted', { ...data, language: 'es' });
    assert.equal(
      email.subject,
      '[SGC] Nuevo curso para revisión: SOFT-210 · Arquitectura <b>de</b> software',
    );
    assert.ok(email.html.includes('Ingeniería del Software'));
    assert.ok(
      email.html.includes('https://sgc.test/pages/course-review.html?id=6740f1c2a9e3b54d2c1f0a11'),
    );
  });

  it('SEC-07 escapes user data in the HTML body', () => {
    const email = buildCourseEmail('submitted', { ...data, language: 'es' });
    assert.ok(email.html.includes('Arquitectura &lt;b&gt;de&lt;/b&gt; software'));
    assert.ok(!email.html.includes('<b>de</b>'));
  });

  it('I18N-13 uses the language of the recipient and falls back to spanish', () => {
    assert.match(
      buildCourseEmail('submitted', { ...data, language: 'en' }).subject,
      /New course for review/,
    );
    assert.match(buildCourseEmail('submitted', { ...data, language: 'fr' }).subject, /Nuevo curso/);
  });

  it('sends the email and publishes the desktop event (RF-037)', async () => {
    const sent = [];
    const { service, published } = createService({
      sendMail: async (message) => sent.push(message),
    });
    await service.courseSubmitted({ course, schoolName: 'Ingeniería del Software' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'curriculum_development@ucenfotec.ac.cr');
    assert.equal(published[0][1], 'course_submitted');
    assert.deepEqual(published[0][2], {
      courseId: course._id.toString(),
      code: 'SOFT-210',
      name: course.name,
    });
  });

  it('CA2 never rejects when the mail service fails and logs the error', async () => {
    const { service, logged } = createService({
      sendMail: async () => {
        throw new Error('SMTP caído');
      },
    });
    await service.courseSubmitted({ course, schoolName: 'Ingeniería del Software' });
    assert.equal(logged[0].msg, 'email_failed');
    assert.equal(logged[0].fields.courseId, course._id.toString());
  });
});

describe('RF-038 approval notice', () => {
  it('CA1 and CA2 notify the school director and the vice rector with the Power Campus name', async () => {
    const sent = [];
    const { service } = createService({ sendMail: async (message) => sent.push(message) });
    await service.courseApproved({ course, schoolName: 'Ingeniería del Software' });
    assert.deepEqual(
      sent.map((message) => message.to),
      ['director@ucenfotec.ac.cr', 'vice_rector@ucenfotec.ac.cr'],
    );
    assert.ok(sent[1].html.includes('ARQ SOFTWARE'));
    assert.ok(sent[1].html.includes('/pages/course-detail.html?id='));
  });

  it('CA3 a mail failure does not reject', async () => {
    const { service, logged } = createService({
      sendMail: async () => Promise.reject(new Error('fallo')),
    });
    await service.courseApproved({ course, schoolName: 'Ingeniería del Software' });
    assert.equal(logged.length, 2);
  });
});
