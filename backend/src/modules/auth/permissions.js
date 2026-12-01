// Fuente única de la matriz rol → permisos (AUTH-11, 13 §7.1). La interfaz la consulta por /auth/me.
import { ROLES } from '../../../../shared/domain/constants.js';

const { ADMIN, CURRICULUM_DEVELOPMENT, SCHOOL_DIRECTOR, RECTOR, VICE_RECTOR } = ROLES;

export const PERMISSIONS = Object.freeze({
  'users:manage': [ADMIN],
  'catalogs:manage': [ADMIN],
  'courses:read': [ADMIN, CURRICULUM_DEVELOPMENT, SCHOOL_DIRECTOR, RECTOR, VICE_RECTOR],
  'courses:create': [SCHOOL_DIRECTOR],
  'courses:update-draft': [SCHOOL_DIRECTOR],
  'courses:submit': [SCHOOL_DIRECTOR],
  'ai:suggest': [SCHOOL_DIRECTOR],
  'courses:review': [CURRICULUM_DEVELOPMENT],
  'courses:approve': [CURRICULUM_DEVELOPMENT],
  'courses:move-to-production': [CURRICULUM_DEVELOPMENT],
  'courses:deactivate': [ADMIN, CURRICULUM_DEVELOPMENT],
  'reports:production:read': [ADMIN, SCHOOL_DIRECTOR, RECTOR, VICE_RECTOR],
  'reports:history:read': [ADMIN, RECTOR, VICE_RECTOR],
});

export function can(role, permission) {
  return PERMISSIONS[permission]?.includes(role) ?? false;
}

export function permissionsFor(role) {
  return Object.keys(PERMISSIONS).filter((permission) => can(role, permission));
}
