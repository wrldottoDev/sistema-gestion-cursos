// Rutas de autenticación. Solo login, google y google/config son públicas (AUTH-10).
import express from 'express';

export function createAuthRouter(controller, { authenticate }) {
  const router = express.Router();
  router.post('/login', controller.login);
  router.post('/google', controller.loginWithGoogle);
  router.get('/google/config', controller.googleConfig);
  router.get('/me', authenticate, controller.me);
  router.post('/logout', authenticate, controller.logout);
  return router;
}

/** Preferencias del usuario autenticado: PATCH /me/preferences (RF-044 CA3). */
export function createMeRouter(controller, { authenticate }) {
  const router = express.Router();
  router.use(authenticate);
  router.patch('/preferences', controller.updatePreferences);
  return router;
}
