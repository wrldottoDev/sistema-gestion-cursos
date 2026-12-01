// C-02 · Cursos de la escuela del Director, con acceso a crear y a continuar borradores (RF-009, RF-039, RF-041).
import { requireSession } from '../core/session.js';
import { startCourseList } from '../features/courses/course-list.js';
import { listCourses } from '../features/courses/courses.api.js';

await requireSession({ permission: 'courses:create' });
// El servidor limita el listado a la escuela del Director (RF-009); aquí no se envía schoolId.
await startCourseList({ fetchPage: listCourses });
