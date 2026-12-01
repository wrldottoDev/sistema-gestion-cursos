// F-05 · Palabras clave como etiquetas individuales sin duplicados (RF-023 CA3): solo DOM.
import { cloneTemplate } from '../../core/dom.js';
import { onLanguageChange, t } from '../../core/i18n.js';
import { normalizeText } from '/shared/text/normalize-text.js';

/** Agrega los términos nuevos; un duplicado (sin distinguir mayúsculas ni tildes) se descarta. */
function mergeKeywords(keywords, text) {
  return text
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean)
    .reduce((merged, term) => {
      const isDuplicate = merged.some((keyword) => normalizeText(keyword) === normalizeText(term));
      return isDuplicate ? merged : [...merged, term];
    }, keywords);
}

/**
 * Conecta el campo de palabras clave. El texto pendiente se convierte en etiqueta con coma, Enter o
 * al salir del campo; `read()` también lo incluye para que guardar no lo pierda.
 * @param {HTMLFormElement} form
 * @param {{ onChange: () => void }} options
 */
export function mountKeywordField(form, { onChange }) {
  const input = form.elements.keywords;
  const list = form.querySelector('[data-keyword-list]');
  let keywords = [];

  function render() {
    const items = keywords.map((keyword) => {
      const item = cloneTemplate('keyword');
      item.querySelector('[data-field="keyword"]').textContent = keyword;
      const removeButton = item.querySelector('[data-action="remove-keyword"]');
      removeButton.dataset.keyword = keyword;
      removeButton.setAttribute('aria-label', t('courseForm.keywords.remove', { keyword }));
      return item;
    });
    list.replaceChildren(...items);
  }

  function commitPending() {
    const merged = mergeKeywords(keywords, input.value);
    input.value = '';
    if (merged.length === keywords.length) return;
    keywords = merged;
    render();
    onChange();
  }

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault(); // Enter agrega la etiqueta en lugar de guardar el formulario
    commitPending();
  });
  input.addEventListener('input', () => {
    if (input.value.includes(',')) commitPending();
  });
  input.addEventListener('blur', commitPending);
  list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove-keyword"]');
    if (!button) return;
    keywords = keywords.filter((keyword) => keyword !== button.dataset.keyword);
    render();
    onChange();
    input.focus();
  });
  onLanguageChange(render);

  return Object.freeze({
    /** @returns {string[]} Etiquetas actuales más lo que aún esté escrito sin confirmar. */
    read: () => mergeKeywords(keywords, input.value),
    fill(course) {
      keywords = course.keywords ?? [];
      render();
    },
  });
}
