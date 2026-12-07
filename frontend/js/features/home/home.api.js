// P-01 a P-05 · Datos del Inicio por rol (JS-08): solo consultas que ya existen; no toca el DOM.
// Cada rol pide únicamente lo que su permiso permite (AUTH-11) y el servidor fija el alcance del Director.
import { ROLES } from '/shared/domain/constants.js';
import { countCatalogItems } from '../catalogs/catalogs.api.js';
import { loadCatalog } from '../courses/course-catalogs.js';
import { getCourse, listCourses } from '../courses/courses.api.js';
import { getHistoryReport, getProductionReport } from '../reports/reports.api.js';
import { listReviewInbox } from '../review/review.api.js';
import { listUsers } from '../users/users.api.js';

const PREVIEW_SIZE = 5; // filas de las tablas de vista previa
const MAX_PAGE_SIZE = 100; // máximo de la API (10 §5)
const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DAYS = 7; // "Aprobados (7 días)": hoy y los seis días anteriores

/** Día `YYYY-MM-DD` en Costa Rica (el locale en-CA produce ese formato). */
const costaRicaDay = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(date);

/** Total de una colección paginada sin traer sus filas (`meta.total`). */
const countOf = async (request) => (await request).meta.total;

/** Detalle completo de cada fila (nombre en Power Campus, aprobación, campos del borrador). */
const loadDetails = async (rows) =>
  (await Promise.all(rows.map(({ id }) => getCourse(id)))).map(({ data }) => data);

/** RF-031 CA1: toda la bandeja, del envío más antiguo al más reciente, página por página. */
async function listWholeReviewInbox() {
  const first = await listReviewInbox({ pageSize: MAX_PAGE_SIZE });
  const pages = Array.from({ length: Math.max(first.meta.totalPages - 1, 0) }, (_, i) => i + 2);
  const rest = await Promise.all(
    pages.map((page) => listReviewInbox({ page, pageSize: MAX_PAGE_SIZE })),
  );
  return [first, ...rest].flatMap(({ data }) => data);
}

/** P-01: usuarios (users:manage), escuelas y carreras, y producción de todas las escuelas. */
export async function loadAdminDashboard() {
  const [users, directors, schoolCount, degreeProgramCount, production, schools] =
    await Promise.all([
      countOf(listUsers({ pageSize: 1 })),
      countOf(listUsers({ role: ROLES.SCHOOL_DIRECTOR, pageSize: 1 })),
      countCatalogItems('schools'),
      countCatalogItems('degree-programs'),
      getProductionReport({}),
      loadCatalog('schools'),
    ]);
  return {
    users,
    directors,
    schoolCount,
    degreeProgramCount,
    production: production.data,
    schools,
  };
}

/** P-02: producción de su escuela (RF-042 CA3) y sus últimos borradores guardados (RF-019). */
export async function loadDirectorDashboard() {
  const [production, schools, drafts] = await Promise.all([
    getProductionReport({}),
    loadCatalog('schools'),
    listCourses({ status: 'draft', sort: '-updatedAt', pageSize: PREVIEW_SIZE }),
  ]);
  return {
    production: production.data,
    schools,
    drafts: await loadDetails(drafts.data),
  };
}

/** P-03: bandeja de revisión completa y cursos Aprobados que esperan pasar a producción. */
export async function loadCurriculumDashboard() {
  const [inbox, approvedTotal, schools] = await Promise.all([
    listWholeReviewInbox(),
    countOf(listCourses({ status: 'approved', pageSize: 1 })),
    loadCatalog('schools'),
  ]);
  return { inbox, approvedTotal, schools };
}

/** P-04: producción institucional y aprobados por mes del año en curso (RF-042, RF-043). */
export async function loadRectorDashboard(now = new Date()) {
  const today = costaRicaDay(now);
  const [production, history, schools] = await Promise.all([
    getProductionReport({}),
    getHistoryReport({ from: `${today.slice(0, 4)}-01-01`, to: today }),
    loadCatalog('schools'),
  ]);
  return { production: production.data, history: history.data, schools };
}

/** P-05: aprobados de los últimos 7 días y del mes (RF-043), y los Aprobados más recientes. */
export async function loadViceRectorDashboard(now = new Date()) {
  const today = costaRicaDay(now);
  const weekStart = costaRicaDay(new Date(now.getTime() - (RECENT_DAYS - 1) * DAY_MS));
  const [production, week, month, approved, schools] = await Promise.all([
    getProductionReport({}),
    getHistoryReport({ from: weekStart, to: today }),
    getHistoryReport({ from: `${today.slice(0, 7)}-01`, to: today }),
    // Un curso Aprobado no admite cambios: su última modificación es la aprobación.
    listCourses({ status: 'approved', sort: '-updatedAt', pageSize: PREVIEW_SIZE }),
    loadCatalog('schools'),
  ]);
  return {
    production: production.data,
    week: week.data,
    month: month.data,
    approved: await loadDetails(approved.data),
    schools,
  };
}
