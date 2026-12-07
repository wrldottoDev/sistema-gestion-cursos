// M-01, M-02, M-03 · Carga masiva CSV de Áreas SFIA, Temáticas y Casas certificadoras (RF-017).
import { ApiError } from '../core/api-client.js';
import { getQueryParam } from '../core/dom.js';
import { onLanguageChange } from '../core/i18n.js';
import { handleApiError, requireSession } from '../core/session.js';
import { CATALOGS } from '../features/catalogs/catalog-config.js';
import { validateCsvFile } from '../features/catalogs/catalog-import.rules.js';
import {
  clearFileInput,
  focusPanel,
  importForm,
  onImportEvents,
  renderFileErrors,
  renderFormatHelp,
  renderPhase,
  renderRejection,
  renderResult,
  renderSelectedFile,
  selectCatalog,
  selectedCatalogKey,
} from '../features/catalogs/catalog-import.view.js';
import { importCatalogCsv } from '../features/catalogs/catalogs.api.js';

// Estado de la vista: datos y códigos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let state = {
  phase: 'select', // 'select' | 'validating' | 'rejected' | 'result'
  file: null,
  fileErrors: [],
  rejection: null, // { errors, fileName, catalogKey }
  result: null, // { imported, duplicates, catalogKey }
};

function render() {
  renderPhase(state.phase);
  renderFormatHelp(Object.values(CATALOGS[selectedCatalogKey()].csvHeaders));
  renderSelectedFile(state.file);
  if (state.rejection) {
    renderRejection(state.rejection, CATALOGS[state.rejection.catalogKey].csvHeaders);
  }
  if (state.result) renderResult(state.result, CATALOGS[state.result.catalogKey]);
}

function setFileErrors(fileErrors) {
  state = { ...state, fileErrors };
  renderFileErrors(fileErrors);
}

/** Validación previa de extensión y tamaño: un archivo inválido no se conserva (RF-017 CA2). */
function handleFileChosen(file) {
  const errors = validateCsvFile(file);
  state = { ...state, file: errors.length === 0 ? file : null };
  clearFileInput();
  renderSelectedFile(state.file);
  setFileErrors(errors);
}

function handleFileRemoved() {
  state = { ...state, file: null };
  renderSelectedFile(null);
  setFileErrors([]);
}

function showOutcome(phase, outcome) {
  state = { ...state, phase, file: null, fileErrors: [], ...outcome };
  render();
  renderFileErrors([]);
  focusPanel(phase);
}

/** Un error que no es de contenido deja la selección intacta para reintentar (JS-17, RNF-023). */
function handleImportError(error, catalogKey) {
  if (error instanceof ApiError && error.code === 'csv_invalid') {
    showOutcome('rejected', {
      rejection: { errors: error.errors, fileName: state.file.name, catalogKey },
    });
    return;
  }
  const fileErrors =
    error instanceof ApiError ? error.errors.filter(({ field }) => field === 'file') : [];
  state = { ...state, phase: 'select', fileErrors };
  renderPhase('select');
  handleApiError(error, { form: importForm });
}

async function handleSubmit() {
  if (state.phase === 'validating') return;
  const errors = validateCsvFile(state.file);
  if (errors.length > 0) {
    setFileErrors(errors);
    return;
  }
  const catalogKey = selectedCatalogKey();
  state = { ...state, phase: 'validating', fileErrors: [] };
  renderFileErrors([]);
  renderPhase('validating');
  try {
    const result = await importCatalogCsv(catalogKey, state.file);
    showOutcome('result', { result: { ...result, catalogKey } });
  } catch (error) {
    handleImportError(error, catalogKey);
  }
}

/** "Elegir otro archivo" o "Importar otro archivo": vuelve al paso 1 conservando el catálogo elegido. */
function handleRestart() {
  state = { ...state, phase: 'select', rejection: null, result: null };
  render();
  focusPanel('select');
}

await requireSession({ permission: 'catalogs:manage' }); // RN-05

// Los catálogos con carga CSV enlazan aquí con ?catalog=<clave> para llegar con el destino elegido.
const requestedCatalog = getQueryParam('catalog');
if (CATALOGS[requestedCatalog]?.csvHeaders) selectCatalog(requestedCatalog);

onImportEvents({
  onCatalogChanged: render,
  onFileChosen: handleFileChosen,
  onFileRemoved: handleFileRemoved,
  onSubmit: handleSubmit,
  onRestart: handleRestart,
});
onLanguageChange(() => {
  render();
  if (state.fileErrors.length > 0) renderFileErrors(state.fileErrors);
});
render();
