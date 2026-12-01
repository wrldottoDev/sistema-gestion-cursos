// Datos ficticios para las pruebas (TEST-11). Insertan directo en la base para no depender de la API.
import { ObjectId } from 'mongodb';
import { ROLES } from '../../../shared/domain/constants.js';
import { normalizeText } from '../../../shared/text/normalize-text.js';
import { testPasswordHash } from './server.js';

let sequence = 0;

/**
 * Inserta un usuario con la contraseña de prueba. Los Directores reciben una escuela (id nuevo si no se indica).
 * @param {import('mongodb').Db} db
 * @param {{ role?: string, schoolId?: ObjectId, email?: string }} [overrides]
 */
export async function createUser(db, { role = ROLES.ADMIN, schoolId, ...overrides } = {}) {
  sequence += 1;
  const now = new Date();
  const user = {
    firstName: 'Usuario',
    lastName: `Prueba ${sequence}`,
    nationalId: String(100000000 + sequence),
    email: `usuario${sequence}.${role}@ucenfotec.ac.cr`.replaceAll('_', ''),
    personalEmail: null,
    phone: '88887777',
    birthDate: new Date('1990-05-20T00:00:00.000Z'),
    sex: 'female',
    role,
    ...(role === ROLES.SCHOOL_DIRECTOR && { schoolId: schoolId ?? new ObjectId() }),
    passwordHash: await testPasswordHash(),
    preferredLanguage: 'es',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  user.searchText = normalizeText(
    `${user.firstName} ${user.lastName} ${user.nationalId} ${user.email}`,
  );
  const { insertedId } = await db.collection('users').insertOne(user);
  return { ...user, _id: insertedId, id: insertedId.toString() };
}

/** Crea un usuario de cada rol. Devuelve { admin, curriculum, director, rector, viceRector }. */
export async function createUsersOfEveryRole(db) {
  return {
    admin: await createUser(db, { role: ROLES.ADMIN }),
    curriculum: await createUser(db, { role: ROLES.CURRICULUM_DEVELOPMENT }),
    director: await createUser(db, { role: ROLES.SCHOOL_DIRECTOR }),
    rector: await createUser(db, { role: ROLES.RECTOR }),
    viceRector: await createUser(db, { role: ROLES.VICE_RECTOR }),
  };
}

/** Cuerpo válido para POST /users. */
export function validUserInput(overrides = {}) {
  sequence += 1;
  return {
    firstName: 'Carla',
    lastName: 'Jiménez Ruiz',
    nationalId: String(200000000 + sequence),
    email: `carla${sequence}@ucenfotec.ac.cr`,
    phone: '88776655',
    birthDate: '1992-03-10',
    sex: 'female',
    role: ROLES.CURRICULUM_DEVELOPMENT,
    password: 'Segura123',
    ...overrides,
  };
}
