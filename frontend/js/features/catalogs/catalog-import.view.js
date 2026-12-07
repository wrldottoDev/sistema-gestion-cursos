// M-01, M-02, M-03 · Importación CSV: selección, rechazo y resultado en una sola página (RF-017): solo DOM.
import {
  clearFieldErrors,
  cloneTemplate,
  setBusy,
  setFieldText,
  showFieldErrors,
} from '../../core/dom.js';
import { applyTranslations, formatNumber, t, tPlural, translateError } from '../../core/i18n.js';

const main = document.querySelector('[data-import]');
const form = main.querySelector('[data-form="catalog-import"]');
const dropzone = form.querySelector('[data-dropzone]');
const fileList = form.querySelector('[data-file-list]');
const rejectedPanel = main.querySelector('[data-import-panel="rejected"]');
const resultPanel = main.querySelector('[data-import-panel="result"]');

/** Formulario de importación; se pasa a handleApiError para mostrar los errores junto al archivo. */
export const importForm = form;

const STEPS = Object.freeze(['select', 'validate', 'result']);
// Paso actual y panel visible en cada fase; al validar se conserva el formulario, deshabilitado.
const PHASES = Object.freeze({
  select: { step: 0, panel: 'select' },
  validating: { step: 1, panel: 'select' },
  rejected: { step: 1, panel: 'rejected' },
  result: { step: 2, panel: 'result' },
});
// Errores de estructura del procesador: `invalid_format` con params.format (RF-017 CA2).
const FORMAT_ERROR_KEYS = Object.freeze({
  csv_header: 'csvImport.errors.header',
  csv_columns: 'csvImport.errors.columns',
  'utf-8': 'csvImport.errors.encoding',
  csv: 'csvImport.errors.malformed',
});
const BYTES_PER_KB = 1024;

function renderStep(element, index, currentIndex) {
  let status = 'upcoming';
  if (index < currentIndex) status = 'done';
  if (index === currentIndex) status = 'current';
  for (const name of ['done', 'current', 'upcoming']) {
    element.classList.toggle(`import-steps__item--${name}`, name === status);
  }
  if (status === 'current') element.setAttribute('aria-current', 'step');
  else element.removeAttribute('aria-current');
  element.querySelector('[data-step-number]').hidden = status === 'done';
  element.querySelector('[data-step-check]').hidden = status !== 'done';
  setFieldText(element, 'status', t(`csvImport.steps.${status}`));
}

/**
 * Muestra el panel y el paso de la fase, y marca el formulario como ocupado al validar (A11Y-13).
 * @param {'select' | 'validating' | 'rejected' | 'result'} phase
 */
export function renderPhase(phase) {
  const { step, panel } = PHASES[phase];
  STEPS.forEach((name, index) => {
    renderStep(main.querySelector(`[data-step="${name}"]`), index, step);
  });
  for (const element of main.querySelectorAll('[data-import-panel]')) {
    element.hidden = element.dataset.importPanel !== panel;
  }
  const isValidating = phase === 'validating';
  form.setAttribute('aria-busy', String(isValidating));
  setBusy(form.querySelector('button[type="submit"]'), isValidating);
  setFieldText(main, 'progress', isValidating ? t('csvImport.validating') : '');
}

export const selectedCatalogKey = () => form.elements.catalogKey.value;

export function selectCatalog(catalogKey) {
  form.elements.catalogKey.value = catalogKey;
}

/** @param {string[]} headers Encabezados exactos del catálogo elegido (RF-017 CA1). */
export function renderFormatHelp(headers) {
  setFieldText(form, 'formatHelp', t('csvImport.file.formatHelp', { headers: headers.join(',') }));
}

/** Archivo elegido con su tamaño, o lista vacía si no hay ninguno. */
export function renderSelectedFile(file) {
  if (!file) {
    fileList.replaceChildren();
    return;
  }
  const item = cloneTemplate('file-item');
  const size = formatNumber(Math.ceil(file.size / BYTES_PER_KB));
  setFieldText(item, 'name', file.name);
  setFieldText(item, 'meta', t('csvImport.file.size', { size }));
  item
    .querySelector('[data-action="remove-file"]')
    .setAttribute('aria-label', t('csvImport.file.remove', { name: file.name }));
  fileList.replaceChildren(item);
}

