// K-01 · Índice de catálogos maestros con el total de cada uno (RF-010 CA1, CA5).
import { requireSession } from '../core/session.js';
import { initCatalogCounts } from '../features/catalogs/catalog-counts.js';

await requireSession({ permission: 'catalogs:manage' }); // RN-05
await initCatalogCounts();
