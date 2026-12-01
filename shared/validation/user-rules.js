// Reglas de usuarios y credenciales (RF-002, RF-003, RF-004, RNF-001 a RNF-004).
import {
  AGE_LIMITS,
  ALLOWED_EMAIL_DOMAIN,
  LANGUAGES,
  PASSWORD_LIMITS,
  ROLES,
  SEXES,
} from '../domain/constants.js';
import {
  countCharacters,
  firstError,
  isBlank,
  matchesFormat,
  minLength,
  oneOf,
  required,
} from './rules.js';

const NATIONAL_ID_PATTERN = /^\d{9,12}$/;
const PHONE_PATTERN = /^\d{8}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** RNF-001 a RNF-004: 8 a 15 caracteres con mayúscula, minúscula y número. */
export function validatePassword(value) {
  const password = typeof value === 'string' ? value : '';
  const length = countCharacters(password);
  let rule = null;
  if (length < PASSWORD_LIMITS.min || length > PASSWORD_LIMITS.max) rule = 'length';
  else if (!/[A-ZÁÉÍÓÚÑ]/.test(password)) rule = 'uppercase';
  else if (!/[a-záéíóúñ]/.test(password)) rule = 'lowercase';
  else if (!/\d/.test(password)) rule = 'digit';
  return rule ? { code: 'password_policy', params: { rule, ...PASSWORD_LIMITS } } : null;
}

/** Correo institucional: formato válido y dominio @ucenfotec.ac.cr (RF-002 CA3, RF-003 CA1). */
export function validateInstitutionalEmail(value) {
  const formatError = matchesFormat(value, EMAIL_PATTERN, 'email');
  if (formatError) return formatError;
  return value.toLowerCase().endsWith(`@${ALLOWED_EMAIL_DOMAIN}`)
    ? null
    : { code: 'invalid_email_domain', params: { domain: ALLOWED_EMAIL_DOMAIN } };
}

/**
 * Edad en años cumplidos a la fecha indicada (RF-003 CA4). No lee el reloj: recibe `today`.
 * @param {string} birthDate Fecha YYYY-MM-DD.
 * @param {Date} today
 * @returns {number | null} null si la fecha no es válida.
 */
export function calculateAge(birthDate, today) {
  if (typeof birthDate !== 'string' || !DATE_PATTERN.test(birthDate)) return null;
  const [year, month, day] = birthDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const hadBirthday =
    today.getUTCMonth() + 1 > month ||
    (today.getUTCMonth() + 1 === month && today.getUTCDate() >= day);
  return today.getUTCFullYear() - year - (hadBirthday ? 0 : 1);
}

export function validateBirthDate(value, today) {
  const age = calculateAge(value, today);
  if (age === null) return { code: 'invalid_format', params: { format: 'date' } };
  return age < AGE_LIMITS.min || age > AGE_LIMITS.max
    ? { code: 'age_out_of_range', params: { ...AGE_LIMITS } }
    : null;
}

/** Campos del formulario de inicio de sesión local (RF-002 CA3). */
export function validateLoginInput({ email, password }) {
  return [
    firstError('email', [() => required(email), () => validateInstitutionalEmail(email)]),
    firstError('password', [() => required(password)]),
  ].filter(Boolean);
}

const FIELD_CHECKS = Object.freeze({
  firstName: (value) => [() => required(value), () => minLength(value, 2)],
  lastName: (value) => [() => required(value), () => minLength(value, 2)],
  nationalId: (value) => [
    () => required(value),
    () => matchesFormat(value, NATIONAL_ID_PATTERN, 'national_id'),
  ],
  email: (value) => [() => required(value), () => validateInstitutionalEmail(value)],
  phone: (value) => [() => required(value), () => matchesFormat(value, PHONE_PATTERN, 'phone')],
  birthDate: (value, today) => [() => required(value), () => validateBirthDate(value, today)],
  sex: (value) => [() => required(value), () => oneOf(value, SEXES)],
  role: (value) => [() => required(value), () => oneOf(value, Object.values(ROLES))],
  preferredLanguage: (value) => [() => oneOf(value, LANGUAGES)],
});

const REQUIRED_ON_CREATE = [
  'firstName',
  'lastName',
  'nationalId',
  'email',
  'phone',
  'birthDate',
  'sex',
  'role',
];

function validateOptionalFields(input) {
  const errors = [];
  if (!isBlank(input.personalEmail)) {
    errors.push(
      firstError('personalEmail', [
        () => matchesFormat(input.personalEmail, EMAIL_PATTERN, 'email'),
      ]),
    );
  }
  // RF-004 CA3: la escuela es obligatoria solo para el Director de Escuela.
  if (input.role === ROLES.SCHOOL_DIRECTOR) {
    errors.push(firstError('schoolId', [() => required(input.schoolId)]));
  }
  return errors;
}

/**
 * Valida los datos de un usuario. En modo parcial (edición) solo revisa los campos presentes.
 * @param {object} input Campos del usuario como cadenas.
 * @param {{ today: Date, partial?: boolean, requirePassword?: boolean }} options
 * @returns {{ field: string, code: string, params: object }[]}
 */
export function validateUser(input, { today, partial = false, requirePassword = !partial }) {
  const fields = partial
    ? Object.keys(FIELD_CHECKS).filter((field) => input[field] !== undefined)
    : [
        ...REQUIRED_ON_CREATE,
        ...(input.preferredLanguage === undefined ? [] : ['preferredLanguage']),
      ];
  const errors = fields.map((field) => firstError(field, FIELD_CHECKS[field](input[field], today)));
  errors.push(...validateOptionalFields(input));
  // RF-005 CA3: en edición, la contraseña vacía conserva la anterior.
  if (requirePassword || !isBlank(input.password)) {
    errors.push(
      firstError('password', [
        () => required(input.password),
        () => validatePassword(input.password),
      ]),
    );
  }
  return errors.filter(Boolean);
}
