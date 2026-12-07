// Acceso a la colección de sesiones de connect-mongo para revocarlas (AUTH-22, DB-13).
import { SESSIONS_COLLECTION } from './session.js';

export function createSessionsRepository(db) {
  const sessions = db.collection(SESSIONS_COLLECTION);
  return {
    /** Borra todas las sesiones abiertas de un usuario; recibe el id como cadena. */
    deleteByUserId: (userId) => sessions.deleteMany({ 'session.userId': userId }),
  };
}
