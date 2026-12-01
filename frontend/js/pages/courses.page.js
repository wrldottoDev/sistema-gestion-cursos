// C-01, C-03, C-04, C-07 · Listado global de cursos con búsqueda, filtros y desactivación (RF-035, RF-039, RF-041).
import { requireSession } from '../core/session.js';
import { startCourseList } from '../features/courses/course-list.js';
import { listCourses } from '../features/courses/courses.api.js';

await requireSession({ permission: 'courses:read' });
await startCourseList({ fetchPage: listCourses });
