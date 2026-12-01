// Variables del servidor E2E. Solo valores de prueba para una base local desechable, nunca de producción.
const port = process.env.E2E_PORT ?? '3300';

export const E2E_ENV = Object.freeze({
  NODE_ENV: 'test',
  PORT: port,
  APP_BASE_URL: `http://localhost:${port}`,
  MONGODB_URI: process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27018',
  MONGODB_DB_NAME: 'sgc_e2e',
  SESSION_SECRET: 'e2e-session-secret-only-for-local-tests-0001',
  // Contraseña de los usuarios de la semilla (backend/src/db/seeds/) en la base de prueba.
  SEED_USER_PASSWORD: 'PruebaE2e2026',
});
