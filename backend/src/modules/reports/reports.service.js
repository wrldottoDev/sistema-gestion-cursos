// Reglas de los reportes (RF-042, RF-043): alcance por escuela, validación de períodos y armado de totales.
import { COURSE_STATUS, ROLES } from '../../../../shared/domain/constants.js';
import { AppError, validationError } from '../../lib/errors.js';
import { courseScopeFilter } from '../auth/scope.js';

const STATUSES = Object.values(COURSE_STATUS);
/** Evento del histórico → fecha de auditoría del curso que lo registra. */
const EVENT_FIELDS = Object.freeze({
  created: 'createdAt',
  approved: 'approvedAt',
  deactivated: 'deactivatedAt',
});
const EVENTS = Object.keys(EVENT_FIELDS);
const COSTA_RICA_OFFSET = '-06:00'; // 11 §6.9: Costa Rica no tiene horario de verano
const OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Años admitidos en los filtros; acota el relleno de meses. Pendiente de validación. */
export const YEAR_RANGE = Object.freeze({ min: 2000, max: 2100 });

const invalidParameter = (field, code, params) =>
  new AppError(400, 'invalid_parameter', {
    errors: [{ field, code, ...(params && { params }) }],
  });
const zeroCounts = (keys) => Object.fromEntries(keys.map((key) => [key, 0]));
const pad = (number) => String(number).padStart(2, '0');
const startOfMonth = (year, month) =>
  new Date(`${year}-${pad(month)}-01T00:00:00${COSTA_RICA_OFFSET}`);

function assertYearInRange(year, field) {
  if (year < YEAR_RANGE.min || year > YEAR_RANGE.max) {
    throw invalidParameter(field, 'out_of_range', YEAR_RANGE);
  }
}

/** Medianoche de Costa Rica del día `YYYY-MM-DD`; 400 si falta, no es una fecha real o está fuera de rango. */
function parseDay(value, field) {
  if (value === undefined || value === '') throw invalidParameter(field, 'required');
  const format = { format: 'YYYY-MM-DD' };
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw invalidParameter(field, 'invalid_format', format);
  }
  const date = new Date(`${value}T00:00:00${COSTA_RICA_OFFSET}`);
  const isRealDay =
    !Number.isNaN(date.getTime()) &&
    new Date(date.getTime() - OFFSET_MS).toISOString().slice(0, 10) === value; // descarta 2026-02-30
  if (!isRealDay) throw invalidParameter(field, 'invalid_format', format);
  assertYearInRange(Number(value.slice(0, 4)), field);
  return date;
}

function parseMonth(value) {
  if (value === undefined || value === '') throw invalidParameter('month', 'required');
  if (typeof value !== 'string' || !/^\d{1,2}$/.test(value)) {
    throw invalidParameter('month', 'not_integer');
  }
  const month = Number(value);
  if (month < 1 || month > 12) throw invalidParameter('month', 'out_of_range', { min: 1, max: 12 });
  return month;
}

/** `years` son exactamente dos años distintos separados por coma, p. ej. `2025,2026` (RF-043 CA2). */
function parseYears(value) {
  if (value === undefined || value === '') throw invalidParameter('years', 'required');
  if (typeof value !== 'string' || !/^\d{4},\d{4}$/.test(value)) {
    throw invalidParameter('years', 'invalid_format', { format: 'YYYY,YYYY' });
  }
  const years = value.split(',').map(Number);
  for (const year of years) assertYearInRange(year, 'years');
  if (years[0] === years[1]) throw invalidParameter('years', 'duplicate_value');
  return years;
}

/** Lista de { year, month } desde el mes de `from` hasta el del último día incluido. */
function monthsBetween(from, lastDay) {
  const toParts = (date) => {
    const local = new Date(date.getTime() - OFFSET_MS);
    return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1 };
  };
  const start = toParts(from);
  const end = toParts(lastDay);
  const length = (end.year - start.year) * 12 + (end.month - start.month) + 1;
  return Array.from({ length }, (_, index) => {
    const offset = start.month - 1 + index;
    return {
      year: start.year + Math.floor(offset / 12),
      month: (offset % 12) + 1,
    };
  });
}

