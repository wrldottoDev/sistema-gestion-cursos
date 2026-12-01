// RP-01, RP-02, TB-06, MB-07 · Reporte de producción por escuela (RF-042).
import { onLanguageChange } from '../core/i18n.js';
import { handleApiError, requireSession } from '../core/session.js';
import { getProductionReport } from '../features/reports/reports.api.js';
import {
  lockSchoolFilter,
  onRetry,
  renderProduction,
  renderSchoolOptions,
  showReportState,
} from '../features/reports/reports.view.js';

const filtersForm = document.querySelector('[data-form="production-report-filters"]');
const schoolSelect = filtersForm.elements.schoolId;

// Estado de la vista: datos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let state = { report: null, schools: [] };
let currentRequest;
let hasFixedSchool = false;

function render() {
  renderSchoolOptions(schoolSelect, state.schools);
  if (state.report.totals.total === 0) {
    showReportState('empty');
    return;
  }
  renderProduction(state.report);
  showReportState('ready');
}

async function loadReport() {
  currentRequest?.abort();
  currentRequest = new AbortController();
  showReportState('loading');
  try {
    const schoolId = hasFixedSchool ? '' : schoolSelect.value;
    const { data } = await getProductionReport({ schoolId }, { signal: currentRequest.signal });
    // Las opciones del filtro salen del reporte sin filtrar: son las escuelas que tienen cursos.
    state = { report: data, schools: schoolId ? state.schools : data.schools };
    render();
  } catch (error) {
    if (error.name === 'AbortError') return; // la reemplazó una consulta más reciente
    state = { ...state, report: null };
    showReportState('error'); // el filtro elegido se conserva
    handleApiError(error);
  }
}

const user = await requireSession({ permission: 'reports:production:read' });
hasFixedSchool = Boolean(user.schoolId);
if (hasFixedSchool) lockSchoolFilter(filtersForm); // RF-042 CA3

filtersForm.addEventListener('change', loadReport);
filtersForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadReport();
});
onRetry(loadReport);
onLanguageChange(() => {
  if (state.report) render();
});
await loadReport();
