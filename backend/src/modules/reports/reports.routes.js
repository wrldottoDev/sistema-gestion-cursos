// Rutas de reportes (10 §7.1): producción para quien tiene reports:production:read; histórico solo reports:history:read.
import express from 'express';

export function createReportsRouter(controller, { authenticate, authorize }) {
  const router = express.Router();

  router.use(authenticate);
  router.get('/production', authorize('reports:production:read'), controller.production);
  router.get('/history', authorize('reports:history:read'), controller.history);
  router.get('/history/comparison', authorize('reports:history:read'), controller.comparison);
  return router;
}
