// K-01 · Totales de cada catálogo en el índice y en la navegación interna (RF-010 CA1).
// Son informativos: si una consulta falla, ese contador queda oculto y la página sigue funcionando.
import { setFieldText } from '../../core/dom.js';
import { formatNumber, onLanguageChange, tPlural } from '../../core/i18n.js';
import { ALL_CATALOG_KEYS } from './catalog-config.js';
import { countCatalogItems } from './catalogs.api.js';

let counts = new Map();

function renderCounts() {
  for (const element of document.querySelectorAll('[data-catalog-count]')) {
    const count = counts.get(element.dataset.catalogCount);
    element.hidden = count === undefined;
    if (count === undefined) continue;
    setFieldText(element, 'value', formatNumber(count));
    setFieldText(element, 'label', tPlural('catalogs.count', count));
  }
}

/**
 * Consulta de nuevo los totales indicados (todos por defecto) y los dibuja.
 * @param {string[]} [catalogKeys]
 */
export async function refreshCatalogCounts(catalogKeys = ALL_CATALOG_KEYS) {
  const results = await Promise.allSettled(catalogKeys.map((key) => countCatalogItems(key)));
  const loaded = catalogKeys
    .map((key, index) => [key, results[index]])
    .filter(([, result]) => result.status === 'fulfilled')
    .map(([key, result]) => [key, result.value]);
  counts = new Map([...counts, ...loaded]);
  renderCounts();
}

/** Carga los totales sin bloquear la página y los vuelve a dibujar al cambiar de idioma (I18N-05). */
export function initCatalogCounts() {
  onLanguageChange(renderCounts);
  return refreshCatalogCounts();
}
