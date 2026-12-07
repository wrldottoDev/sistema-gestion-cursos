// P-01 a P-05 · Vistas del Inicio por rol: solo DOM (JS-08). Se vuelven a dibujar desde los datos al
// cambiar de idioma (I18N-05); los textos fijos del marcado los traduce data-i18n.
import { COURSE_STATUS } from '/shared/domain/constants.js';
import { validateCourseForSubmission } from '/shared/validation/course-rules.js';
import { cloneTemplate, setFieldText } from '../../core/dom.js';
import {
  applyTranslations,
  formatDate,
  formatDateTime,
  formatNumber,
  getLanguage,
  t,
  tPlural,
} from '../../core/i18n.js';
import { catalogItemName } from '../courses/course-catalogs.js';
import { requiredProgress } from '../courses/course-form.state.js';
import {
  courseLabel,
  courseLinks,
  renderCode,
  setFieldTexts,
  waitingLabel,
} from '../courses/courses.view.js';
import { renderColumnChart } from './home-chart.view.js';

const LOCALES = Object.freeze({ es: 'es-CR', en: 'en-US' }); // los mismos de core/i18n.js (I18N-11)
const STATUSES = Object.values(COURSE_STATUS);
const PREVIEW_SIZE = 5; // filas de la vista previa de la bandeja
const SHORT_MONTH = Object.freeze({ month: 'short' });
const LONG_MONTH = Object.freeze({ month: 'long' });
const MONTH_AND_YEAR = Object.freeze({ month: 'long', year: 'numeric' });

const root = document.querySelector('[data-home]');
const liveStatus = document.querySelector('[data-home-status]');

const locale = () => LOCALES[getLanguage()];
const formatPercent = (ratio) =>
  new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 0 }).format(ratio);
const seriesOf = (status) => status.replaceAll('_', '-');

/** Nombre del mes (1–12) en el idioma activo, con mayúscula inicial. */
function monthName(month, year, options) {
  const date = new Date(Date.UTC(year, month - 1, 1));
  const text = new Intl.DateTimeFormat(locale(), { ...options, timeZone: 'UTC' }).format(date);
  return text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1);
}

/**
 * Muestra uno de los estados de la vista (JS-14, A11Y-13).
 * @param {'loading' | 'ready' | 'error'} state
 */
export function showHomeState(state) {
  root.setAttribute('aria-busy', String(state === 'loading'));
  for (const panel of root.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== state;
  }
  liveStatus.textContent = state === 'ready' ? t('home.updated') : '';
}

export function onRetry(handler) {
  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="retry-load"]')) handler();
  });
}

/** P-02: saludo con el nombre del usuario autenticado; no depende de otras consultas. */
export function renderGreeting(user) {
  setFieldText(document, 'greeting', t('home.director.greeting', { name: user.firstName }));
}

/** Valor del indicador y, si se indica, su línea secundaria (la fija la pone data-i18n). */
function renderKpi(name, value, meta) {
  const card = root.querySelector(`[data-kpi="${name}"]`);
  setFieldText(card, 'value', typeof value === 'number' ? formatNumber(value) : value);
  if (meta !== undefined) setFieldText(card, 'meta', meta);
  return card;
}

/** Muestra el contenido de una sección o su estado vacío. */
function toggleSection(name, hasContent) {
  const section = root.querySelector(`[data-section="${name}"]`);
  section.querySelector('[data-section-empty]').hidden = hasContent;
  section.querySelector('[data-section-content]').hidden = !hasContent;
  return section;
}

/** Fila o tarjeta de curso: código (o "Por asignar"), nombre y enlace con nombre accesible. */
function createCourseEntry(templateName, course, linkKind) {
  const entry = cloneTemplate(templateName);
  renderCode(entry, course.code);
  setFieldText(entry, 'name', course.name);
  applyTranslations(entry); // textos fijos de la plantilla (el <template> no se traduce solo)
  for (const link of entry.querySelectorAll('[data-link]')) {
    link.href = courseLinks(course.id)[linkKind];
    if (link.dataset.labelKey) {
      link.setAttribute('aria-label', t(link.dataset.labelKey, { course: courseLabel(course) }));
    }
  }
  return entry;
}

/* ---------- Producción por escuela (P-01, P-04) ---------- */

function createSchoolRow(school) {
  const row = cloneTemplate('school-row');
  setFieldText(row, 'schoolName', school.schoolName ?? t('common.none'));
  for (const status of STATUSES) setFieldText(row, status, formatNumber(school.counts[status]));
  setFieldText(row, 'total', formatNumber(school.total));
  return row;
}

/** Columnas apiladas por estado (rotuladas con el código de la escuela) y su tabla equivalente. */
function renderSchoolChart(production, schools) {
  const section = toggleSection('schools', production.totals.total > 0);
  const columns = production.schools.map((school) => ({
    label: schools.get(school.schoolId)?.code ?? school.schoolName ?? t('common.none'),
    segments: STATUSES.map((status) => ({
      series: seriesOf(status),
      value: school.counts[status],
    })),
  }));
  const summary = production.schools
    .map((school) =>
      tPlural('home.chart.schoolSummary', school.total, {
        school: school.schoolName ?? t('common.none'),
      }),
    )
    .join('; ');
  renderColumnChart(section.querySelector('[data-chart]'), columns, summary);
  section
    .querySelector('[data-school-rows]')
    .replaceChildren(...production.schools.map(createSchoolRow));
}

/* ---------- P-01 Administrador ---------- */

