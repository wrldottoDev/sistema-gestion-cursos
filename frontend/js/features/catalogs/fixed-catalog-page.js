// K-06 · Orquestación compartida por las páginas de catálogo fijo: solo consulta, sin acciones
// (RF-012 CA3, RF-014, RF-015 CA4, RN-27). Cada página la llama con su clave.
import { onLanguageChange } from '../../core/i18n.js';
import { handleApiError, requireSession } from '../../core/session.js';
import { FIXED_CATALOGS } from './catalog-config.js';
import { initCatalogCounts } from './catalog-counts.js';
import { listFixedValues } from './catalogs.api.js';
import { onListAction, renderFixedValues, showListState } from './catalogs.view.js';

/**
 * @param {string} catalogKey Clave de la API, por ejemplo 'course-statuses'.
 */
export async function initFixedCatalogPage(catalogKey) {
  const { domainPrefix } = FIXED_CATALOGS[catalogKey];
  let values = null; // se guardan los valores, no los textos, para re-traducir (I18N-05)

  async function loadValues() {
    showListState('loading');
    try {
      values = await listFixedValues(catalogKey);
      renderFixedValues(values, domainPrefix);
      showListState('ready');
    } catch (error) {
      values = null;
      showListState('error');
      handleApiError(error);
    }
  }

  await requireSession({ permission: 'catalogs:manage' }); // RN-05
  onListAction((action) => {
    if (action === 'retry-load') loadValues();
  });
  onLanguageChange(() => {
    if (values) renderFixedValues(values, domainPrefix);
  });
  await Promise.all([loadValues(), initCatalogCounts()]);
}
