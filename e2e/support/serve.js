// Servidor de las pruebas E2E: recrea la base de prueba, aplica migraciones y semillas y arranca.
import { MongoClient } from 'mongodb';
import { env } from '../../backend/src/config/env.js';
import { runMigrations } from '../../backend/src/db/run-migrations.js';

// Protección: solo se borra una base cuyo nombre indique que es de E2E.
if (!env.mongodbDbName.endsWith('_e2e')) {
  throw new Error(`Base de datos no permitida para E2E: ${env.mongodbDbName}`);
}

const client = new MongoClient(env.mongodbUri, { appName: 'sgc-e2e-setup' });
await client.connect();
try {
  const db = client.db(env.mongodbDbName);
  await db.dropDatabase();
  await runMigrations(db);
} finally {
  await client.close();
}
await import('../../backend/src/db/seed.js');
await import('../../backend/src/server.js');
