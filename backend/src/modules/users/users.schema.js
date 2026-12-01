// Validador $jsonSchema de la colección users (DB-03). Lo aplica la migración 0001.
import { LANGUAGES, ROLES, SEXES } from '../../../../shared/domain/constants.js';

export const usersValidator = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: [
      '_id',
      'firstName',
      'lastName',
      'nationalId',
      'email',
      'phone',
      'birthDate',
      'sex',
      'role',
      'passwordHash',
      'preferredLanguage',
      'searchText',
      'createdAt',
      'updatedAt',
    ],
    properties: {
      _id: { bsonType: 'objectId' },
      firstName: { bsonType: 'string', minLength: 2, maxLength: 80 },
      lastName: { bsonType: 'string', minLength: 2, maxLength: 80 },
      nationalId: { bsonType: 'string', pattern: '^[0-9]{9,12}$' }, // RF-003 CA1
      email: { bsonType: 'string', pattern: '^[^@\\s]+@ucenfotec\\.ac\\.cr$' },
      personalEmail: { bsonType: ['string', 'null'], maxLength: 254 },
      phone: { bsonType: 'string', pattern: '^[0-9]{8}$' },
      birthDate: { bsonType: 'date' },
      sex: { enum: [...SEXES] }, // PV-12
      role: { enum: Object.values(ROLES) }, // RN-02
      // Solo existe en el Director de Escuela; se omite en los demás roles (índice uniq_school_director).
      schoolId: { bsonType: 'objectId' },
      photoFileId: { bsonType: 'objectId' },
      passwordHash: { bsonType: 'string' },
      preferredLanguage: { enum: [...LANGUAGES] },
      searchText: { bsonType: 'string' },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
};
