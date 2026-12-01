import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createUser, createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer, TEST_PASSWORD } from '../../support/server.js';

describe('RF-002 local login', () => {
  let server;
  let users;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
  });
  after(() => server.close());

  it('CA1 signs in and returns the home view of the role', async () => {
    const admin = await api(server, 'POST', '/auth/login', {
      body: { email: users.admin.email, password: TEST_PASSWORD },
    });
    assert.equal(admin.status, 200);
    assert.deepEqual(admin.body, { data: { homePath: '/pages/users.html' } });

    const rector = await api(server, 'POST', '/auth/login', {
      body: { email: users.rector.email.toUpperCase(), password: TEST_PASSWORD },
    });
    assert.equal(rector.body.data.homePath, '/pages/courses.html');
  });

  it('CA2 RNF-011 answers the same generic error for unknown email and wrong password', async () => {
    const unknown = await api(server, 'POST', '/auth/login', {
      body: { email: 'nadie@ucenfotec.ac.cr', password: TEST_PASSWORD },
    });
    const wrong = await api(server, 'POST', '/auth/login', {
      body: { email: users.admin.email, password: 'Incorrecta1' },
    });
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    assert.equal(unknown.body.code, 'invalid_credentials');
    assert.deepEqual({ ...unknown.body, requestId: null }, { ...wrong.body, requestId: null });
    assert.equal(unknown.headers.getSetCookie().length, 0);
  });

  it('CA3 rejects empty fields and other domains with field errors before authenticating', async () => {
    const empty = await api(server, 'POST', '/auth/login', { body: { email: '', password: '' } });
    assert.equal(empty.status, 422);
    assert.deepEqual(
      empty.body.errors.map((error) => error.field),
      ['email', 'password'],
    );

    const domain = await api(server, 'POST', '/auth/login', {
      body: { email: 'ana@gmail.com', password: TEST_PASSWORD },
    });
    assert.equal(domain.body.errors[0].code, 'invalid_email_domain');
  });

  it('rejects NoSQL operators in the credentials without creating a session', async () => {
    const response = await api(server, 'POST', '/auth/login', {
      body: { email: { $ne: null }, password: { $ne: null } },
    });
    assert.equal(response.status, 422);
    assert.equal(response.headers.getSetCookie().length, 0);
  });

  it('SEC-23 blocks the sixth attempt after five failures', async () => {
    const victim = await createUser(server.db, { role: 'curriculum_development' });
    const attempt = () =>
      api(server, 'POST', '/auth/login', {
        body: { email: victim.email, password: 'Incorrecta1' },
      });
    for (let index = 0; index < 5; index += 1) assert.equal((await attempt()).status, 401);
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'too_many_requests');
  });
});

describe('AUTH session and access control', () => {
  let server;
  let users;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
  });
  after(() => server.close());

  it('AUTH-10 answers 401 without a session', async () => {
    for (const path of ['/auth/me', '/users', '/notifications/stream']) {
      const response = await api(server, 'GET', path);
      assert.equal(response.status, 401, path);
      assert.equal(response.body.code, 'unauthenticated');
    }
  });

  it('RF-008 /auth/me returns the profile and the permissions of the role', async () => {
    const cookie = await loginAs(server, users.director);
    const { status, body, headers } = await api(server, 'GET', '/auth/me', { cookie });
    assert.equal(status, 200);
    assert.equal(body.data.role, 'school_director');
    assert.equal(body.data.schoolId, users.director.schoolId.toString());
    assert.equal(body.data.homePath, '/pages/my-courses.html');
    assert.ok(body.data.permissions.includes('courses:create'));
    assert.ok(!body.data.permissions.includes('users:manage'));
    assert.equal(body.data.passwordHash, undefined);
    assert.equal(headers.get('cache-control'), 'no-store');
  });

  it('AUTH-07 issues a different session identifier after signing in', async () => {
    const config = await api(server, 'GET', '/auth/google/config');
    const beforeLogin = config.headers.getSetCookie()[0].split(';')[0];
    const login = await api(server, 'POST', '/auth/login', {
      cookie: beforeLogin,
      body: { email: users.admin.email, password: TEST_PASSWORD },
    });
    const afterLogin = login.headers.getSetCookie()[0].split(';')[0];
    assert.notEqual(afterLogin, beforeLogin);
    assert.match(login.headers.getSetCookie()[0], /HttpOnly/);
    assert.match(login.headers.getSetCookie()[0], /SameSite=Lax/);
  });

  it('AUTH-09 a deleted user loses access immediately', async () => {
    const temporary = await createUser(server.db, { role: 'curriculum_development' });
    const cookie = await loginAs(server, temporary);
    await server.db.collection('users').deleteOne({ _id: temporary._id });
    assert.equal((await api(server, 'GET', '/auth/me', { cookie })).status, 401);
  });

  it('AUTH-20 logout destroys the session', async () => {
    const cookie = await loginAs(server, users.rector);
    assert.equal((await api(server, 'POST', '/auth/logout', { cookie })).status, 204);
    assert.equal((await api(server, 'GET', '/auth/me', { cookie })).status, 401);
  });

  it('RF-044 CA3 saves the preferred language and rejects other values', async () => {
    const cookie = await loginAs(server, users.viceRector);
    const saved = await api(server, 'PATCH', '/me/preferences', {
      cookie,
      body: { preferredLanguage: 'en' },
    });
    assert.deepEqual(saved.body, { data: { preferredLanguage: 'en' } });
    assert.equal(
      (await api(server, 'GET', '/auth/me', { cookie })).body.data.preferredLanguage,
      'en',
    );

    const invalid = await api(server, 'PATCH', '/me/preferences', {
      cookie,
      body: { preferredLanguage: 'fr' },
    });
    assert.equal(invalid.status, 422);
    const unknown = await api(server, 'PATCH', '/me/preferences', {
      cookie,
      body: { role: 'admin' },
    });
    assert.equal(unknown.body.errors[0].code, 'unknown_field');
  });
});

