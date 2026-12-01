// Aplica las migraciones pendientes sobre la base recibida (DB-15). Sin conexión propia: la usan el script y las pruebas.
import { readdir } from 'node:fs/promises';
import { logger } from '../lib/logger.js';

const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

/**
 * Aplica en orden las migraciones que aún no están registradas en la colección `migrations`.
 * @param {import('mongodb').Db} db
 */
export async function runMigrations(db) {
  const applied = new Set(await db.collection('migrations').distinct('_id'));
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((name) => /^\d{4}-.+\.js$/.test(name))
    .sort();
  for (const file of files) {
    const id = file.replace(/\.js$/, '');
    if (applied.has(id)) continue;
    const { up } = await import(new URL(file, MIGRATIONS_DIR).href);
    await up(db);
    await db.collection('migrations').insertOne({ _id: id, appliedAt: new Date() });
    logger.info('migration_applied', { id });
  }
}
