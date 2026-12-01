// RP-04 · Reporte comparativo del mismo mes en dos años (RF-043 CA2).
import { onLanguageChange } from '../core/i18n.js';
import { handleApiError, requireSession } from '../core/session.js';
import { getComparisonReport } from '../features/reports/reports.api.js';
import {
  onRetry,
  renderComparison,
  renderMonthOptions,
  renderYearOptions,
  showReportState,
  showSameYearError,
} from '../features/reports/reports.view.js';

const YEAR_OPTIONS = 6; // año actual y los cinco anteriores. Pendiente de validación.
const form = document.querySelector('[data-form="comparison-report"]');
const { month, yearA, yearB } = form.elements;

let state = { report: null };
let currentRequest;

function render() {
  const total = state.report.periods.reduce(
    (sum, period) => sum + period.created + period.approved + period.deactivated,
    0,
  );
  if (total === 0) {
    showReportState('empty');
    return;
  }
  renderComparison(state.report);
  showReportState('ready');
}

async function loadReport() {
  currentRequest?.abort();
  const hasSameYear = yearA.value === yearB.value;
  showSameYearError(form, hasSameYear);
  if (hasSameYear) {
    state = { report: null };
    showReportState('invalid'); // la consulta no se ejecuta
    return;
  }
  currentRequest = new AbortController();
  showReportState('loading');
  try {
    const { data } = await getComparisonReport(
      { month: month.value, years: `${yearA.value},${yearB.value}` },
      { signal: currentRequest.signal },
    );
    state = { report: data };
    render();
  } catch (error) {
    if (error.name === 'AbortError') return;
    state = { report: null };
    showReportState('error'); // el mes y los años elegidos se conservan
    handleApiError(error);
  }
}

await requireSession({ permission: 'reports:history:read' });
// Mes y año actuales en Costa Rica (el locale en-CA produce YYYY-MM-DD).
const [currentYear, currentMonth] = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Costa_Rica',
})
  .format(new Date())
  .split('-')
  .map(Number);
const years = Array.from({ length: YEAR_OPTIONS }, (_, index) => currentYear - index);
renderMonthOptions(month, String(currentMonth));
renderYearOptions(yearA, years, currentYear - 1);
renderYearOptions(yearB, years, currentYear);

form.addEventListener('submit', (event) => {
  event.preventDefault();
  loadReport();
});
onRetry(loadReport);
onLanguageChange(() => {
  renderMonthOptions(month);
  if (state.report) render();
});
await loadReport();
