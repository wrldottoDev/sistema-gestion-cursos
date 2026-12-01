// Capa de presentación de reportes (RF-042, RF-043): lee la query y serializa sin exponer _id (NODE-05).
import { parseOptionalObjectId } from '../../lib/http-input.js';

export function toProductionResponse(report) {
  return {
    generatedAt: report.generatedAt,
    schoolId: report.schoolId?.toString() ?? null,
    schools: report.schools.map((school) => ({
      schoolId: school.schoolId.toString(),
      schoolName: school.schoolName,
      counts: school.counts,
      total: school.total,
    })),
    totals: report.totals,
  };
}

export function createReportsController(reportsService) {
  return {
    async production(req, res) {
      const filters = {
        schoolId: parseOptionalObjectId(req.query.schoolId, 'schoolId'),
        degreeProgramId: parseOptionalObjectId(req.query.degreeProgramId, 'degreeProgramId'), // PV-10
      };
      const report = await reportsService.production(filters, req.user);
      res.json({ data: toProductionResponse(report) });
    },

    async history(req, res) {
      const { from, to } = req.query;
      res.json({ data: await reportsService.history({ from, to }) });
    },

    async comparison(req, res) {
      const { month, years } = req.query;
      res.json({ data: await reportsService.comparison({ month, years }) });
    },
  };
}
