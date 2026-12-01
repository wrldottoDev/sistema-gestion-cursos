// Script de migraciones numeradas, idempotentes y solo hacia adelante: npm run db:migrate (DB-15).
import { MongoClient } from 'mongodb';
import { env } from '../config/env.js';
import { runMigrations } from './run-migrations.js';

const client = new MongoClient(env.mongodbUri, { appName: 'sgc-migrations' });
await client.connect();
try {
  await runMigrations(client.db(env.mongodbDbName));
} finally {
  await client.close();
}
