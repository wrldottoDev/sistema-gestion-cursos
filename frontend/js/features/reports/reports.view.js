// RP-01 a RP-05, TB-06, MB-07 · Vistas de reportes (RF-042, RF-043): solo DOM.
// Las barras usan el atributo width de <rect>, nunca estilos en línea (CSP).
import { COURSE_STATUS } from '/shared/domain/constants.js';
import { cloneTemplate, fillSelect, setFieldText } from '../../core/dom.js';
import {
  formatDate,
  formatDateTime,
  formatNumber,
  getLanguage,
  t,
  tPlural,
} from '../../core/i18n.js';

const LOCALES = Object.freeze({ es: 'es-CR', en: 'en-US' }); // los mismos de core/i18n.js (I18N-11)
const STATUSES = Object.values(COURSE_STATUS);
const EVENTS = Object.freeze(['created', 'approved', 'deactivated']);

const root = document.querySelector('[data-report]');
const liveStatus = document.querySelector('[data-report-status]');

const locale = () => LOCALES[getLanguage()];
const capitalize = (text) => text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1);
const formatWith = (options, value) => new Intl.NumberFormat(locale(), options).format(value);
const formatPercent = (ratio) => formatWith({ style: 'percent', maximumFractionDigits: 0 }, ratio);

/** Nombre del mes (1–12) en el idioma activo; con `year` añade el año. */
function monthLabel(month, year) {
  const options = {
    month: 'long',
    timeZone: 'UTC',
    ...(year && { year: 'numeric' }),
  };
  const date = new Date(Date.UTC(year ?? 2000, month - 1, 1));
  return capitalize(new Intl.DateTimeFormat(locale(), options).format(date));
}

/**
 * Muestra uno de los estados de la vista (JS-14, A11Y-13).
 * @param {'loading' | 'ready' | 'empty' | 'error' | 'invalid'} state
 */
export function showReportState(state) {
  root.setAttribute('aria-busy', String(state === 'loading'));
  for (const panel of root.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== state;
  }
  liveStatus.textContent = state === 'ready' ? t('reports.updated') : ''; // A11Y-26
}

export function onRetry(handler) {
  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="retry-load"]')) handler();
  });
}

function renderGeneratedAt(value) {
  setFieldText(document, 'generatedAt', ` · ${formatDateTime(value)}`);
}

/** @param {{ label: string, value: number, series: string }[]} bars Ancho proporcional al mayor valor. */
function renderBars(bars) {
  const max = Math.max(...bars.map((bar) => bar.value));
  const items = bars.map(({ label, value, series }) => {
    const item = cloneTemplate('state-bar');
    setFieldText(item, 'label', label);
    setFieldText(item, 'value', formatNumber(value));
    const bar = item.querySelector('[data-bar]');
    bar.classList.add(`chart-series--${series}`);
    bar.setAttribute('width', String(max > 0 ? (value / max) * 100 : 0));
    return item;
  });
  root.querySelector('[data-state-bars]').replaceChildren(...items);
}

/* ---------- Producción (RF-042) ---------- */

/** RF-042 CA3: quien tiene escuela fija no ve el filtro de escuela; el servidor la impone. */
export function lockSchoolFilter(form) {
  form.querySelector('[data-school-filter]').hidden = true;
  form.querySelector('[data-school-locked-note]').hidden = false;
}

/** @param {HTMLSelectElement} select @param {{ schoolId: string, schoolName: string | null }[]} schools */
export function renderSchoolOptions(select, schools) {
  fillSelect(
    select,
    schools.map((school) => ({
      value: school.schoolId,
      label: school.schoolName ?? t('common.none'),
    })),
  );
}

function fillCounts(row, counts, total) {
  for (const status of STATUSES) setFieldText(row, status, formatNumber(counts[status]));
  setFieldText(row, 'total', formatNumber(total));
}

function createSchoolItem(templateName, school) {
  const item = cloneTemplate(templateName);
  setFieldText(item, 'schoolName', school.schoolName ?? t('common.none'));
  fillCounts(item, school.counts, school.total);
  return item;
}

/** @param {object} report `data` de GET /reports/production. */
export function renderProduction(report) {
  const { counts, total } = report.totals;
  for (const card of root.querySelectorAll('[data-status-kpi]')) {
    const count = counts[card.dataset.statusKpi];
    setFieldText(card, 'value', formatNumber(count));
    const percent = formatPercent(total > 0 ? count / total : 0);
    setFieldText(card, 'share', t('reports.production.shareOfTotal', { percent }));
  }
  setFieldText(root, 'totalValue', formatNumber(total));
  setFieldText(
    root,
    'schoolCount',
    tPlural('reports.production.schoolCount', report.schools.length),
  );
  setFieldText(root, 'totalCourses', tPlural('reports.production.courseCount', total));
  renderBars(
    STATUSES.map((status) => ({
      label: t(`domain.courseStatus.${status}`),
      value: counts[status],
      series: status.replaceAll('_', '-'),
    })),
  );

  const { schools } = report;
  root
    .querySelector('[data-school-rows]')
    .replaceChildren(...schools.map((school) => createSchoolItem('school-row', school)));
  root
    .querySelector('[data-school-totals]')
    .replaceChildren(...schools.map((school) => createSchoolItem('school-total', school)));
  const totalRow = root.querySelector('[data-total-row]');
  const totalKey = report.schoolId ? 'total' : 'institutionalTotal';
  setFieldText(totalRow, 'label', t(`reports.production.${totalKey}`));
  fillCounts(totalRow, counts, total);
  renderGeneratedAt(report.generatedAt);
}

