// Capa de presentación de usuarios: entrada por lista blanca y serialización explícita (NODE-05).
import { ROLES } from '../../../../shared/domain/constants.js';
import { calculateAge } from '../../../../shared/validation/user-rules.js';
import {
  buildMeta,
  parseListQuery,
  parseObjectId,
  parseOptionalEnum,
  pickAllowed,
} from '../../lib/http-input.js';

const EDITABLE_FIELDS = [
  'firstName',
  'lastName',
  'nationalId',
  'email',
  'personalEmail',
  'phone',
  'birthDate',
  'sex',
  'role',
  'schoolId',
  'password',
  'preferredLanguage',
];
const READ_ONLY_FIELDS = ['id', 'age', 'hasPhoto', 'passwordHash', 'createdAt', 'updatedAt'];
const SORTABLE_FIELDS = ['lastName', 'firstName', 'createdAt'];

/** Nunca incluye passwordHash ni searchText; la edad se calcula al responder (API-26). */
export function toUserResponse(user, today = new Date()) {
  const birthDate = user.birthDate.toISOString().slice(0, 10);
  return {
    id: user._id.toString(),
    firstName: user.firstName,
    lastName: user.lastName,
    nationalId: user.nationalId,
    email: user.email,
    personalEmail: user.personalEmail ?? null,
    phone: user.phone,
    birthDate,
    age: calculateAge(birthDate, today),
    sex: user.sex,
    role: user.role,
    schoolId: user.schoolId?.toString() ?? null,
    preferredLanguage: user.preferredLanguage,
    hasPhoto: Boolean(user.photoFileId),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function createUsersController(usersService) {
  return {
    async list(req, res) {
      const pagination = parseListQuery(req.query, {
        sortable: SORTABLE_FIELDS,
        defaultSort: 'lastName',
      });
      const role = parseOptionalEnum(req.query.role, Object.values(ROLES), 'role');
      const { items, total } = await usersService.list({ q: pagination.q, role }, pagination);
      res.json({
        data: items.map((user) => toUserResponse(user)),
        meta: buildMeta(pagination, total),
      });
    },

    async getById(req, res) {
      const user = await usersService.getById(parseObjectId(req.params.userId));
      res.json({ data: toUserResponse(user) });
    },

    async create(req, res) {
      const input = pickAllowed(req.body, EDITABLE_FIELDS, READ_ONLY_FIELDS);
      const user = await usersService.create(input);
      res
        .status(201)
        .location(`/api/v1/users/${user._id}`)
        .json({ data: toUserResponse(user) });
    },

    async update(req, res) {
      const input = pickAllowed(req.body, EDITABLE_FIELDS, READ_ONLY_FIELDS);
      const user = await usersService.update(parseObjectId(req.params.userId), input, req.user);
      res.json({ data: toUserResponse(user) });
    },

    async remove(req, res) {
      await usersService.remove(parseObjectId(req.params.userId), req.user);
      res.status(204).end();
    },

    async setPhoto(req, res) {
      await usersService.setPhoto(parseObjectId(req.params.userId), req.file);
      res.status(204).end();
    },

    async getPhoto(req, res) {
      const photo = await usersService.getPhoto(parseObjectId(req.params.userId));
      res.type(photo.contentType).set('Content-Disposition', 'inline');
      await photo.pipeTo(res);
    },

    async removePhoto(req, res) {
      await usersService.removePhoto(parseObjectId(req.params.userId));
      res.status(204).end();
    },
  };
}
