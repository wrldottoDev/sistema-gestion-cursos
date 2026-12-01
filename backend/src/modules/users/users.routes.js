// Rutas de usuarios: todas exigen sesión y el permiso users:manage (RN-04).
import express from 'express';
import { PHOTO_MAX_BYTES } from '../../../../shared/domain/constants.js';
import { createSingleFileUpload } from '../../middlewares/upload.js';

export function createUsersRouter(controller, { authenticate, authorize }) {
  const router = express.Router();
  const uploadPhoto = createSingleFileUpload({ field: 'photo', maxBytes: PHOTO_MAX_BYTES });

  router.use(authenticate, authorize('users:manage'));
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:userId', controller.getById);
  router.patch('/:userId', controller.update);
  router.delete('/:userId', controller.remove);
  router.put('/:userId/photo', uploadPhoto, controller.setPhoto);
  router.get('/:userId/photo', controller.getPhoto);
  router.delete('/:userId/photo', controller.removePhoto);
  return router;
}
