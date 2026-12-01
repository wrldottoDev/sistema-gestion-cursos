// R-01 · Bandeja de revisión: cursos En desarrollo de todas las escuelas, del más antiguo al más reciente (RF-031).
import { requireSession } from '../core/session.js';
import { COURSE_SUBMITTED_EVENT } from '../core/shell.js';
import { startCourseList } from '../features/courses/course-list.js';
import { listReviewInbox } from '../features/review/review.api.js';

await requireSession({ permission: 'courses:review' });
await startCourseList({
  fetchPage: listReviewInbox,
  countKey: 'review.inbox.count',
  defaultSort: '', // RF-031 CA1: el orden lo fija el servidor
  dateField: 'submittedAt',
  primaryLink: 'review',
  refreshOn: COURSE_SUBMITTED_EVENT, // RF-037: el curso recién enviado aparece sin recargar
});
