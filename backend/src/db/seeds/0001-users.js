// Usuarios de los cuatro roles globales para desarrollo. Los Directores se crean con las escuelas.
// Datos ficticios (TEST-11); la contraseña llega cifrada desde SEED_USER_PASSWORD.
import { ROLES } from '../../../../shared/domain/constants.js';
import { normalizeText } from '../../../../shared/text/normalize-text.js';

const USERS = [
  {
    firstName: 'Marco',
    lastName: 'Salazar Mora',
    nationalId: '101110111',
    email: 'admin@ucenfotec.ac.cr',
    phone: '88880001',
    role: ROLES.ADMIN,
  },
  {
    firstName: 'Laura',
    lastName: 'Chaves Rojas',
    nationalId: '202220222',
    email: 'curricular@ucenfotec.ac.cr',
    phone: '88880002',
    role: ROLES.CURRICULUM_DEVELOPMENT,
  },
  {
    firstName: 'Ana',
    lastName: 'Mora Quesada',
    nationalId: '303330333',
    email: 'rectoria@ucenfotec.ac.cr',
    phone: '88880003',
    role: ROLES.RECTOR,
  },
  {
    firstName: 'Luis',
    lastName: 'Solís Vargas',
    nationalId: '404440444',
    email: 'vicerrectoria@ucenfotec.ac.cr',
    phone: '88880004',
    role: ROLES.VICE_RECTOR,
  },
];

/** Construye el documento completo de un usuario de prueba. La reutilizan otras semillas. */
export function buildSeedUser(user, { passwordHash, now }) {
  return {
    ...user,
    personalEmail: null,
    birthDate: new Date('1990-01-15T00:00:00.000Z'),
    sex: 'female',
    passwordHash,
    preferredLanguage: 'es',
    searchText: normalizeText(
      `${user.firstName} ${user.lastName} ${user.nationalId} ${user.email}`,
    ),
    createdAt: now,
    updatedAt: now,
  };
}

export async function seed(db, context) {
  const users = db.collection('users');
  for (const user of USERS) {
    // Idempotente: solo inserta si el correo no existe; nunca pisa un usuario real.
    await users.updateOne(
      { email: user.email },
      { $setOnInsert: buildSeedUser(user, context) },
      { upsert: true },
    );
  }
}
