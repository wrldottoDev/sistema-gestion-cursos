// F-07 · Adjuntos Word o PDF del borrador: subir, descargar y quitar con confirmación (RF-027, RN-28).
import { ApiError } from '../core/api-client.js';
import { onLanguageChange, t, tPlural } from '../core/i18n.js';
import { showNotice } from '../core/notify.js';
import { handleApiError } from '../core/session.js';
import {
  onFilesChosen,
  renderAttachments,
  renderRejections,
  setUploading,
} from '../features/courses/course-attachments.view.js';
import {
  attachmentUrl,
  deleteAttachment,
  getCourse,
  uploadAttachment,
} from '../features/courses/course-form.api.js';
import { validateAttachmentFile } from '../features/courses/course-form.state.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';

const REJECTION_CODES = Object.freeze(['file_type_not_allowed', 'file_too_large']);
let rejections = []; // [{ fileName, code }]: se vuelven a traducir al cambiar de idioma

const notifySuccess = (message) =>
  showNotice('success', message, { closeLabel: t('common.closeNotice') });

const step = await mountCourseStep({
  stepKey: 'attachments',
  render({ course }) {
    renderAttachments(course.attachments, (attachmentId) => attachmentUrl(course.id, attachmentId));
  },
});
const courseId = step.getCourseId();

/** Vuelve a leer el curso: la lista y la fecha de última modificación vienen del servidor. */
async function refreshCourse() {
  const { data } = await getCourse(courseId);
  step.setCourse(data);
}

/**
 * Sube un archivo ya revisado. Un rechazo del servidor (415 o 413) se informa junto a la zona de carga.
 * @returns {Promise<string | null>} Código de rechazo o null si se adjuntó.
 */
async function uploadFile(file) {
  try {
    await uploadAttachment(courseId, file);
    return null;
  } catch (error) {
    if (error instanceof ApiError && REJECTION_CODES.includes(error.code)) return error.code;
    throw error;
  }
}

/** RF-027 CA1 y CA2: valida extensión y tamaño antes de subir; los demás archivos siguen su curso. */
async function handleFiles(files) {
  const rejected = [];
  let uploadedCount = 0;
  setUploading(true);
  try {
    for (const file of files) {
      // Subida en serie: cada adjunto modifica el mismo curso.
      const code = validateAttachmentFile(file) ?? (await uploadFile(file));
      if (code) rejected.push({ fileName: file.name, code });
      else uploadedCount += 1;
    }
  } catch (error) {
    handleApiError(error);
  } finally {
    setUploading(false);
  }
  rejections = rejected;
  renderRejections(rejections);
  if (uploadedCount === 0) return;
  notifySuccess(tPlural('courseForm.attachments.uploaded', uploadedCount));
  await refreshCourse().catch(handleApiError);
}

/** RF-027 CA4: quitar pide confirmación porque el archivo se elimina del curso. */
async function handleDelete(button) {
  const attachment = step
    .getCourse()
    .attachments.find(({ id }) => id === button.dataset.attachmentId);
  // ponytail: confirmación nativa del navegador; sustituir por un modal propio si diseño lo pide.
  const message = t('courseForm.attachments.confirmDelete', { fileName: attachment.fileName });
  if (!window.confirm(message)) return;
  button.disabled = true;
  try {
    await deleteAttachment(courseId, attachment.id);
    notifySuccess(t('courseForm.attachments.deleted'));
    await refreshCourse();
  } catch (error) {
    button.disabled = false;
    handleApiError(error);
  }
}

onFilesChosen(handleFiles);
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="delete-attachment"]');
  if (button) handleDelete(button);
});
onLanguageChange(() => renderRejections(rejections));
