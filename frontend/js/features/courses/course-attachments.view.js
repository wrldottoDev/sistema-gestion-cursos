// F-07 · Adjuntos del curso: lista con nombre y tamaño, zona de carga y rechazos (RF-027): solo DOM.
import { cloneTemplate } from '../../core/dom.js';
import { formatDateTime, formatNumber, t } from '../../core/i18n.js';

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

function formatSize(bytes) {
  if (bytes >= BYTES_PER_MB) {
    const megabytes = Math.round((bytes / BYTES_PER_MB) * 10) / 10;
    return t('courseForm.attachments.sizeMb', { size: formatNumber(megabytes) });
  }
  const kilobytes = Math.max(1, Math.round(bytes / BYTES_PER_KB));
  return t('courseForm.attachments.sizeKb', { size: formatNumber(kilobytes) });
}

function createAttachmentItem(attachment, downloadUrlOf) {
  const { id, fileName, size, uploadedAt } = attachment;
  const item = cloneTemplate('attachment');
  item.querySelector('[data-field="fileName"]').textContent = fileName;
  item.querySelector('[data-field="fileMeta"]').textContent = t('courseForm.attachments.meta', {
    size: formatSize(size),
    date: formatDateTime(uploadedAt),
  });
  // Descarga nativa: el servidor responde con Content-Disposition: attachment (SEC-13).
  const downloadLink = item.querySelector('[data-attachment-download]');
  downloadLink.href = downloadUrlOf(id);
  downloadLink.setAttribute('aria-label', t('courseForm.attachments.download', { fileName }));
  const deleteButton = item.querySelector('[data-action="delete-attachment"]');
  deleteButton.dataset.attachmentId = id;
  deleteButton.setAttribute('aria-label', t('courseForm.attachments.delete', { fileName }));
  return item;
}

/**
 * @param {{ id: string, fileName: string, size: number, uploadedAt: string }[]} attachments
 * @param {(attachmentId: string) => string} downloadUrlOf URL de descarga de cada adjunto.
 */
export function renderAttachments(attachments, downloadUrlOf) {
  const list = document.querySelector('[data-attachment-list]');
  list.replaceChildren(...attachments.map((item) => createAttachmentItem(item, downloadUrlOf)));
  list.hidden = attachments.length === 0;
  document.querySelector('[data-attachments-empty]').hidden = attachments.length > 0;
}

/**
 * RF-027 CA2: informa cada archivo rechazado con su motivo; una lista vacía limpia el aviso.
 * @param {{ fileName: string, code: 'file_type_not_allowed' | 'file_too_large' }[]} rejections
 */
export function renderRejections(rejections) {
  const dropzone = document.querySelector('[data-dropzone]');
  const messages = rejections.map(({ fileName, code }) => {
    const message = document.createElement('p');
    message.className = 'file-dropzone__error';
    message.textContent = t(`courseForm.attachments.rejected.${code}`, { fileName });
    return message;
  });
  dropzone.querySelector('[data-attachment-errors]').replaceChildren(...messages);
  dropzone.classList.toggle('file-dropzone--error', rejections.length > 0);
  const input = dropzone.querySelector('[data-attachment-input]');
  if (rejections.length > 0) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

/** JS-14: mientras se sube no se aceptan más archivos. */
export function setUploading(isUploading) {
  const dropzone = document.querySelector('[data-dropzone]');
  dropzone.setAttribute('aria-busy', String(isUploading));
  dropzone.querySelector('[data-attachment-input]').disabled = isUploading;
  dropzone.querySelector('[data-uploading]').hidden = !isUploading;
}

/**
 * Avisa los archivos elegidos con el selector o soltados en la zona de carga.
 * @param {(files: File[]) => void} handler
 */
export function onFilesChosen(handler) {
  const dropzone = document.querySelector('[data-dropzone]');
  const input = dropzone.querySelector('[data-attachment-input]');
  input.addEventListener('change', () => {
    handler([...input.files]);
    input.value = ''; // permite volver a elegir el mismo archivo
  });
  dropzone.addEventListener('dragover', (event) => event.preventDefault());
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    if (!input.disabled) handler([...event.dataTransfer.files]);
  });
}
