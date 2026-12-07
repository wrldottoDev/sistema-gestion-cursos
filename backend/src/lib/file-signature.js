// Validación de archivos subidos por extensión en lista blanca, Content-Type, firma binaria y tamaño (SEC-13).
import { AppError } from './errors.js';

const SIGNATURES = Object.freeze({
  '.pdf': [{ offset: 0, bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }], // %PDF-
  '.docx': [{ offset: 0, bytes: [0x50, 0x4b, 0x03, 0x04] }], // contenedor ZIP (OOXML)
  '.doc': [{ offset: 0, bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] }], // OLE2
  '.png': [{ offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  '.jpg': [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }],
  '.jpeg': [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }],
  '.webp': [
    { offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] }, // RIFF
    { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] }, // WEBP
  ],
});

/** Indica si el contenido del búfer coincide con la firma de la extensión declarada. */
export function hasValidSignature(buffer, extension) {
  const parts = SIGNATURES[extension.toLowerCase()];
  if (!parts) return false;
  return parts.every(({ offset, bytes }) =>
    bytes.every((byte, index) => buffer[offset + index] === byte),
  );
}

const GENERIC_CONTENT_TYPE = 'application/octet-stream';

function extensionOf(fileName) {
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex === -1 ? '' : fileName.slice(dotIndex).toLowerCase();
}

/**
 * Verifica un archivo recibido con multer contra una lista blanca de extensión → tipo de contenido.
 * Lanza 422 si falta, 415 si el tipo no está permitido o la firma no coincide y 413 si excede el tamaño.
 * @param {{ originalname: string, mimetype: string, size: number, buffer: Buffer } | undefined} file
 * @param {{ allowedTypes: Record<string, string>, maxBytes: number, field?: string }} rules
 * @returns {{ extension: string, contentType: string }} Tipo de contenido canónico de la lista blanca.
 */
export function assertUploadedFile(file, { allowedTypes, maxBytes, field = 'file' }) {
  if (!file) {
    throw new AppError(422, 'validation_failed', { errors: [{ field, code: 'required' }] });
  }
  const allowed = Object.keys(allowedTypes);
  const extension = extensionOf(file.originalname);
  const contentType = allowedTypes[extension];
  // El tipo declarado no puede contradecir la extensión. Se tolera el genérico porque los navegadores
  // lo envían cuando el sistema no conoce la extensión (p. ej. .docx sin Office); la firma decide.
  const declaredType = (file.mimetype ?? '').split(';')[0].trim().toLowerCase();
  const declaredMatches = [contentType, GENERIC_CONTENT_TYPE, ''].includes(declaredType);
  const typeMatches =
    contentType !== undefined && declaredMatches && hasValidSignature(file.buffer, extension);
  if (!typeMatches) {
    throw new AppError(415, 'file_type_not_allowed', {
      errors: [{ field, code: 'file_type_not_allowed', params: { allowed } }],
    });
  }
  if (file.size > maxBytes) {
    throw new AppError(413, 'file_too_large', {
      errors: [{ field, code: 'file_too_large', params: { maxBytes } }],
    });
  }
  return { extension, contentType };
}