function toSchoolRows(rows) {
  const bySchool = new Map();
  for (const { schoolId, schoolName, status, count } of rows) {
    const key = schoolId.toString();
    const school = bySchool.get(key) ?? {
      schoolId,
      schoolName: schoolName ?? null,
      counts: {},
    };
    bySchool.set(key, {
      ...school,
      counts: { ...school.counts, [status]: count },
    });
  }
  return [...bySchool.values()]
    .map((school) => {
      const counts = { ...zeroCounts(STATUSES), ...school.counts };
      return {
        ...school,
        counts,
        total: STATUSES.reduce((sum, key) => sum + counts[key], 0),
      };
    })
    .sort((a, b) => (a.schoolName ?? '').localeCompare(b.schoolName ?? '', 'es'));
}

/**
 * @param {{ reportsRepository: ReturnType<import('./reports.repository.js').createReportsRepository>, now?: () => Date }} deps
 */
export function createReportsService({ reportsRepository, now = () => new Date() }) {
  /** Conteos de los tres eventos en [from, to): por mes y en total. */
  async function countEvents(range) {
    const results = await Promise.all(
      EVENTS.map((event) => reportsRepository.countByMonth(EVENT_FIELDS[event], range)),
    );
    const totals = Object.fromEntries(
      EVENTS.map((event, index) => [
        event,
        results[index].reduce((sum, row) => sum + row.count, 0),
      ]),
    );
    const countOf = (event, { year, month }) =>
      results[EVENTS.indexOf(event)].find((row) => row.year === year && row.month === month)
        ?.count ?? 0;
    return { totals, countOf };
  }

  return {
    /**
     * RF-042: cursos por estado agrupados por escuela, con totales calculados al consultar.
     * El Director siempre recibe su escuela, pida la que pida (CA3).
     * @param {{ schoolId?: import('mongodb').ObjectId, degreeProgramId?: import('mongodb').ObjectId }} filters
     * @param {{ role: string, schoolId: import('mongodb').ObjectId | null }} actor
     */
    async production({ schoolId }, actor) {
      // PV-10: degreeProgramId se acepta pero no filtra; los cursos aún no se relacionan con carreras.
      const isGlobal = actor.role !== ROLES.SCHOOL_DIRECTOR;
      const scope = isGlobal && schoolId ? { schoolId } : courseScopeFilter(actor);
      const schools = toSchoolRows(await reportsRepository.productionBySchoolAndStatus(scope));
      const counts = Object.fromEntries(
        STATUSES.map((status) => [
          status,
          schools.reduce((sum, school) => sum + school.counts[status], 0),
        ]),
      );
      return {
        generatedAt: now(),
        schoolId: scope.schoolId ?? null,
        schools,
        totals: {
          counts,
          total: schools.reduce((sum, school) => sum + school.total, 0),
        },
      };
    },

    /**
     * RF-043 CA1, CA3, CA4: creados, aprobados e inactivados entre dos días de Costa Rica, ambos incluidos.
     * @param {{ from?: unknown, to?: unknown }} query Valores crudos `YYYY-MM-DD`.
     */
    async history({ from, to }) {
      const fromDate = parseDay(from, 'from');
      const lastDay = parseDay(to, 'to');
      if (fromDate > lastDay)
        throw validationError([{ field: 'from', code: 'date_range_invalid' }]);
      const range = {
        from: fromDate,
        to: new Date(lastDay.getTime() + DAY_MS),
      };
      const { totals, countOf } = await countEvents(range);
      const months = monthsBetween(fromDate, lastDay).map((period) => ({
        ...period,
        ...Object.fromEntries(EVENTS.map((event) => [event, countOf(event, period)])),
      }));
      return { generatedAt: now(), from, to, totals, months };
    },

    /**
     * RF-043 CA2: el mismo mes en dos años distintos, lado a lado y con la diferencia (segundo − primero).
     * @param {{ month?: unknown, years?: unknown }} query Valores crudos.
     */
    async comparison({ month, years }) {
      const monthNumber = parseMonth(month);
      const periods = await Promise.all(
        parseYears(years).map(async (year) => {
          const nextMonth = monthNumber === 12 ? [year + 1, 1] : [year, monthNumber + 1];
          const range = {
            from: startOfMonth(year, monthNumber),
            to: startOfMonth(...nextMonth),
          };
          return { year, ...(await countEvents(range)).totals };
        }),
      );
      const difference = Object.fromEntries(
        EVENTS.map((event) => [event, periods[1][event] - periods[0][event]]),
      );
      return { generatedAt: now(), month: monthNumber, periods, difference };
    },
  };
}
