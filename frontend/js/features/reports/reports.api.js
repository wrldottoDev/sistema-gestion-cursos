// Llamadas HTTP de reportes (RF-042, RF-043, JS-08): no tocan el DOM.
import { apiGet, toQuery } from '../../core/api-client.js';

/** @param {{ schoolId?: string }} filters El servidor fija la escuela del Director (RF-042 CA3). */
export const getProductionReport = (filters, options) =>
  apiGet(`/reports/production${toQuery(filters)}`, options);

/** @param {{ from: string, to: string }} range Días `YYYY-MM-DD`, ambos incluidos. */
export const getHistoryReport = (range, options) =>
  apiGet(`/reports/history${toQuery(range)}`, options);

/** @param {{ month: string, years: string }} params `years` son dos años separados por coma. */
export const getComparisonReport = (params, options) =>
  apiGet(`/reports/history/comparison${toQuery(params)}`, options);
