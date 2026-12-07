// Vista inicial por rol (RF-002 CA1): el Administrador va a Usuarios y los demás roles a Cursos.
import { ROLES } from '../../../../shared/domain/constants.js';

const HOME_PATHS = Object.freeze({
  [ROLES.ADMIN]: '/pages/users.html',
  [ROLES.SCHOOL_DIRECTOR]: '/pages/my-courses.html',
});

export function homePathFor(role) {
  return HOME_PATHS[role] ?? '/pages/courses.html';
}
