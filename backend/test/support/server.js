// Servidor de prueba: una base *_test propia por archivo de pruebas, migrada y borrada al cerrar (TEST-06, TEST-07).
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/load-env.js';
import { runMigrations } from '../../src/db/run-migrations.js';
import { hashPassword } from '../../src/lib/passwords.js';

/** Origen que las pruebas envían en la cabecera Origin; coincide con APP_BASE_URL (SEC-09). */
export const ORIGIN = 'http://sgc.test';
/** Contraseña ficticia de todos los usuarios de prueba (TEST-11). */
export const TEST_PASSWORD = 'Prueba123';

const MONGODB_URI = process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27018';
let passwordHashPromise;

/** El hash PBKDF2 es costoso: se calcula una vez por proceso y se reutiliza en los usuarios de prueba. */
export function testPasswordHash() {
  passwordHashPromise ??= hashPassword(TEST_PASSWORD);
  return passwordHashPromise;
}

/**
 * Levanta la aplicación en un puerto efímero con dobles de las integraciones externas (TEST-05).
 * @param {{ integrations?: object, env?: Record<string, string> }} [overrides]
 */
export async function startTestServer({ integrations = {}, env: envOverrides = {} } = {}) {
  const dbName = `sgc_${randomUUID().slice(0, 8)}_test`;
  if (!dbName.endsWith('_test'))
    throw new Error(`Las pruebas solo pueden usar una base *_test (actual: ${dbName})`);

  const env = loadEnv({
    NODE_ENV: 'test',
    APP_BASE_URL: ORIGIN,
    MONGODB_URI,
    MONGODB_DB_NAME: dbName,
    SESSION_SECRET: 'secreto-de-prueba-con-32-caracteres!!',
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    ...envOverrides,
  });
  const mongoClient = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoClient.connect();
  const db = mongoClient.db(dbName);
  await runMigrations(db);

  const sentEmails = [];
  const app = createApp({
    env,
    db,
    mongoClient,
    dummyPasswordHash: await testPasswordHash(),
    integrations: {
      googleIdentity: { verifyCredential: async () => null },
      mailer: { sendMail: async (message) => sentEmails.push(message) },
      gemini: { generateText: async () => 'Texto sugerido de prueba.' },
      ...integrations,
    },
  });
  const server = app.listen(0);
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    baseUrl,
    db,
    sentEmails,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.dropDatabase();
      await mongoClient.close();
    },
  };
}

/**
 * Petición a la API con Origin válido. Devuelve status, cabeceras y cuerpo JSON (o null).
 * @param {{ baseUrl: string }} server
 * @param {string} method
 * @param {string} path Ruta relativa a /api/v1.
 * @param {{ cookie?: string, body?: unknown, headers?: Record<string, string>, form?: FormData }} [options]
 */
export async function api(server, method, path, { cookie, body, headers = {}, form } = {}) {
  const response = await fetch(`${server.baseUrl}/api/v1${path}`, {
    method,
    headers: {
      Origin: ORIGIN,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(cookie && { Cookie: cookie }),
      ...headers,
    },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const isJson = (response.headers.get('content-type') ?? '').includes('json');
  return {
    status: response.status,
    headers: response.headers,
    body: isJson ? await response.json() : null,
    response,
  };
}

/** Inicia sesión local y devuelve la cabecera Cookie para las siguientes peticiones. */
export async function loginAs(server, user) {
  const { status, headers } = await api(server, 'POST', '/auth/login', {
    body: { email: user.email, password: TEST_PASSWORD },
  });
  if (status !== 200) throw new Error(`No se pudo iniciar sesión como ${user.email}: ${status}`);
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}
