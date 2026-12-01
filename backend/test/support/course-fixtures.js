// Datos ficticios de cursos para las pruebas (TEST-11). Insertan directo en la base para no depender de la API.
import { COURSE_STATUS, ROLES } from '../../../shared/domain/constants.js';
import { normalizeText } from '../../../shared/text/normalize-text.js';
import { createCatalogItem, createSchool } from './catalog-fixtures.js';
import { createUser } from './fixtures.js';

const { DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION, INACTIVE } = COURSE_STATUS;
const PATHS = {
  [DRAFT]: [DRAFT],
  [IN_DEVELOPMENT]: [DRAFT, IN_DEVELOPMENT],
  [APPROVED]: [DRAFT, IN_DEVELOPMENT, APPROVED],
  [IN_PRODUCTION]: [DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION],
  [INACTIVE]: [DRAFT, INACTIVE],
};
let sequence = 0;

/** Escuela con su Director. Devuelve { school, director }. */
export async function createSchoolWithDirector(db, schoolFields = {}) {
  const school = await createSchool(db, schoolFields);
  const director = await createUser(db, { role: ROLES.SCHOOL_DIRECTOR, schoolId: school._id });
  return { school, director };
}

/** Un elemento de cada catálogo que el curso referencia, más el elemento de sistema "No tiene". */
export async function createCourseCatalogs(db) {
  sequence += 1;
  const code = `P${sequence}`;
  return {
    sfiaArea: await createCatalogItem(db, 'sfiaAreas', { code, description: null }),
    topic: await createCatalogItem(db, 'topics', { code, description: null }),
    learningMethodology: await createCatalogItem(db, 'learningMethodologies', {
      code,
      name: `Aprendizaje basado en proyectos ${sequence}`,
      description: 'Proyecto integrador por equipos.',
    }),
    certifyingBody: await createCatalogItem(db, 'certifyingBodies', { code }),
    certification: await createCatalogItem(db, 'certifications', { description: null }),
    noneCertification: await db.collection('certifications').findOne({ systemKey: 'none' }),
  };
}

/** Cuerpo de PATCH /courses/{id} con todos los campos obligatorios para el envío (Apéndice B). */
export function completeCourseInput(catalogs, overrides = {}) {
  return {
    topicId: catalogs.topic._id.toString(),
    learningMethodologyId: catalogs.learningMethodology._id.toString(),
    certificationId: catalogs.noneCertification._id.toString(),
    complexityLevel: 'intermediate',
    modality: 'hybrid',
    powerCampusName: 'PROGRAMACION WEB',
    credits: 4,
    classHours: 30,
    extraClassHours: 15,
    requiredPrerequisites: 'Fundamentos de programación',
    desiredPrerequisites: 'HTML y CSS básicos',
    belongsToProgram: false,
    shortDescription: 'Curso práctico de desarrollo web.',
    metaDescription: 'Aprenda desarrollo web en CENFOTEC.',
    longDescription: 'Curso que cubre el desarrollo de aplicaciones web de extremo a extremo.',
    competency: 'Desarrolla aplicaciones web seguras y accesibles.',
    specificCapabilities: 'Construye interfaces y servicios.',
    entryProfile: 'Estudiantes con bases de programación.',
    exitProfile: 'Desarrollador web júnior.',
    keywords: ['html', 'css', 'javascript'],
    ecommerce: { isOpen: true, startDate: '2027-01-10', endDate: '2027-02-10' },
    metadata: 'Metadata de prueba',
    ...overrides,
  };
}

/** Campos guardados equivalentes a completeCourseInput, para insertar cursos ya enviados. */
function completeStoredFields(catalogs) {
  return {
    ...completeCourseInput(catalogs),
    topicId: catalogs.topic._id,
    learningMethodologyId: catalogs.learningMethodology._id,
    certificationId: catalogs.noneCertification._id,
    ecommerce: { isOpen: false, startDate: null, endDate: null },
  };
}

/**
 * Inserta un curso en el estado indicado con su historial. Con `catalogs` queda completo para el envío.
 * @param {import('mongodb').Db} db
 * @param {{ director: object, status?: string, catalogs?: object, [field: string]: unknown }} options
 *   `director` es el usuario autor (define la escuela); el resto sobrescribe campos del documento.
 */
export async function insertCourse(db, { director, status = DRAFT, catalogs, ...overrides }) {
  sequence += 1;
  const now = new Date();
  const path = PATHS[status];
  const at = (step) => new Date(now.getTime() - (path.length - step) * 60_000);
  const course = {
    schoolId: director.schoolId,
    code: `TST-${1000 + sequence}`,
    codeRequested: false,
    codeValidated: path.includes(APPROVED),
    name: `Curso de prueba ${sequence}`,
    status,
    keywords: [],
    ...(catalogs && completeStoredFields(catalogs)),
    attachments: [],
    statusHistory: path.map((to, step) => ({
      from: path[step - 1] ?? null,
      to,
      by: director._id,
      at: at(step),
    })),
    codeHistory: [],
    createdBy: director._id,
    createdAt: at(0),
    updatedAt: now,
    ...(path.includes(IN_DEVELOPMENT) && { submittedAt: at(1) }),
    ...overrides,
  };
  if (course.code === undefined) delete course.code;
  course.searchText = normalizeText(`${course.code ?? ''} ${course.name}`);
  const { insertedId } = await db.collection('courses').insertOne(course);
  return { ...course, _id: insertedId, id: insertedId.toString() };
}