describe('SEC-09 CSRF defense and error format', () => {
  let server;

  before(async () => {
    server = await startTestServer();
  });
  after(() => server.close());

  it('rejects a POST without Origin or from another origin', async () => {
    const body = { email: 'a@ucenfotec.ac.cr', password: 'x' };
    const foreign = await api(server, 'POST', '/auth/login', {
      body,
      headers: { Origin: 'https://evil.test' },
    });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.body.code, 'origin_not_allowed');

    const missing = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(missing.status, 403);
  });

  it('rejects a body that is not JSON with 415', async () => {
    const response = await api(server, 'POST', '/auth/login', {
      headers: { 'Content-Type': 'text/plain' },
      form: '{"email":"a@ucenfotec.ac.cr"}',
    });
    assert.equal(response.status, 415);
    assert.equal(response.body.code, 'unsupported_media_type');
  });

  it('answers Problem Details for malformed JSON and unknown routes', async () => {
    const malformed = await api(server, 'POST', '/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      form: '{no es json',
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.code, 'malformed_json');
    assert.match(malformed.headers.get('content-type'), /application\/problem\+json/);

    const notFound = await api(server, 'GET', '/no-existe');
    assert.equal(notFound.status, 404);
    assert.deepEqual(Object.keys(notFound.body).sort(), [
      'code',
      'detail',
      'instance',
      'requestId',
      'status',
      'title',
      'type',
    ]);
    assert.equal(notFound.body.requestId, notFound.headers.get('x-request-id'));
  });

  it('SEC-08 sends security headers on pages too', async () => {
    const page = await fetch(`${server.baseUrl}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(page.headers.get('x-powered-by'), null);
  });
});

describe('RF-001 Google sign in', () => {
  let server;
  let admin;
  const accounts = {
    'token-registrado': () => admin.email,
    'token-no-registrado': () => 'externo@ucenfotec.ac.cr',
    'token-otro-dominio': () => null,
  };

  before(async () => {
    server = await startTestServer({
      integrations: {
        googleIdentity: {
          verifyCredential: async (credential) => {
            if (!accounts[credential]) throw new Error('firma inválida');
            return accounts[credential]();
          },
        },
      },
    });
    admin = await createUser(server.db, { role: 'admin' });
  });
  after(() => server.close());

  it('AUTH-19 returns the public client id and a nonce', async () => {
    const { status, body } = await api(server, 'GET', '/auth/google/config');
    assert.equal(status, 200);
    assert.equal(body.data.clientId, 'test-client-id.apps.googleusercontent.com');
    assert.match(body.data.nonce, /^[0-9a-f-]{36}$/);
  });

  it('CA1 signs in a registered user', async () => {
    const response = await api(server, 'POST', '/auth/google', {
      body: { credential: 'token-registrado' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.homePath, '/pages/users.html');
    const cookie = response.headers.getSetCookie()[0].split(';')[0];
    assert.equal((await api(server, 'GET', '/auth/me', { cookie })).body.data.email, admin.email);
  });

  it('CA2 denies an unregistered account without creating a user', async () => {
    const usersBefore = await server.db.collection('users').countDocuments();
    const response = await api(server, 'POST', '/auth/google', {
      body: { credential: 'token-no-registrado' },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.code, 'account_not_authorized');
    assert.equal(await server.db.collection('users').countDocuments(), usersBefore);
  });

  it('CA3 rejects another domain and an invalid token', async () => {
    const domain = await api(server, 'POST', '/auth/google', {
      body: { credential: 'token-otro-dominio' },
    });
    assert.equal(domain.status, 403);
    const invalid = await api(server, 'POST', '/auth/google', {
      body: { credential: 'token-falso' },
    });
    assert.equal(invalid.status, 401);
    assert.equal(invalid.body.code, 'invalid_google_token');
  });

  it('AUTH-04 ignores an identity declared by the client', async () => {
    const response = await api(server, 'POST', '/auth/google', { body: { email: admin.email } });
    assert.equal(response.status, 422);
    assert.equal(response.body.errors[0].code, 'unknown_field');
  });
});
