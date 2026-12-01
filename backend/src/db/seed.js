// Datos iniciales de desarrollo: npm run db:seed. Ejecuta en orden los archivos de db/seeds/ (DB-16).
import { readdir } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { hashPassword } from '../lib/passwords.js';

const SEEDS_DIR = new URL('./seeds/', import.meta.url);

if (env.isProduction) throw new Error('La semilla no se ejecuta en producción (DB-16)');
if (!env.seedUserPassword)
  throw new Error('Defina SEED_USER_PASSWORD en .env para crear los usuarios de prueba');

const client = new MongoClient(env.mongodbUri, { appName: 'sgc-seed' });
await client.connect();
try {
  const db = client.db(env.mongodbDbName);
  const passwordHash = await hashPassword(env.seedUserPassword);
  const files = (await readdir(SEEDS_DIR)).filter((name) => /^\d{4}-.+\.js$/.test(name)).sort();
  for (const file of files) {
    const { seed } = await import(new URL(file, SEEDS_DIR).href);
    await seed(db, { passwordHash, now: new Date() });
    logger.info('seed_applied', { id: file.replace(/\.js$/, '') });
  }
} finally {
  await client.close();
}
