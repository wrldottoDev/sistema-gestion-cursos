// Cursos ficticios de desarrollo repartidos en todos los estados y en las escuelas existentes (TEST-11).
// Idempotente: cada curso se inserta solo si su código no existe. Sin escuelas no hace nada.
import { COURSE_STATUS, ROLES } from '../../../../shared/domain/constants.js';
import { normalizeText } from '../../../../shared/text/normalize-text.js';

const { DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION, INACTIVE } = COURSE_STATUS;
const FIRST_SEED_NUMBER = 901; // lejos de la numeración real, que empieza en 101 (PV-08)
const HOUR_MS = 60 * 60 * 1000;
// Estados recorridos hasta llegar a cada estado final, para armar un historial coherente.
const PATHS = Object.freeze({
  [DRAFT]: [DRAFT],
  [IN_DEVELOPMENT]: [DRAFT, IN_DEVELOPMENT],
  [APPROVED]: [DRAFT, IN_DEVELOPMENT, APPROVED],
  [IN_PRODUCTION]: [DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION],
  [INACTIVE]: [DRAFT, IN_DEVELOPMENT, APPROVED, IN_PRODUCTION, INACTIVE],
});
const COURSES = [
  { name: 'Programación web', status: IN_PRODUCTION, modality: 'hybrid' },
  { name: 'Diseño ágil de interfaces', status: DRAFT, modality: 'in_person' },
  { name: 'Bases de datos NoSQL', status: IN_DEVELOPMENT, modality: 'online_synchronous' },
  { name: 'Introducción a la ciberseguridad', status: APPROVED, modality: 'online_asynchronous' },
  { name: 'Arquitectura de software', status: IN_PRODUCTION, modality: 'in_person' },
  { name: 'Pruebas automatizadas', status: DRAFT, modality: 'hybrid' },
  { name: 'Análisis de datos con Python', status: IN_DEVELOPMENT, modality: 'hybrid' },
  { name: 'Gestión de proyectos tecnológicos', status: APPROVED, modality: 'in_person' },
  { name: 'Computación en la nube', status: IN_PRODUCTION, modality: 'online_synchronous' },
  { name: 'Fundamentos de redes', status: INACTIVE, modality: 'in_person' },
  { name: 'Desarrollo de aplicaciones móviles', status: DRAFT, modality: 'hybrid' },
  {
    name: 'Ética y legislación informática',
    status: IN_DEVELOPMENT,
    modality: 'online_asynchronous',
  },
];

/** Contenido completo: todo curso enviado cumple los obligatorios del envío (RF-030). */
function buildContent({ name, modality }, catalogItems) {
  return {
    ...catalogItems,
    certifyingBodyId: null,
    complexityLevel: 'intermediate',
    modality,
    currency: 'CRC',
    powerCampusName: name.toUpperCase().slice(0, 40),
    credits: 4,
    classHours: 48,
    extraClassHours: 96,
    requiredPrerequisites: 'Fundamentos de programación.',
    desiredPrerequisites: 'Lectura técnica en inglés.',
    belongsToProgram: false,
    programName: null,
    shortDescription: `Curso de ${name.toLowerCase()} con enfoque práctico.`,
    metaDescription: `${name}: curso práctico de la Universidad CENFOTEC.`,
    longDescription: `El curso ${name} desarrolla los conceptos y las prácticas del área mediante proyectos guiados.`,
    competency: 'Aplica los conceptos del curso en la solución de problemas reales.',
    specificCapabilities: 'Analiza, diseña e implementa soluciones del área.',
    entryProfile: 'Estudiantes con bases de programación.',
    exitProfile: 'Profesional capaz de aplicar las prácticas del curso.',
    keywords: normalizeText(name).split(' ').slice(0, 3),
    ecommerce: { isOpen: false, startDate: null, endDate: null },
    metadata: 'Curso ficticio de la semilla de desarrollo.',
  };
}

function buildSeedCourse(template, { index, school, authorId, reviewerId, catalogItems, now }) {
  const path = PATHS[template.status];
  // Un paso por hora hacia atrás: el último cambio de estado coincide con `now`.
  const at = (step) => new Date(now.getTime() - (path.length - 1 - step) * HOUR_MS);
  const dateOf = (status) => (path.includes(status) ? at(path.indexOf(status)) : null);
  const code = `${school.code}-${FIRST_SEED_NUMBER + index}`;
  const isDraft = template.status === DRAFT;
  return {
    schoolId: school._id,
    code,
    codeRequested: false,
    codeValidated: path.includes(APPROVED),
    name: template.name,
    status: template.status,
    ...(isDraft ? { keywords: [] } : buildContent(template, catalogItems)),
    ...(!isDraft && { metadataUpdatedAt: at(0) }),
    attachments: [],
    statusHistory: path.map((to, step) => ({
      from: path[step - 1] ?? null,
      to,
      by: step === 0 || to === IN_DEVELOPMENT ? authorId : reviewerId,
      at: at(step),
    })),
    codeHistory: [],
    searchText: normalizeText(`${code} ${template.name}`),
    createdBy: authorId,
    createdAt: at(0),
    updatedAt: now,
    submittedAt: dateOf(IN_DEVELOPMENT),
    approvedAt: dateOf(APPROVED),
    approvedBy: path.includes(APPROVED) ? reviewerId : null,
    productionAt: dateOf(IN_PRODUCTION),
    deactivatedAt: dateOf(INACTIVE),
    deactivatedBy: path.includes(INACTIVE) ? reviewerId : null,
  };
}

async function findFirstId(db, collection, filter = {}) {
  const item = await db.collection(collection).findOne(filter, { projection: { _id: 1 } });
  return item?._id ?? null;
}

export async function seed(db, { now }) {
  const schools = await db.collection('schools').find().sort({ code: 1 }).toArray();
  if (schools.length === 0) return;
  const users = db.collection('users');
  const fallbackUser = await users.findOne(
    { role: { $in: [ROLES.CURRICULUM_DEVELOPMENT, ROLES.ADMIN] } },
    { sort: { role: -1 } },
  );
  const catalogItems = {
    sfiaAreaId: await findFirstId(db, 'sfiaAreas'),
    topicId: await findFirstId(db, 'topics'),
    learningMethodologyId: await findFirstId(db, 'learningMethodologies'),
    certificationId: await findFirstId(db, 'certifications', { systemKey: 'none' }),
  };

  for (const [index, template] of COURSES.entries()) {
    const school = schools[index % schools.length];
    const director = await users.findOne({ role: ROLES.SCHOOL_DIRECTOR, schoolId: school._id });
    const authorId = director?._id ?? fallbackUser?._id;
    if (!authorId) continue; // sin usuarios no hay autor posible
    const course = buildSeedCourse(template, {
      index,
      school,
      authorId,
      reviewerId: fallbackUser?._id ?? authorId,
      catalogItems,
      now,
    });
    await db
      .collection('courses')
      .updateOne({ code: course.code }, { $setOnInsert: course }, { upsert: true });
  }
}
