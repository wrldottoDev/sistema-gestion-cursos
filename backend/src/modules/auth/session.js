// Sesión de servidor con cookie HttpOnly `sgc.sid` guardada en MongoDB (AUTH-06, AUTH-08).
import { MongoStore } from 'connect-mongo';
import session from 'express-session';

export const SESSIONS_COLLECTION = 'sessions';

export function createSessionMiddleware({ env, mongoClient }) {
  return session({
    name: 'sgc.sid',
    secret: env.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true, // renueva la expiración por inactividad en cada respuesta
    store: MongoStore.create({
      client: mongoClient,
      dbName: env.mongodbDbName,
      collectionName: SESSIONS_COLLECTION,
      ttl: env.sessionMaxAgeMs / 1000,
      stringify: false, // guarda la sesión como objeto para poder revocarla por userId (AUTH-22)
    }),
    cookie: {
      httpOnly: true,
      secure: env.isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: env.sessionMaxAgeMs,
    },
  });
}
