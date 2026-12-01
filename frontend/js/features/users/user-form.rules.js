// Validación en el navegador del formulario de usuario (RF-003, RF-005 CA3, RN-20). Sin DOM ni red.
import { PHOTO_MAX_BYTES } from '/shared/domain/constants.js';
import { validateUser } from '/shared/validation/user-rules.js';

const PHOTO_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']); // RN-20
/** Código local de la vista: su texto es `users.form.passwordMismatch`, no un error de la API. */
export const PASSWORD_MISMATCH = 'password_mismatch';

/**
 * RN-20: PNG, JPG o WEBP de hasta 500 KB. El servidor vuelve a validar por firma del archivo.
 * @param {File | null} file
 * @returns {{ field: string, code: string, params: object } | null}
 */
export function validatePhotoFile(file) {
  if (!file) return null;
  if (!PHOTO_TYPES.includes(file.type)) {
    return { field: 'photo', code: 'file_type_not_allowed', params: {} };
  }
  return file.size > PHOTO_MAX_BYTES
    ? { field: 'photo', code: 'file_too_large', params: {} }
    : null;
}

/**
 * @param {{ values: object, passwordConfirmation: string, photo: File | null }} input
 * @param {{ today: Date, partial?: boolean }} options `partial` en edición (contraseña opcional).
 * @returns {{ field: string, code: string, params: object }[]}
 */
export function validateUserForm({ values, passwordConfirmation, photo }, { today, partial }) {
  const errors = validateUser(values, { today, partial });
  const isMismatch = (values.password ?? '') !== passwordConfirmation;
  return [
    ...errors,
    ...(isMismatch ? [{ field: 'passwordConfirmation', code: PASSWORD_MISMATCH, params: {} }] : []),
    validatePhotoFile(photo),
  ].filter(Boolean);
}