/* ---------- Histórico por período (RF-043 CA1, CA4) ---------- */

/** @param {object} report `data` de GET /reports/history. */
export function renderHistory(report) {
  for (const event of EVENTS) {
    const card = root.querySelector(`[data-event-kpi="${event}"]`);
    setFieldText(card, 'value', formatNumber(report.totals[event]));
  }
  setFieldText(root, 'range', `${formatDate(report.from)} – ${formatDate(report.to)}`);
  renderBars(
    EVENTS.map((event) => ({
      label: t(`reports.events.${event}`),
      value: report.totals[event],
      series: event,
    })),
  );
  const rows = report.months.map((period) => {
    const row = cloneTemplate('month-row');
    setFieldText(row, 'month', monthLabel(period.month, period.year));
    for (const event of EVENTS) setFieldText(row, event, formatNumber(period[event]));
    return row;
  });
  root.querySelector('[data-month-rows]').replaceChildren(...rows);
  renderGeneratedAt(report.generatedAt);
}

/* ---------- Comparativo (RF-043 CA2) ---------- */

/** Llena los meses con su nombre en el idioma activo conservando la selección. */
export function renderMonthOptions(select, selected = select.value) {
  const months = Array.from({ length: 12 }, (_, index) => index + 1);
  fillSelect(
    select,
    months.map((month) => ({ value: String(month), label: monthLabel(month) })),
    selected,
  );
}

export function renderYearOptions(select, years, selected) {
  fillSelect(
    select,
    years.map((year) => ({ value: String(year), label: String(year) })),
    String(selected),
  );
}

/** Marca el segundo año cuando coincide con el primero (CA2 pide dos años distintos). */
export function showSameYearError(form, isVisible) {
  const control = form.elements.yearB;
  const message = form.querySelector('[data-years-error]');
  message.hidden = !isVisible;
  control.classList.toggle('is-invalid', isVisible);
  if (isVisible) {
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', message.id);
    control.focus();
  } else {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
}

/** Diferencia con signo y, si el primer valor no es cero, su variación porcentual. */
function differenceText(difference, base) {
  const signed = { signDisplay: 'exceptZero' };
  const absolute = formatWith(signed, difference);
  if (base === 0) return absolute;
  const percent = formatWith(
    { ...signed, style: 'percent', maximumFractionDigits: 0 },
    difference / base,
  );
  return `${absolute} (${percent})`;
}

function createMetricRow(event, [first, second], difference) {
  const row = cloneTemplate('metric-row');
  setFieldText(row, 'metric', t(`reports.events.${event}`));
  setFieldText(row, 'periodA', formatNumber(first[event]));
  setFieldText(row, 'periodB', formatNumber(second[event]));
  setFieldText(row, 'difference', differenceText(difference, first[event]));
  // La dirección se comunica con icono y signo, no solo con color.
  const direction = difference > 0 ? 'up' : 'down';
  for (const icon of row.querySelectorAll('[data-diff-icon]')) {
    if (difference === 0 || icon.dataset.diffIcon !== direction) icon.remove();
  }
  if (difference !== 0) row.querySelector('[data-diff]').classList.add(`diff-value--${direction}`);
  return row;
}

/** @param {object} report `data` de GET /reports/history/comparison. */
export function renderComparison(report) {
  const [first, second] = report.periods;
  const labels = {
    a: monthLabel(report.month, first.year),
    b: monthLabel(report.month, second.year),
  };
  setFieldText(root, 'comparisonTitle', t('reports.comparison.versus', labels));
  setFieldText(root, 'comparisonCaption', t('reports.comparison.caption', labels));
  // Encabezados de columna: preceden en el documento a las celdas homónimas de cada fila.
  setFieldText(root, 'periodA', labels.a);
  setFieldText(root, 'periodB', labels.b);
  root
    .querySelector('[data-metric-rows]')
    .replaceChildren(
      ...EVENTS.map((event) => createMetricRow(event, report.periods, report.difference[event])),
    );
  renderBars(
    EVENTS.flatMap((event) => [
      {
        label: `${t(`reports.events.${event}`)} · ${labels.a}`,
        value: first[event],
        series: 'year-a',
      },
      {
        label: `${t(`reports.events.${event}`)} · ${labels.b}`,
        value: second[event],
        series: 'year-b',
      },
    ]),
  );
  renderGeneratedAt(report.generatedAt);
}
