// M-01 · Validación previa del archivo CSV en el navegador (RF-017 CA2, PV-23): reglas puras, sin DOM.
// El servidor repite estas comprobaciones; aquí solo se evita enviar un archivo que será rechazado.
import { CSV_MAX_BYTES } from '/shared/validation/catalog-rules.js';

const CSV_EXTENSION = '.csv';

/**
 * @param {{ name: string, size: number } | null} file
 * @returns {{ field: string, code: string, params?: object }[]} Errores con los códigos de la API.
 */
export function validateCsvFile(file) {
  if (!file) return [{ field: 'file', code: 'required' }];
  if (!file.name.toLowerCase().endsWith(CSV_EXTENSION)) {
    return [{ field: 'file', code: 'file_type_not_allowed', params: { allowed: [CSV_EXTENSION] } }];
  }
  if (file.size > CSV_MAX_BYTES) {
    return [{ field: 'file', code: 'file_too_large', params: { maxBytes: CSV_MAX_BYTES } }];
  }
  return [];
}