/** Vacía el control nativo para que elegir de nuevo el mismo archivo dispare `change`. */
export function clearFileInput() {
  form.elements.file.value = '';
}

/** Errores del archivo junto al control (extensión, tamaño, obligatorio). Lista vacía los quita. */
export function renderFileErrors(errors) {
  if (errors.length === 0) clearFieldErrors(form);
  else showFieldErrors(form, errors);
}

function errorMessage({ code, params = {} }) {
  const formatKey = code === 'invalid_format' ? FORMAT_ERROR_KEYS[params.format] : undefined;
  if (!formatKey) return translateError({ code, params });
  const expected = Array.isArray(params.expected) ? params.expected.join(',') : params.expected;
  return t(formatKey, { expected });
}

/**
 * M-02: carga rechazada con la fila, la columna y el error de cada problema (RF-017 CA2).
 * @param {{ errors: { row: number, field: string, code: string, params?: object }[], fileName: string }} rejection
 * @param {Record<string, string>} csvHeaders Campo → encabezado del CSV del catálogo elegido.
 */
export function renderRejection({ errors, fileName }, csvHeaders) {
  setFieldText(
    rejectedPanel,
    'description',
    tPlural('csvImport.rejected.description', errors.length),
  );
  setFieldText(rejectedPanel, 'fileName', fileName);
  const rows = errors.map((error) => {
    const row = cloneTemplate('csv-error-row');
    setFieldText(row, 'row', formatNumber(error.row));
    setFieldText(row, 'column', csvHeaders[error.field] ?? t('csvImport.rejected.wholeFile'));
    setFieldText(row, 'error', errorMessage(error));
    return row;
  });
  rejectedPanel.querySelector('[data-error-rows]').replaceChildren(...rows);
}

/**
 * M-03: total importado y filas omitidas por duplicado (RF-017 CA1, CA3).
 * @param {{ imported: number, duplicates: { row: number, value: string }[] }} result
 * @param {{ labels: string, pagePath: string }} catalog Catálogo destino.
 */
export function renderResult({ imported, duplicates }, { labels, pagePath }) {
  setFieldText(
    resultPanel,
    'description',
    tPlural('csvImport.result.description', imported, { catalog: t(`${labels}.title`) }),
  );
  setFieldText(resultPanel, 'imported', formatNumber(imported));
  setFieldText(resultPanel, 'duplicates', formatNumber(duplicates.length));
  resultPanel.querySelector('[data-view-catalog]').href = pagePath;

  const rows = duplicates.map(({ row, value }) => {
    const element = cloneTemplate('csv-duplicate-row');
    setFieldText(element, 'row', formatNumber(row));
    setFieldText(element, 'value', value);
    applyTranslations(element);
    return element;
  });
  resultPanel.querySelector('[data-duplicate-rows]').replaceChildren(...rows);
  resultPanel.querySelector('[data-duplicates-section]').hidden = duplicates.length === 0;
}

/** Tras cambiar de panel, el foco pasa a su encabezado para que se anuncie el resultado (A11Y-05). */
export function focusPanel(panel) {
  main.querySelector(`[data-import-panel="${panel}"] [data-panel-focus]`)?.focus();
}

/**
 * Eventos de la vista. El archivo llega por el control nativo o al soltarlo en la zona (A11Y-16).
 * @param {{ onCatalogChanged: () => void, onFileChosen: (file: File) => void, onFileRemoved: () => void,
 *   onSubmit: () => void, onRestart: () => void }} handlers
 */
export function onImportEvents({
  onCatalogChanged,
  onFileChosen,
  onFileRemoved,
  onSubmit,
  onRestart,
}) {
  form.addEventListener('change', (event) => {
    if (event.target.name === 'catalogKey') onCatalogChanged();
    if (event.target.name === 'file' && event.target.files[0]) onFileChosen(event.target.files[0]);
  });
  dropzone.addEventListener('dragover', (event) => event.preventDefault());
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    const [file] = event.dataTransfer.files;
    if (file) onFileChosen(file);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit();
  });
  main.addEventListener('click', (event) => {
    const action = event.target.closest('button[data-action]')?.dataset.action;
    if (action === 'remove-file') onFileRemoved();
    if (action === 'restart-import') onRestart();
  });
}
