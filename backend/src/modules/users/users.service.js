// Reglas de negocio de usuarios (RF-003 a RF-007, RN-01 a RN-04, RN-29). No conoce HTTP (ARC-04).
import { ObjectId } from 'mongodb';
import { AppError, assertValid } from '../../lib/errors.js';
import { assertUploadedFile } from '../../lib/file-signature.js';
import { isObjectIdString } from '../../lib/http-input.js';
import { PHOTO_MAX_BYTES, ROLES, UNIQUE_ROLES } from '../../../../shared/domain/constants.js';
import { normalizeText } from '../../../../shared/text/normalize-text.js';
import { isBlank } from '../../../../shared/validation/rules.js';
import { validateUser } from '../../../../shared/validation/user-rules.js';

const TEXT_FIELDS = ['firstName', 'lastName', 'nationalId', 'email', 'phone', 'sex', 'role'];
const PHOTO_TYPES = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}); // RF-003 CA3

function conflict(code, field, params) {
  return new AppError(409, code, { errors: [{ field, code, ...(params && { params }) }] });
}

/** Rechaza valores que no sean texto antes de validar o consultar (SEC-04, SEC-05). */
function assertStringFields(input) {
  const errors = Object.entries(input)
    .filter(([, value]) => value !== null && typeof value !== 'string')
    .map(([field]) => ({ field, code: 'invalid_format', params: { format: 'text' } }));
  assertValid(errors);
}

