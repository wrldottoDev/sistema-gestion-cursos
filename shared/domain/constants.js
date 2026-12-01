// Constantes de dominio compartidas por navegador y servidor (glosario de 03-PROJECT-ARCHITECTURE.md).

export const ROLES = Object.freeze({
  ADMIN: 'admin',
  CURRICULUM_DEVELOPMENT: 'curriculum_development',
  SCHOOL_DIRECTOR: 'school_director',
  RECTOR: 'rector',
  VICE_RECTOR: 'vice_rector',
});

/** Cargos institucionales que solo puede ocupar un usuario a la vez (RN-03). */
export const UNIQUE_ROLES = Object.freeze([ROLES.ADMIN, ROLES.RECTOR, ROLES.VICE_RECTOR]);

export const COURSE_STATUS = Object.freeze({
  DRAFT: 'draft',
  IN_DEVELOPMENT: 'in_development',
  APPROVED: 'approved',
  IN_PRODUCTION: 'in_production',
  INACTIVE: 'inactive',
});

export const MODALITIES = Object.freeze([
  'in_person',
  'online_synchronous',
  'online_asynchronous',
  'hybrid',
]); // RN-14

export const COMPLEXITY_LEVELS = Object.freeze([
  'basic',
  'intermediate',
  'advanced',
  'certification',
  'variable',
]); // RN-15

export const CURRENCIES = Object.freeze(['CRC', 'USD']); // RF-014

export const LANGUAGES = Object.freeze(['es', 'en']); // RF-044

// PV-12: opciones propuestas por el wireframe U-02, pendientes de validar con el cliente.
export const SEXES = Object.freeze(['female', 'male']);

export const ALLOWED_EMAIL_DOMAIN = 'ucenfotec.ac.cr';

export const TEXT_LIMITS = Object.freeze({
  powerCampusName: 40, // RN-17
  shortDescription: 250, // RN-18
  metaDescription: 155, // RN-19
});

export const PASSWORD_LIMITS = Object.freeze({ min: 8, max: 15 }); // RNF-001
export const AGE_LIMITS = Object.freeze({ min: 18, max: 100 }); // RF-003 CA4
export const PHOTO_MAX_BYTES = 500 * 1024; // RF-003 CA3
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024; // RN-28
