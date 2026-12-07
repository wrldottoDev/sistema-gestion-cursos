// Agregaciones de solo lectura sobre courses para los reportes (11 §6.9, RF-042, RF-043).
const TIME_ZONE = 'America/Costa_Rica';

export function createReportsRepository(db) {
  const courses = db.collection('courses');

  return {
    /**
     * Cantidad de cursos por escuela y estado (RF-042 CA1).
     * @param {{ schoolId?: import('mongodb').ObjectId }} scopeFilter {} global; { schoolId } limita a una escuela.
     * @returns {Promise<{ schoolId: import('mongodb').ObjectId, schoolName?: string, status: string, count: number }[]>}
     */
    productionBySchoolAndStatus(scopeFilter) {
      return courses
        .aggregate([
          { $match: scopeFilter },
          {
            $group: {
              _id: { schoolId: '$schoolId', status: '$status' },
              count: { $sum: 1 },
            },
          },
          {
            $lookup: {
              from: 'schools',
              localField: '_id.schoolId',
              foreignField: '_id',
              as: 'school',
            },
          },
          {
            $project: {
              _id: 0,
              schoolId: '$_id.schoolId',
              status: '$_id.status',
              count: 1,
              schoolName: { $first: '$school.name' },
            },
          },
        ])
        .toArray();
    },

    /**
     * Cursos cuya fecha de auditoría cae en [from, to), agrupados por año y mes de Costa Rica (RF-043).
     * No filtra por estado: los Inactivos siguen contando donde se crearon o aprobaron (CA4).
     * @param {'createdAt' | 'approvedAt' | 'deactivatedAt'} dateField
     * @param {{ from: Date, to: Date }} range Fin exclusivo.
     * @returns {Promise<{ year: number, month: number, count: number }[]>}
     */
    countByMonth(dateField, { from, to }) {
      return courses
        .aggregate([
          { $match: { [dateField]: { $gte: from, $lt: to } } },
          {
            $project: {
              parts: {
                $dateToParts: { date: `$${dateField}`, timezone: TIME_ZONE },
              },
            },
          },
          {
            $group: {
              _id: { year: '$parts.year', month: '$parts.month' },
              count: { $sum: 1 },
            },
          },
          {
            $project: {
              _id: 0,
              year: '$_id.year',
              month: '$_id.month',
              count: 1,
            },
          },
        ])
        .toArray();
    },
  };
}
