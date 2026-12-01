// F-04, F-09, F-10 · Propuestas de Gemini: progreso tras 1 s, propuesta con su longitud y error que
// conserva el texto (RF-028, RF-029, RNF-020, RNF-023). Solo DOM; la propuesta nunca se inserta como HTML.
import { cloneTemplate, setBusy } from '../../core/dom.js';
import {
  applyTranslations,
  onLanguageChange,
  t,
  tPlural,
  translateError,
} from '../../core/i18n.js';
import { countCharacters, maxLength } from '/shared/validation/rules.js';

const PROGRESS_DELAY_MS = 1000; // RNF-020
// ponytail: límite fijo en el navegador, mayor que el del servidor (504 ai_timeout); ajustar si cambia.
const REQUEST_TIMEOUT_MS = 30000;

/** Código traducible del fallo: tiempo agotado, respuesta de la API o red caída. */
function errorCodeOf(error) {
  if (error?.name === 'TimeoutError') return 'ai_timeout';
  return error?.code ?? 'network_error';
}

function renderCounter(panel) {
  const { value } = panel.element.querySelector('[data-ai-proposal]');
  const counter = panel.element.querySelector('[data-field="aiCounter"]');
  const count = countCharacters(value);
  counter.textContent = panel.limit
    ? t('courseForm.counter', { count, max: panel.limit })
    : tPlural('courseForm.ai.length', count);
  // RF-029 CA2: una propuesta que excede el límite se muestra excedida, sin recortarla.
  counter.classList.toggle(
    'char-counter--exceeded',
    !!panel.limit && maxLength(value, panel.limit) !== null,
  );
}

function renderPanel(field, panel, isCopyOnly) {
  const { element, status } = panel;
  for (const part of element.querySelectorAll('[data-ai-state]')) {
    part.hidden = part.dataset.aiState !== status;
  }
  const fieldLabel = t(`courseForm.fields.${field}`);
  const proposal = element.querySelector('[data-ai-proposal]');
  proposal.readOnly = isCopyOnly;
  proposal.setAttribute('aria-label', t('courseForm.ai.proposalLabel', { field: fieldLabel }));
  element.querySelector('[data-field="aiError"]').textContent =
    status === 'error' ? translateError({ code: panel.errorCode }) : '';
  element.querySelector('[data-field="aiRetryLabel"]').textContent = t(
    status === 'error' ? 'common.retry' : 'courseForm.ai.regenerate',
  );
  element.querySelector('[data-field="aiAcceptLabel"]').textContent = t(
    isCopyOnly ? 'courseForm.ai.copy' : 'courseForm.ai.accept',
  );
  element.querySelector('[data-action="accept-ai-proposal"]').hidden = status !== 'proposal';
  element.querySelector('[data-action="regenerate-ai-proposal"]').disabled = status === 'loading';
  renderCounter(panel);
}

/**
 * Conecta los botones "Sugerir con Gemini" del formulario.
 * @param {HTMLFormElement} form
 * @param {object} options
 * @param {(field: string, options: { signal: AbortSignal }) => Promise<{ suggestion: string, limit: number | null } | null>} options.request
 *   Pide la propuesta; null si no se pudo pedir (por ejemplo, el paso no se pudo guardar antes).
 * @param {(field: string, text: string) => void} options.accept Aplica el texto aceptado.
 * @param {string[]} [options.copyOnlyFields] Campos sin texto propio: la propuesta es solo de apoyo.
 */
export function mountAiSuggestions(form, { request, accept, copyOnlyFields = [] }) {
  let panels = {}; // campo → { element, status, errorCode, limit }

  const suggestButtonOf = (field) =>
    form.querySelector(`[data-action="suggest-with-gemini"][data-ai-field="${field}"]`);

  function close(field) {
    panels[field]?.element.remove();
    panels = Object.fromEntries(Object.entries(panels).filter(([key]) => key !== field));
  }

  function createPanelElement(field) {
    const element = cloneTemplate('ai-suggestion');
    element.dataset.aiPanel = field;
    applyTranslations(element); // el contenido de un <template> no se traduce con el documento
    form.querySelector(`[data-ai-host="${field}"]`).after(element);
    return element;
  }

  /** Crea o actualiza el panel del campo. `suggestion` solo llega con una propuesta nueva. */
  function show(field, { suggestion, ...next }) {
    const element = panels[field]?.element ?? createPanelElement(field);
    const proposal = element.querySelector('[data-ai-proposal]');
    if (suggestion !== undefined) proposal.value = suggestion; // sin recortar (RF-029 CA2)
    panels = { ...panels, [field]: { limit: panels[field]?.limit ?? null, ...next, element } };
    renderPanel(field, panels[field], copyOnlyFields.includes(field));
    if (next.status === 'proposal') proposal.focus();
  }

  async function suggest(field) {
    const button = suggestButtonOf(field);
    setBusy(button, true);
    // RNF-020: el indicador solo aparece si la respuesta tarda más de un segundo.
    const timer = setTimeout(() => show(field, { status: 'loading' }), PROGRESS_DELAY_MS);
    try {
      const result = await request(field, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (result) show(field, { status: 'proposal', ...result });
      else close(field);
    } catch (error) {
      // RF-028 CA3: el texto del Director no se toca; solo se informa el fallo.
      show(field, { status: 'error', errorCode: errorCodeOf(error) });
    } finally {
      clearTimeout(timer);
      setBusy(button, false);
    }
  }

  function handlePanelAction(action, field) {
    if (action === 'regenerate-ai-proposal') suggest(field);
    const isAccepted = action === 'accept-ai-proposal';
    if (isAccepted) accept(field, panels[field].element.querySelector('[data-ai-proposal]').value);
    // Un texto de apoyo (solo copiar) sigue visible después de copiarlo.
    const closesPanel = isAccepted && !copyOnlyFields.includes(field);
    if (closesPanel || action === 'discard-ai-proposal') {
      close(field); // RF-029 CA3: al descartar, el texto anterior queda intacto
      suggestButtonOf(field).focus();
    }
  }

  form.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'suggest-with-gemini') suggest(button.dataset.aiField);
    const panel = button.closest('[data-ai-panel]');
    if (panel) handlePanelAction(button.dataset.action, panel.dataset.aiPanel);
  });
  form.addEventListener('input', (event) => {
    const panel = event.target.closest('[data-ai-panel]');
    if (panel) renderCounter(panels[panel.dataset.aiPanel]);
  });
  onLanguageChange(() => {
    for (const [field, panel] of Object.entries(panels)) {
      renderPanel(field, panel, copyOnlyFields.includes(field));
    }
  });
}
