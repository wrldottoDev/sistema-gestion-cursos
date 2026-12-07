// Recepción de un archivo en memoria con límite de tamaño explícito (SEC-14, NODE-21).
import multer from 'multer';

/**
 * Crea el middleware que recibe un único archivo multipart en req.file.
 * El tipo y la firma se validan después con lib/file-signature.js.
 * @param {{ field?: string, maxBytes: number }} options
 */
export function createSingleFileUpload({ field = 'file', maxBytes }) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  }).single(field);
}
