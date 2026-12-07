// Arranque: configuración, conexión a MongoDB, escucha y cierre ordenado (NODE-01).
import { MongoClient } from 'mongodb';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { hashPassword } from './lib/passwords.js';

const mongoClient = new MongoClient(env.mongodbUri, { appName: 'sgc-cenfotec' });
await mongoClient.connect();
const db = mongoClient.db(env.mongodbDbName);

// Hash de relleno: se compara contra él cuando el correo no existe para igualar tiempos (RNF-011).
const dummyPasswordHash = await hashPassword(crypto.randomUUID());

const app = createApp({ env, db, mongoClient, dummyPasswordHash });
const server = app.listen(env.port, (error) => {
  if (error) throw error;
  logger.info('server_started', { port: env.port });
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await mongoClient.close();
      logger.info('server_stopped', { signal });
    });
    server.closeAllConnections(); // las conexiones SSE nunca quedan inactivas
  });
}
