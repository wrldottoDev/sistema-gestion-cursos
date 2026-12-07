// Catálogos de desarrollo y dos Directores de Escuela (RF-011 a RF-013). Datos ficticios (TEST-11) e idempotentes:
// cada elemento se inserta solo si su nombre no existe; nunca pisa datos reales.
import { ROLES } from '../../../../shared/domain/constants.js';
import { normalizeText } from '../../../../shared/text/normalize-text.js';
import { buildSeedUser } from './0001-users.js';

const SCHOOLS = [
  { code: 'SOFT', name: 'Escuela de Ingeniería del Software' },
  { code: 'CIBER', name: 'Escuela de Ciberseguridad' },
  { code: 'SINT', name: 'Escuela de Sistemas Inteligentes' },
  { code: 'TI', name: 'Escuela de Tecnologías de Información' },
];

const DEGREE_PROGRAMS = [
  { code: 'ISW-BACH', name: 'Bachillerato en Ingeniería del Software', school: 'SOFT' },
  { code: 'ISW-LIC', name: 'Licenciatura en Ingeniería del Software', school: 'SOFT' },
  { code: 'CIB-BACH', name: 'Bachillerato en Ciberseguridad', school: 'CIBER' },
  { code: 'IA-MAE', name: 'Maestría en Inteligencia Artificial', school: 'SINT' },
  { code: 'TI-BACH', name: 'Bachillerato en Tecnologías de Información', school: 'TI' },
];

// Código autonumérico: lo asigna la secuencia de counters (RF-012 CA1).
const SFIA_AREAS = [
  { name: 'Desarrollo de software', description: 'Diseño, construcción y prueba de software.' },
  { name: 'Ciencia de datos', description: null },
  { name: 'Seguridad de la información', description: 'Protección de activos de información.' },
  { name: 'Infraestructura y redes', description: null },
];

const TOPICS = [
  { name: 'Programación web', description: 'Aplicaciones para el navegador y el servidor.' },
  { name: 'Bases de datos', description: null },
  { name: 'Diseño ágil', description: 'Prácticas ágiles de diseño de producto.' },
  { name: 'Computación en la nube', description: null },
];

const LEARNING_METHODOLOGIES = [
  { code: 'ABP', name: 'Aprendizaje basado en proyectos', description: 'Proyecto integrador.' },
  { code: 'AI', name: 'Aula invertida', description: 'Teoría en casa y práctica en clase.' },
  { code: 'EC', name: 'Estudio de casos', description: 'Análisis de situaciones reales.' },
];

const CERTIFYING_BODIES = [
  { code: 'AWS', name: 'Amazon Web Services' },
  { code: 'CISCO', name: 'Cisco Systems' },
  { code: 'SCRUM', name: 'SCRUMstudy' },
];

const CERTIFICATIONS = [
  { name: 'AWS Certified Cloud Practitioner', description: null },
  { name: 'Cisco CCNA', description: null },
  { name: 'Scrum Fundamentals Certified', description: null },
];

const DIRECTORS = [
  {
    firstName: 'Sofía',
    lastName: 'Rojas Jiménez',
    nationalId: '505550555',
    email: 'direccion.soft@ucenfotec.ac.cr',
    phone: '88880005',
    school: 'SOFT',
  },
  {
    firstName: 'Diego',
    lastName: 'Vargas Solano',
    nationalId: '606660666',
    email: 'direccion.ciber@ucenfotec.ac.cr',
    phone: '88880006',
    school: 'CIBER',
  },
];

async function nextCode(db, name) {
  const counter = await db
    .collection('counters')
    .findOneAndUpdate(
      { _id: name },
      { $inc: { value: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
  return String(counter.value);
}

/** Inserta los elementos cuyo nombre aún no existe en la colección. */
async function seedCatalog(db, collection, items, { now, autoCode = false }) {
  for (const item of items) {
    const nameNormalized = normalizeText(item.name);
    if (await db.collection(collection).findOne({ nameNormalized })) continue;
    await db.collection(collection).insertOne({
      ...(autoCode && { code: await nextCode(db, collection) }),
      ...item,
      nameNormalized,
      createdAt: now,
      updatedAt: now,
    });
  }
}

async function findSchoolIds(db) {
  const schools = await db
    .collection('schools')
    .find({ code: { $in: SCHOOLS.map((school) => school.code) } })
    .toArray();
  return new Map(schools.map((school) => [school.code, school._id]));
}

/** Un Director por escuela (PV-07): se omite si el correo existe o la escuela ya tiene Director. */
async function seedDirectors(db, schoolIds, context) {
  const users = db.collection('users');
  for (const { school, ...director } of DIRECTORS) {
    const schoolId = schoolIds.get(school);
    const role = ROLES.SCHOOL_DIRECTOR;
    const taken = await users.findOne({
      $or: [{ email: director.email }, { nationalId: director.nationalId }, { role, schoolId }],
    });
    if (!schoolId || taken) continue;
    await users.insertOne(buildSeedUser({ ...director, role, schoolId }, context));
  }
}

export async function seed(db, context) {
  const { now } = context;
  await seedCatalog(db, 'schools', SCHOOLS, { now });
  const schoolIds = await findSchoolIds(db);
  const degreePrograms = DEGREE_PROGRAMS.filter(({ school }) => schoolIds.has(school)).map(
    ({ school, ...program }) => ({ ...program, schoolId: schoolIds.get(school) }),
  );
  await seedCatalog(db, 'degreePrograms', degreePrograms, { now });
  await seedCatalog(db, 'sfiaAreas', SFIA_AREAS, { now, autoCode: true });
  await seedCatalog(db, 'topics', TOPICS, { now, autoCode: true });
  await seedCatalog(db, 'learningMethodologies', LEARNING_METHODOLOGIES, { now });
  await seedCatalog(db, 'certifyingBodies', CERTIFYING_BODIES, { now });
  await seedCatalog(db, 'certifications', CERTIFICATIONS, { now });
  await seedDirectors(db, schoolIds, context);
}