export function renderAdminDashboard(data) {
  const { counts, total } = data.production.totals;
  renderKpi('users', data.users, tPlural('home.admin.directorCount', data.directors));
  renderKpi('courses', total);
  renderKpi('inReview', counts.in_development);
  renderKpi(
    'schools',
    data.schoolCount,
    tPlural('home.admin.programCount', data.degreeProgramCount),
  );
  renderSchoolChart(data.production, data.schools);
}

/* ---------- P-02 Director de Escuela ---------- */

function createDraftEntry(templateName, course) {
  const entry = createCourseEntry(templateName, course, 'continue');
  const percent = requiredProgress(validateCourseForSubmission(course));
  const label = formatPercent(percent / 100);
  const bar = entry.querySelector('[data-progress]');
  bar.value = percent;
  bar.textContent = label;
  bar.setAttribute('aria-label', t('home.director.progressLabel', { course: courseLabel(course) }));
  setFieldText(entry, 'progress', label);
  setFieldText(entry, 'updatedAt', formatDateTime(course.updatedAt));
  return entry;
}

export function renderDirectorDashboard({ production, schools, drafts }, user) {
  const school = catalogItemName(schools, user.schoolId);
  setFieldText(document, 'schoolScope', t('home.director.scope', { school }));
  for (const status of ['draft', 'in_development', 'approved', 'in_production']) {
    renderKpi(status, production.totals.counts[status]);
  }
  const section = toggleSection('drafts', drafts.length > 0);
  for (const [selector, templateName] of [
    ['[data-draft-rows]', 'draft-row'],
    ['[data-draft-cards]', 'draft-card'],
  ]) {
    section
      .querySelector(selector)
      .replaceChildren(...drafts.map((course) => createDraftEntry(templateName, course)));
  }
}

/* ---------- P-03 Desarrollo Curricular ---------- */

export function renderCurriculumDashboard({ inbox, approvedTotal, schools }) {
  const [oldest] = inbox;
  renderKpi('pending', inbox.length);
  renderKpi(
    'oldest',
    oldest ? waitingLabel(oldest.submittedAt) : t('home.notAvailable'),
    oldest?.name ?? '',
  );
  renderKpi('approved', approvedTotal);
  renderKpi('codePending', inbox.filter((course) => !course.code).length);
  const section = toggleSection('inbox', inbox.length > 0);
  const rows = inbox.slice(0, PREVIEW_SIZE).map((course) => {
    const row = createCourseEntry('inbox-row', course, 'review');
    setFieldText(row, 'school', catalogItemName(schools, course.schoolId));
    setFieldText(row, 'submittedAt', formatDate(course.submittedAt));
    return row;
  });
  section.querySelector('[data-inbox-rows]').replaceChildren(...rows);
}

/* ---------- P-04 Rectoría ---------- */

function renderApprovedByMonth({ months, totals }, year) {
  const section = toggleSection('months', totals.approved > 0);
  // Título de la tarjeta, del <svg> y de la tabla de datos.
  setFieldTexts(document, 'approvedTitle', t('home.rector.approvedByMonth', { year }));
  const columns = months.map(({ month, approved }) => ({
    label: monthName(month, year, SHORT_MONTH),
    segments: [{ series: 'approved', value: approved }],
  }));
  const summary = months
    .map(({ month, approved }) =>
      t('home.chart.monthSummary', {
        month: monthName(month, year, LONG_MONTH),
        count: formatNumber(approved),
      }),
    )
    .join('; ');
  renderColumnChart(section.querySelector('[data-chart]'), columns, summary);
  const rows = months.map(({ month, approved }) => {
    const row = cloneTemplate('month-row');
    setFieldText(row, 'month', monthName(month, year, LONG_MONTH));
    setFieldText(row, 'approved', formatNumber(approved));
    return row;
  });
  section.querySelector('[data-month-rows]').replaceChildren(...rows);
}

export function renderRectorDashboard({ production, history, schools }) {
  const { counts, total } = production.totals;
  const year = Number(history.from.slice(0, 4));
  const lastMonth = history.months.at(-1).month;
  setFieldText(document, 'generatedAt', ` · ${formatDateTime(production.generatedAt)}`);
  renderKpi('courses', total, tPlural('reports.production.schoolCount', production.schools.length));
  const share = formatPercent(total > 0 ? counts.in_production / total : 0);
  renderKpi(
    'inProduction',
    counts.in_production,
    t('reports.production.shareOfTotal', { percent: share }),
  );
  const approvedCard = renderKpi(
    'approvedYear',
    history.totals.approved,
    t('home.rector.monthRange', {
      from: monthName(1, year, SHORT_MONTH),
      to: monthName(lastMonth, year, SHORT_MONTH),
    }),
  );
  setFieldText(approvedCard, 'label', t('home.rector.approvedYear', { year }));
  renderKpi('inactive', counts.inactive);
  renderSchoolChart(production, schools);
  renderApprovedByMonth(history, year);
}

/* ---------- P-05 Vicerrectoría ---------- */

export function renderViceRectorDashboard({ production, week, month, approved, schools }) {
  const [period] = month.months;
  renderKpi(
    'week',
    week.totals.approved,
    t('home.viceRector.since', { date: formatDate(week.from) }),
  );
  renderKpi('month', month.totals.approved, monthName(period.month, period.year, MONTH_AND_YEAR));
  renderKpi('inProduction', production.totals.counts.in_production);
  const section = toggleSection('approved', approved.length > 0);
  const rows = approved.map((course) => {
    const row = createCourseEntry('approved-row', course, 'view');
    setFieldText(row, 'powerCampusName', course.powerCampusName ?? t('common.none'));
    setFieldText(row, 'school', catalogItemName(schools, course.schoolId));
    setFieldText(row, 'approvedAt', formatDate(course.approvedAt));
    return row;
  });
  section.querySelector('[data-approved-rows]').replaceChildren(...rows);
}
