// Rutas de catálogos (10 §7.1): lectura para cualquier usuario autenticado; escritura con catalogs:manage (RN-05).
import express from 'express';
import { CSV_MAX_BYTES } from '../../../../shared/validation/catalog-rules.js';
import { createSingleFileUpload } from '../../middlewares/upload.js';

export function createCatalogsRouter(controller, { authenticate, authorize }) {
  const router = express.Router();
  const manage = authorize('catalogs:manage');
  const uploadCsv = createSingleFileUpload({ field: 'file', maxBytes: CSV_MAX_BYTES }); // PV-23

  router.use(authenticate);
  router.get('/:catalogKey', controller.list);
  router.post('/:catalogKey', manage, controller.create);
  router.post(
    '/:catalogKey/imports',
    manage,
    controller.assertImportable,
    uploadCsv,
    controller.importItems,
  );
  router.get('/:catalogKey/:itemId', controller.getById);
  router.patch('/:catalogKey/:itemId', manage, controller.update);
  router.delete('/:catalogKey/:itemId', manage, controller.remove);
  return router;
}
