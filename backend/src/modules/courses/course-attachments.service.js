// Adjuntos Word y PDF del curso (RF-027, RN-28, SEC-13): contenido en GridFS, metadatos embebidos.
import { AppError } from '../../lib/errors.js';
import { assertUploadedFile } from '../../lib/file-signature.js';
import { ATTACHMENT_MAX_BYTES, COURSE_STATUS } from '../../../../shared/domain/constants.js';
import { ATTACHMENT_TYPES } from './courses.schema.js';

const FILE_NAME_MAX_LENGTH = 255;
const FALLBACK_FILE_NAME = 'adjunto';
const RESERVED_FILE_NAME_CHARACTERS = '<>:"/\\|?*';
const LAST_CONTROL_CODE = 31;
const DELETE_CODE = 127;

/** Descarta caracteres de control y los reservados en nombres de archivo. */
function isSafeCharacter(character) {
  const code = character.codePointAt(0);
  return (
    code > LAST_CONTROL_CODE &&
    code !== DELETE_CODE &&
    !RESERVED_FILE_NAME_CHARACTERS.includes(character)
  );
}

/**
 * Nombre original saneado para guardarlo como metadato y usarlo en la descarga (SEC-13).
 * multer entrega el nombre en latin1; los navegadores lo envían en UTF-8.
 */
export function sanitizeFileName(originalName) {
  const decoded = Buffer.from(String(originalName ?? ''), 'latin1').toString('utf8');
  const name = decoded.includes('�') ? String(originalName) : decoded;
  const baseName = name.split(/[/\\]/).pop();
  const clean = Array.from(baseName).filter(isSafeCharacter).join('').replace(/^\.+/, '').trim();
  return clean.slice(-FILE_NAME_MAX_LENGTH) || FALLBACK_FILE_NAME;
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./courses.repository.js').createCoursesRepository>} deps.coursesRepository
 * @param {ReturnType<import('./course-access.js').createCourseAccess>} deps.access
 * @param {ReturnType<import('../../db/files-store.js').createFilesStore>} deps.filesStore
 * @param {() => Date} [deps.clock]
 */
export function createCourseAttachmentsService({
  coursesRepository,
  access,
  filesStore,
  clock = () => new Date(),
}) {
  /** Solo se adjunta o se quita en un borrador de la escuela del Director (RF-027 CA1, CA4). */
  async function findEditable(courseId, actor) {
    const course = await access.findVisible(courseId, actor);
    if (course.status !== COURSE_STATUS.DRAFT) throw new AppError(409, 'course_not_editable');
    return course;
  }
  const draftFilter = (courseId, actor) => ({
    _id: courseId,
    status: COURSE_STATUS.DRAFT,
    ...access.scopeOf(actor),
  });

  function findAttachment(course, attachmentId) {
    const attachment = course.attachments.find(({ fileId }) => fileId.equals(attachmentId));
    if (!attachment) throw new AppError(404, 'not_found');
    return attachment;
  }

  return {
    /** RF-027 CA1: adjuntos del curso con nombre, tamaño y fecha. */
    async list(courseId, actor) {
      return (await access.findVisible(courseId, actor)).attachments;
    },

    /** RF-027 CA1-CA2: valida extensión, firma binaria y tamaño antes de guardar (PV-24: sin tope de cantidad). */
    async add(courseId, file, actor) {
      await findEditable(courseId, actor);
      const { contentType } = assertUploadedFile(file, {
        allowedTypes: ATTACHMENT_TYPES,
        maxBytes: ATTACHMENT_MAX_BYTES,
        field: 'file',
      });
      const fileName = sanitizeFileName(file.originalname);
      const now = clock();
      const fileId = await filesStore.save({
        buffer: file.buffer,
        fileName,
        contentType,
        ownerId: courseId,
      });
      const attachment = {
        fileId,
        fileName,
        contentType,
        size: file.size,
        uploadedAt: now,
        uploadedBy: actor.id,
      };
      const updated = await coursesRepository.update(draftFilter(courseId, actor), {
        set: { updatedAt: now },
        push: { attachments: attachment },
      });
      if (!updated) {
        await filesStore.remove(fileId); // el curso se envió mientras se subía: no queda huérfano
        throw new AppError(409, 'course_not_editable');
      }
      return attachment;
    },

    /**
     * RF-027 CA3: descarga previa verificación del alcance del curso.
     * @returns {Promise<{ fileName: string, contentType: string, size: number, pipeTo: Function }>}
     */
    async getDownload(courseId, attachmentId, actor) {
      const course = await access.findVisible(courseId, actor);
      const { fileId, fileName, contentType, size } = findAttachment(course, attachmentId);
      return {
        fileName,
        contentType,
        size,
        pipeTo: (destination) => filesStore.stream(fileId, destination),
      };
    },

    /** RF-027 CA4: quita el adjunto del borrador y borra su contenido. */
    async remove(courseId, attachmentId, actor) {
      const course = await findEditable(courseId, actor);
      const { fileId } = findAttachment(course, attachmentId);
      const updated = await coursesRepository.pullAttachment(
        draftFilter(courseId, actor),
        fileId,
        clock(),
      );
      if (!updated) throw new AppError(409, 'course_not_editable');
      await filesStore.remove(fileId);
    },
  };
}
