// P-01 a P-05 · Inicio por rol: resume datos que el sistema ya calcula, sin acciones nuevas.
// Cada rol tiene su página; si el usuario abre la de otro rol se le lleva a la suya.
import { onLanguageChange } from '../core/i18n.js';
import { handleApiError, requireSession } from '../core/session.js';
import {
  loadAdminDashboard,
  loadCurriculumDashboard,
  loadDirectorDashboard,
  loadRectorDashboard,
  loadViceRectorDashboard,
} from '../features/home/home.api.js';
import {
  onRetry,
  renderAdminDashboard,
  renderCurriculumDashboard,
  renderDirectorDashboard,
  renderGreeting,
  renderRectorDashboard,
  renderViceRectorDashboard,
  showHomeState,
} from '../features/home/home.view.js';

/** Página, consulta y dibujo del tablero de cada rol (los mismos destinos que el menú de core/shell.js). */
const DASHBOARDS = Object.freeze({
  admin: {
    page: '/pages/home-admin.html',
    load: loadAdminDashboard,
    render: renderAdminDashboard,
  },
  curriculum_development: {
    page: '/pages/home-curriculum.html',
    load: loadCurriculumDashboard,
    render: renderCurriculumDashboard,
  },
  school_director: {
    page: '/pages/home-director.html',
    load: loadDirectorDashboard,
    render: renderDirectorDashboard,
  },
  rector: {
    page: '/pages/home-rector.html',
    load: loadRectorDashboard,
    render: renderRectorDashboard,
  },
  vice_rector: {
    page: '/pages/home-vice-rector.html',
    load: loadViceRectorDashboard,
    render: renderViceRectorDashboard,
  },
});

const user = await requireSession();
const dashboard = DASHBOARDS[user.role];
if (window.location.pathname !== dashboard.page) {
  window.location.replace(dashboard.page);
  await new Promise(() => {}); // la página se abandona: no continúa la carga
}

// Estado de la vista: datos, nunca textos, para volver a dibujar al cambiar de idioma (I18N-05).
let data = null;

function render() {
  renderGreeting(user);
  if (!data) return;
  dashboard.render(data, user);
  showHomeState('ready');
}

async function loadDashboard() {
  showHomeState('loading');
  try {
    data = await dashboard.load();
    render();
  } catch (error) {
    data = null;
    showHomeState('error');
    handleApiError(error);
  }
}

onRetry(loadDashboard);
onLanguageChange(render);
render();
await loadDashboard();
