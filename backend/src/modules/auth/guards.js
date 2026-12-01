// Middlewares de acceso: authenticate carga el usuario en cada petición y authorize exige un permiso.
import { AppError } from '../../lib/errors.js';
import { can } from './permissions.js';

// PV-03: límite absoluto de la sesión desde el inicio; mover a env.js si se confirma otro valor.
const ABSOLUTE_SESSION_MS = 8 * 60 * 60 * 1000;

function destroySession(req) {
  return new Promise((resolve) => {
    if (req.session) req.session.destroy(() => resolve());
    else resolve();
  });
}

/**
 * @param {{ usersService: { findSessionUser: (userId: string) => Promise<object | null> }, clock?: () => Date }} deps
 */
export function createGuards({ usersService, clock = () => new Date() }) {
  /** AUTH-09: el rol y la escuela se leen de la base en cada petición, nunca de la sesión. */
  async function authenticate(req, _res, next) {
    const { userId, loginAt } = req.session ?? {};
    const isExpired = !userId || clock().getTime() - loginAt > ABSOLUTE_SESSION_MS;
    const user = isExpired ? null : await usersService.findSessionUser(userId);
    if (!user) {
      await destroySession(req);
      throw new AppError(401, 'unauthenticated');
    }
    req.user = user; // { id, role, schoolId, preferredLanguage }
    next();
  }

  /** AUTH-10: lo que no se autoriza explícitamente se deniega con 403. */
  function authorize(permission) {
    return (req, _res, next) => {
      if (!can(req.user.role, permission)) throw new AppError(403, 'forbidden');
      next();
    };
  }

  return { authenticate, authorize };
}
