// RP-03, RP-05 · Reporte histórico por período (RF-043 CA1, CA3, CA4).
import { ApiError } from '../core/api-client.js';
import { clearFieldErrors, showFieldErrors } from '../core/dom.js';
import { onLanguageChange } from '../core/i18n.js';
import { handleApiError, requireSession } from '../core/session.js';
import { getHistoryReport } from '../features/reports/reports.api.js';
import { onRetry, renderHistory, showReportState } from '../features/reports/reports.view.js';

const form = document.querySelector('[data-form="history-report"]');

// Estado de la vista: datos y códigos de error, nunca textos (I18N-05).
let state = { report: null, rangeErrors: [] };
let currentRequest;

/** Día de hoy en Costa Rica como `YYYY-MM-DD` (el locale en-CA produce ese formato). */
function todayInCostaRica() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Costa_Rica',
  }).format(new Date());
}

/** RF-043 CA3: ambos días son obligatorios y el inicio no puede ser posterior al fin. */
function validateRange({ from, to }) {
  const missing = Object.entries({ from, to })
    .filter(([, value]) => !value)
    .map(([field]) => ({ field, code: 'required' }));
  if (missing.length > 0) return missing;
  return from > to ? [{ field: 'from', code: 'date_range_invalid' }] : [];
}

function render() {
  const { totals } = state.report;
  if (totals.created + totals.approved + totals.deactivated === 0) {
    showReportState('empty');
    return;
  }
  renderHistory(state.report);
  showReportState('ready');
}

function showInvalidRange(rangeErrors) {
  currentRequest?.abort();
  state = { report: null, rangeErrors };
  showFieldErrors(form, rangeErrors);
  showReportState('invalid'); // la consulta no se ejecuta
}

async function loadReport() {
  const range = { from: form.elements.from.value, to: form.elements.to.value };
  const rangeErrors = validateRange(range);
  if (rangeErrors.length > 0) {
    showInvalidRange(rangeErrors);
    return;
  }
  clearFieldErrors(form);
  currentRequest?.abort();
  currentRequest = new AbortController();
  showReportState('loading');
  try {
    const { data } = await getHistoryReport(range, {
      signal: currentRequest.signal,
    });
    state = { report: data, rangeErrors: [] };
    render();
  } catch (error) {
    if (error.name === 'AbortError') return;
    const isRangeError = error instanceof ApiError && [400, 422].includes(error.status);
    state = { report: null, rangeErrors: isRangeError ? error.errors : [] };
    showReportState(isRangeError ? 'invalid' : 'error');
    handleApiError(error, { form });
  }
}

await requireSession({ permission: 'reports:history:read' });
const today = todayInCostaRica();
form.elements.from.value = `${today.slice(0, 4)}-01-01`;
form.elements.to.value = today;

form.addEventListener('submit', (event) => {
  event.preventDefault();
  loadReport();
});
onRetry(loadReport);
onLanguageChange(() => {
  if (state.report) render();
  if (state.rangeErrors.length > 0) showFieldErrors(form, state.rangeErrors);
});
await loadReport();
