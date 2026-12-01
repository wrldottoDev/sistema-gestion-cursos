// A-06 · Acceso denegado: muestra el estado y lleva a la vista inicial del rol (RF-008 CA4).
import { requireSession } from '../core/session.js';

const REDIRECT_DELAY_MS = 4000;

const user = await requireSession();
const homeLink = document.querySelector('[data-action="go-home"]');
homeLink.href = user.homePath;
setTimeout(() => window.location.replace(user.homePath), REDIRECT_DELAY_MS);
