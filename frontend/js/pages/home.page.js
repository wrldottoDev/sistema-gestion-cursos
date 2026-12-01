// Inicio por rol (P-01 a P-05). Los tableros llegan con los módulos de cursos y reportes;
// mientras tanto esta página lleva a la vista inicial del rol (RF-002 CA1).
import { requireSession } from '../core/session.js';

const user = await requireSession();
window.location.replace(user.homePath);
