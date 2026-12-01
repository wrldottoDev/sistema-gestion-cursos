// Ruta del flujo de avisos: cualquier usuario autenticado puede abrirlo (10 §7.1).
import express from 'express';

export function createNotificationsRouter(stream, { authenticate }) {
  const router = express.Router();
  router.get('/stream', authenticate, stream.open);
  return router;
}