function toBirthDate(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

function buildSearchText(user) {
  return normalizeText(`${user.firstName} ${user.lastName} ${user.nationalId} ${user.email}`);
}

/** Campos de texto normalizados (trim; correo en minúsculas) presentes en la entrada (DB-23). */
function normalizeInput(input) {
  const normalized = {};
  for (const field of TEXT_FIELDS) {
    if (typeof input[field] === 'string') normalized[field] = input[field].trim();
  }
  if (normalized.email) normalized.email = normalized.email.toLowerCase();
  if (input.personalEmail !== undefined) {
    normalized.personalEmail = isBlank(input.personalEmail) ? null : input.personalEmail.trim();
  }
  if (input.birthDate !== undefined) normalized.birthDate = input.birthDate;
  if (input.preferredLanguage !== undefined) normalized.preferredLanguage = input.preferredLanguage;
  return normalized;
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./users.repository.js').createUsersRepository>} deps.usersRepository
 * @param {ReturnType<import('../../db/files-store.js').createFilesStore>} deps.filesStore
 * @param {(password: string) => Promise<string>} deps.hashPassword
 * @param {(userId: string) => Promise<unknown>} deps.revokeSessions Borra las sesiones del usuario.
 * @param {(schoolId: ObjectId) => Promise<boolean>} deps.schoolExists Servicio de catálogos.
 * @param {(userId: ObjectId) => Promise<number>} deps.countCoursesCreatedBy Servicio de cursos.
 * @param {() => Date} [deps.clock]
 */
export function createUsersService({
  usersRepository,
  filesStore,
  hashPassword,
  revokeSessions,
  schoolExists,
  countCoursesCreatedBy,
  clock = () => new Date(),
}) {
  async function findExisting(userId) {
    const user = await usersRepository.findById(userId);
    if (!user) throw new AppError(404, 'not_found');
    return user;
  }

  /** RF-004 CA3: devuelve el ObjectId de la escuela del Director, o undefined para los demás roles. */
  async function resolveSchoolId(role, schoolId) {
    if (role !== ROLES.SCHOOL_DIRECTOR) return undefined;
    const isValid = isObjectIdString(schoolId) && (await schoolExists(new ObjectId(schoolId)));
    assertValid(isValid ? [] : [{ field: 'schoolId', code: 'invalid_reference', params: {} }]);
    return new ObjectId(schoolId);
  }

  /** RF-003 CA2, RN-03: la verificación previa da el mensaje por campo; el índice único es la garantía. */
  async function assertUnique({ email, nationalId, role, schoolId }, excludeId) {
    if (email && (await usersRepository.findOtherByField('email', email, excludeId))) {
      throw conflict('duplicate_value', 'email');
    }
    if (
      nationalId &&
      (await usersRepository.findOtherByField('nationalId', nationalId, excludeId))
    ) {
      throw conflict('duplicate_value', 'nationalId');
    }
    if (
      UNIQUE_ROLES.includes(role) &&
      (await usersRepository.countOthersByRole(role, excludeId)) > 0
    ) {
      throw conflict('unique_role_taken', 'role');
    }
    if (schoolId && (await usersRepository.findOtherDirectorOfSchool(schoolId, excludeId))) {
      throw conflict('duplicate_value', 'schoolId');
    }
  }

  async function buildChanges(input, existing) {
    const merged = { role: existing.role, schoolId: existing.schoolId?.toString(), ...input };
    assertValid(validateUser(merged, { today: clock(), partial: true }));

    const changes = normalizeInput(input);
    const schoolId = await resolveSchoolId(merged.role, merged.schoolId);
    await assertUnique({ ...changes, schoolId }, existing._id);

    if (changes.birthDate) changes.birthDate = toBirthDate(changes.birthDate);
    if (!isBlank(input.password)) changes.passwordHash = await hashPassword(input.password);
    if (schoolId) changes.schoolId = schoolId;
    return { changes, unset: schoolId ? [] : ['schoolId'] };
  }

  return {
    findByEmail: (email) => usersRepository.findByEmail(email),

    /** AUTH-09: usuario mínimo de la sesión; null si ya no existe. */
    async findSessionUser(userId) {
      if (!isObjectIdString(userId)) return null;
      const user = await usersRepository.findSessionUser(new ObjectId(userId));
      if (!user) return null;
      return {
        id: user._id,
        role: user.role,
        schoolId: user.schoolId ?? null,
        preferredLanguage: user.preferredLanguage ?? 'es',
      };
    },

    /** Datos del propio usuario para GET /auth/me. */
    async getProfile(userId) {
      const user = await findExisting(userId);
      return {
        id: user._id.toString(),
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId?.toString() ?? null,
        preferredLanguage: user.preferredLanguage,
      };
    },

    /** RF-044 CA3: guarda el idioma preferido del propio usuario. */
    async updatePreferences(userId, { preferredLanguage }) {
      assertValid(validateUser({ preferredLanguage }, { today: clock(), partial: true }));
      if (preferredLanguage === undefined) {
        assertValid([{ field: 'preferredLanguage', code: 'required', params: {} }]);
      }
      await usersRepository.updateById(userId, { set: { preferredLanguage, updatedAt: clock() } });
      return { preferredLanguage };
    },

    /** RF-005 CA1, RF-007: listado paginado con búsqueda sin tildes y filtro por rol. */
    list: (filters, pagination) => usersRepository.list(filters, pagination),

    getById: (userId) => findExisting(userId),

    /** RF-003, RF-004: registra un usuario con rol único y contraseña guardada solo como hash. */
    async create(input) {
      assertStringFields(input);
      assertValid(validateUser(input, { today: clock() }));

      const fields = normalizeInput(input);
      const schoolId = await resolveSchoolId(fields.role, input.schoolId);
      await assertUnique({ ...fields, schoolId });

      const now = clock();
      return usersRepository.insert({
        ...fields,
        personalEmail: fields.personalEmail ?? null,
        birthDate: toBirthDate(fields.birthDate),
        ...(schoolId && { schoolId }),
        passwordHash: await hashPassword(input.password),
        preferredLanguage: fields.preferredLanguage ?? 'es',
        searchText: buildSearchText(fields),
        createdAt: now,
        updatedAt: now,
      });
    },

    /** RF-005 CA2-CA3: modifica con las mismas validaciones; la contraseña vacía conserva la anterior. */
    async update(userId, input, actor) {
      assertStringFields(input);
      const existing = await findExisting(userId);
      const isOwnAdminDemotion =
        actor.id.equals(userId) && input.role !== undefined && input.role !== existing.role;
      if (isOwnAdminDemotion) throw conflict('self_deletion_forbidden', 'role'); // AUTH-16

      const { changes, unset } = await buildChanges(input, existing);
      const searchText = buildSearchText({ ...existing, ...changes });
      const updated = await usersRepository.updateById(userId, {
        set: { ...changes, searchText, updatedAt: clock() },
        unset,
      });
      const mustSignInAgain = changes.role !== undefined && changes.role !== existing.role;
      if (mustSignInAgain || changes.passwordHash) await revokeSessions(userId.toString()); // AUTH-22
      return updated;
    },

    /** RF-006, RN-29: elimina al usuario, su foto y sus sesiones, con las restricciones de la ERS. */
    async remove(userId, actor) {
      const user = await findExisting(userId);
      if (actor.id.equals(userId)) throw conflict('self_deletion_forbidden', 'id');
      if (user.role === ROLES.SCHOOL_DIRECTOR) {
        const count = await countCoursesCreatedBy(userId);
        if (count > 0) throw conflict('director_has_courses', 'id', { count });
      }
      await usersRepository.deleteById(userId);
      if (user.photoFileId) await filesStore.remove(user.photoFileId);
      await revokeSessions(userId.toString());
    },

    /** RF-003 CA3, RN-20: reemplaza la fotografía (PNG, JPG o WEBP de hasta 500 KB). */
    async setPhoto(userId, file) {
      const user = await findExisting(userId);
      const { contentType } = assertUploadedFile(file, {
        allowedTypes: PHOTO_TYPES,
        maxBytes: PHOTO_MAX_BYTES,
        field: 'photo',
      });
      const photoFileId = await filesStore.save({
        buffer: file.buffer,
        fileName: file.originalname,
        contentType,
        ownerId: userId,
      });
      await usersRepository.updateById(userId, { set: { photoFileId, updatedAt: clock() } });
      if (user.photoFileId) await filesStore.remove(user.photoFileId);
    },

    /** Devuelve el tipo de contenido y una función que envía la foto al destino indicado. */
    async getPhoto(userId) {
      const user = await findExisting(userId);
      const info = user.photoFileId ? await filesStore.findInfo(user.photoFileId) : null;
      if (!info) throw new AppError(404, 'not_found');
      return {
        contentType: info.metadata.contentType,
        pipeTo: (destination) => filesStore.stream(user.photoFileId, destination),
      };
    },

    async removePhoto(userId) {
      const user = await findExisting(userId);
      if (!user.photoFileId) return;
      await usersRepository.updateById(userId, {
        set: { updatedAt: clock() },
        unset: ['photoFileId'],
      });
      await filesStore.remove(user.photoFileId);
    },

    // Funciones públicas para otros módulos (ARC-06): notificaciones, catálogos y cursos.
    listRecipientsByRole: (role) => usersRepository.listByRole(role),
    findDirectorBySchool: (schoolId) => usersRepository.findDirectorBySchool(schoolId),
    countBySchool: (schoolId) => usersRepository.countBySchool(schoolId),
    /** Nombre completo por id para mostrar autores; los eliminados no aparecen (DB-24, PV-26). */
    async findFullNamesByIds(ids) {
      const users = await usersRepository.findNamesByIds(ids);
      return new Map(
        users.map((user) => [user._id.toString(), `${user.firstName} ${user.lastName}`]),
      );
    },
  };
}
