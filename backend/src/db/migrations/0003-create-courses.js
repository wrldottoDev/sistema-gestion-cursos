// Colección courses con su validador e índices (11 §7.3: RF-018 CA3, RF-031 CA1, RF-039, RNF-019).
import { coursesValidator } from '../../modules/courses/courses.schema.js';
import { ensureCollection } from '../ensure-collection.js';

export async function up(db) {
  await ensureCollection(db, 'courses', coursesValidator);
  const courses = db.collection('courses');
  await courses.createIndex(
    { code: 1 },
    {
      name: 'uniq_course_code', // el código es único solo cuando existe (RN-07)
      unique: true,
      partialFilterExpression: { code: { $type: 'string' } },
    },
  );
  await courses.createIndex(
    { schoolId: 1, status: 1, updatedAt: -1 },
    { name: 'school_status_updated' },
  );
  await courses.createIndex({ status: 1, submittedAt: 1 }, { name: 'review_inbox' });
}
