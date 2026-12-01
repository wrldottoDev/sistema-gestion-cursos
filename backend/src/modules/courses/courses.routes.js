// Rutas de cursos, bandeja de revisión y asistencia de IA: sesión + un permiso por acción (10 §7.1).
// No existe DELETE sobre cursos: "eliminar" es POST /deactivate (API-04, RN-12).
import express from 'express';
import { ATTACHMENT_MAX_BYTES } from '../../../../shared/domain/constants.js';
import { createSingleFileUpload } from '../../middlewares/upload.js';

export function createCoursesRouter(controller, { authenticate, authorize }) {
  const router = express.Router();
  const uploadAttachment = createSingleFileUpload({
    field: 'file',
    maxBytes: ATTACHMENT_MAX_BYTES,
  });
  const read = authorize('courses:read');
  const updateDraft = authorize('courses:update-draft');
  const review = authorize('courses:review');
  router.use(authenticate);
  router.get('/', read, controller.list);
  router.post('/', authorize('courses:create'), controller.create);
  router.get('/:courseId', read, controller.getById);
  router.patch('/:courseId', updateDraft, controller.updateDraft);
  router.post('/:courseId/submit', authorize('courses:submit'), controller.submit);
  router.patch('/:courseId/code', review, controller.setCode);
  router.post('/:courseId/code/generate', review, controller.generateCode);
  router.post('/:courseId/approve', authorize('courses:approve'), controller.approve);
  router.post(
    '/:courseId/move-to-production',
    authorize('courses:move-to-production'),
    controller.moveToProduction,
  );
  router.post('/:courseId/deactivate', authorize('courses:deactivate'), controller.deactivate);
  router.get('/:courseId/attachments', read, controller.listAttachments);
  router.post('/:courseId/attachments', updateDraft, uploadAttachment, controller.addAttachment);
  router.get('/:courseId/attachments/:attachmentId', read, controller.downloadAttachment);
  router.delete('/:courseId/attachments/:attachmentId', updateDraft, controller.removeAttachment);
  return router;
}

/** GET /review-inbox (RF-031): solo Desarrollo Curricular. */
export function createReviewInboxRouter(controller, { authenticate, authorize }) {
  const router = express.Router();
  router.get('/', authenticate, authorize('courses:review'), controller.reviewInbox);
  return router;
}

/** POST /ai/suggestions (RF-028, RF-029): solo el Director de Escuela. */
export function createAiRouter(controller, { authenticate, authorize }) {
  const router = express.Router();
  router.post('/suggestions', authenticate, authorize('ai:suggest'), controller.suggest);
  return router;
}
