// Colección users con su validador e índices únicos (11 §7.3: RF-003 CA2, RN-03, PV-07).
import { ROLES, UNIQUE_ROLES } from '../../../../shared/domain/constants.js';
import { usersValidator } from '../../modules/users/users.schema.js';
import { ensureCollection } from '../ensure-collection.js';

export async function up(db) {
  await ensureCollection(db, 'users', usersValidator);

  const users = db.collection('users');
  await users.createIndex({ email: 1 }, { name: 'uniq_email', unique: true });
  await users.createIndex({ nationalId: 1 }, { name: 'uniq_national_id', unique: true });
  await users.createIndex(
    { role: 1 },
    {
      name: 'uniq_institutional_role', // RN-03: un solo admin, rector y vice_rector
      unique: true,
      partialFilterExpression: { role: { $in: [...UNIQUE_ROLES] } },
    },
  );
  await users.createIndex(
    { schoolId: 1 },
    {
      name: 'uniq_school_director', // un Director por escuela y una escuela por Director
      unique: true,
      partialFilterExpression: { role: ROLES.SCHOOL_DIRECTOR, schoolId: { $exists: true } },
    },
  );
}
