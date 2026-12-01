// Capa de presentación de autenticación: lee la petición, maneja la sesión y serializa la respuesta.
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from '../../lib/errors.js';
import { pickAllowed } from '../../lib/http-input.js';
import { logger } from '../../lib/logger.js';
import { homePathFor } from './home-path.js';
import { permissionsFor } from './permissions.js';

/** AUTH-07: regenera la sesión antes de guardar datos y guarda solo userId, authMethod y loginAt. */
async function startSession(req, user, authMethod) {
  await promisify(req.session.regenerate.bind(req.session))();
  req.session.userId = user._id.toString();
  req.session.authMethod = authMethod;
  req.session.loginAt = Date.now();
}

function logFailure(req, method, error) {
  if (error instanceof AppError && error.status < 500) {
    logger.warn('security_event', {
      event: 'auth.login.failed',
      method,
      reason: error.code,
      requestId: req.id,
      ip: req.ip,
    });
  }
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./auth.service.js').createAuthService>} deps.authService
 * @param {{ getProfile: Function, updatePreferences: Function }} deps.usersService
 * @param {{ googleClientId?: string }} deps.env
 */
export function createAuthController({ authService, usersService, env }) {
  return {
    async login(req, res) {
      const { email, password } = pickAllowed(req.body ?? {}, ['email', 'password']);
      try {
        const user = await authService.login(email, password, req.ip);
        await startSession(req, user, 'local');
        res.json({ data: { homePath: homePathFor(user.role) } });
      } catch (error) {
        logFailure(req, 'local', error);
        throw error;
      }
    },

    async loginWithGoogle(req, res) {
      const { credential } = pickAllowed(req.body ?? {}, ['credential']);
      try {
        const user = await authService.loginWithGoogle(credential, req.session.googleNonce);
        await startSession(req, user, 'google'); // regenerar descarta también el nonce usado
        res.json({ data: { homePath: homePathFor(user.role) } });
      } catch (error) {
        logFailure(req, 'google', error);
        throw error;
      }
    },

    /** AUTH-19: entrega el clientId público y un nonce de un solo uso guardado en la sesión previa. */
    async googleConfig(req, res) {
      if (!env.googleClientId) throw new AppError(503, 'integration_not_configured');
      req.session.googleNonce = randomUUID();
      res.json({ data: { clientId: env.googleClientId, nonce: req.session.googleNonce } });
    },

    async me(req, res) {
      const profile = await usersService.getProfile(req.user.id);
      res.json({
        data: {
          ...profile,
          permissions: permissionsFor(req.user.role),
          homePath: homePathFor(req.user.role),
        },
      });
    },

    async logout(req, res) {
      await promisify(req.session.destroy.bind(req.session))();
      res.clearCookie('sgc.sid', { path: '/' }).status(204).end();
    },

    async updatePreferences(req, res) {
      const input = pickAllowed(req.body ?? {}, ['preferredLanguage']);
      const preferences = await usersService.updatePreferences(req.user.id, input);
      res.json({ data: preferences });
    },
  };
}
