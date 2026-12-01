import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { ROLES } from '../../../../shared/domain/constants.js';
import { createReportsService } from '../../../src/modules/reports/reports.service.js';

const NOW = new Date('2026-11-30T18:00:00.000Z');

/** Repositorio doble: registra los argumentos y devuelve las filas indicadas. */
function fakeRepository({ production = [], byField = {} } = {}) {
  const calls = { production: [], countByMonth: [] };
  return {
    calls,
    async productionBySchoolAndStatus(scope) {
      calls.production.push(scope);
      return production;
    },
    async countByMonth(field, range) {
      calls.countByMonth.push({ field, range });
      return byField[field] ?? [];
    },
  };
}

const serviceWith = (repository) =>
  createReportsService({ reportsRepository: repository, now: () => NOW });
const rector = { role: ROLES.RECTOR, schoolId: null };

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return { status: error.status, code: error.code, errors: error.errors };
  }
  return assert.fail('se esperaba un error');
}

describe('RF-042 production report service', () => {
  const schoolA = new ObjectId();
  const schoolB = new ObjectId();
  const rows = [
    { schoolId: schoolB, schoolName: 'Sistemas', status: 'draft', count: 2 },
    {
      schoolId: schoolA,
      schoolName: 'Ciberseguridad',
      status: 'approved',
      count: 3,
    },
    {
      schoolId: schoolA,
      schoolName: 'Ciberseguridad',
      status: 'inactive',
      count: 1,
    },
  ];

  it('CA1 groups by school with every status and institutional totals', async () => {
    const report = await serviceWith(fakeRepository({ production: rows })).production({}, rector);
    assert.equal(report.generatedAt, NOW);
    assert.equal(report.schoolId, null);
    assert.deepEqual(
      report.schools.map(({ schoolName, counts, total }) => ({
        schoolName,
        counts,
        total,
      })),
      [
        {
          schoolName: 'Ciberseguridad',
          counts: {
            draft: 0,
            in_development: 0,
            approved: 3,
            in_production: 0,
            inactive: 1,
          },
          total: 4,
        },
        {
          schoolName: 'Sistemas',
          counts: {
            draft: 2,
            in_development: 0,
            approved: 0,
            in_production: 0,
            inactive: 0,
          },
          total: 2,
        },
      ],
    );
    assert.deepEqual(report.totals, {
      counts: {
        draft: 2,
        in_development: 0,
        approved: 3,
        in_production: 0,
        inactive: 1,
      },
      total: 6,
    });
  });

  it('CA1 answers zeros when there are no courses', async () => {
    const report = await serviceWith(fakeRepository()).production({}, rector);
    assert.deepEqual(report.schools, []);
    assert.equal(report.totals.total, 0);
    assert.equal(report.totals.counts.in_production, 0);
  });

  it('CA2 applies the school filter for global roles and ignores degreeProgramId (PV-10)', async () => {
    const repository = fakeRepository();
    const report = await serviceWith(repository).production(
      { schoolId: schoolA, degreeProgramId: new ObjectId() },
      rector,
    );
    assert.deepEqual(repository.calls.production, [{ schoolId: schoolA }]);
    assert.equal(report.schoolId, schoolA);
  });

  it('CA3 forces the school of a director whatever the query asks', async () => {
    const repository = fakeRepository();
    const director = { role: ROLES.SCHOOL_DIRECTOR, schoolId: schoolB };
    await serviceWith(repository).production({ schoolId: schoolA }, director);
    await serviceWith(repository).production({}, director);
    assert.deepEqual(repository.calls.production, [{ schoolId: schoolB }, { schoolId: schoolB }]);
  });

  it('CA3 never widens the scope of a director without school', async () => {
    const repository = fakeRepository();
    const director = { role: ROLES.SCHOOL_DIRECTOR, schoolId: null };
    await serviceWith(repository).production({ schoolId: schoolA }, director);
    assert.deepEqual(repository.calls.production, [{ schoolId: null }]);
  });
});

describe('RF-043 history report service', () => {
  it('CA1 reads the range as Costa Rica days with an exclusive end', async () => {
    const repository = fakeRepository();
    await serviceWith(repository).history({
      from: '2026-01-01',
      to: '2026-01-31',
    });
    assert.deepEqual(
      repository.calls.countByMonth.map(({ field }) => field),
      ['createdAt', 'approvedAt', 'deactivatedAt'],
    );
    assert.deepEqual(repository.calls.countByMonth[0].range, {
      from: new Date('2026-01-01T06:00:00.000Z'),
      to: new Date('2026-02-01T06:00:00.000Z'),
    });
  });

  it('CA1 fills every month of the range, including the ones without courses', async () => {
    const repository = fakeRepository({
      byField: {
        createdAt: [
          { year: 2025, month: 12, count: 2 },
          { year: 2026, month: 2, count: 5 },
        ],
        approvedAt: [{ year: 2026, month: 2, count: 1 }],
      },
    });
    const report = await serviceWith(repository).history({
      from: '2025-12-15',
      to: '2026-02-01',
    });
    assert.deepEqual(report.totals, {
      created: 7,
      approved: 1,
      deactivated: 0,
    });
    assert.deepEqual(report.months, [
      { year: 2025, month: 12, created: 2, approved: 0, deactivated: 0 },
      { year: 2026, month: 1, created: 0, approved: 0, deactivated: 0 },
      { year: 2026, month: 2, created: 5, approved: 1, deactivated: 0 },
    ]);
    assert.equal(report.from, '2025-12-15');
    assert.equal(report.to, '2026-02-01');
  });

  it('CA1 accepts a single day (from equal to to)', async () => {
    const report = await serviceWith(fakeRepository()).history({
      from: '2026-03-10',
      to: '2026-03-10',
    });
    assert.deepEqual(report.months, [
      { year: 2026, month: 3, created: 0, approved: 0, deactivated: 0 },
    ]);
  });

  it('CA3 rejects from after to with 422 and does not query', async () => {
    const repository = fakeRepository();
    const error = await rejection(
      serviceWith(repository).history({ from: '2026-10-31', to: '2026-01-01' }),
    );
    assert.deepEqual(error, {
      status: 422,
      code: 'validation_failed',
      errors: [{ field: 'from', code: 'date_range_invalid' }],
    });
    assert.equal(repository.calls.countByMonth.length, 0);
  });

  const invalidDays = [
    [undefined, 'required'],
    ['', 'required'],
    ['2026-1-1', 'invalid_format'],
    ['01/01/2026', 'invalid_format'],
    ['2026-02-30', 'invalid_format'],
    ['2026-13-01', 'invalid_format'],
    [['2026-01-01', '2026-01-02'], 'invalid_format'],
    ['1999-12-31', 'out_of_range'],
    ['2101-01-01', 'out_of_range'],
  ];
  for (const [value, code] of invalidDays) {
    it(`CA3 answers 400 ${code} for from=${JSON.stringify(value)}`, async () => {
      const error = await rejection(
        serviceWith(fakeRepository()).history({
          from: value,
          to: '2026-12-31',
        }),
      );
      assert.equal(error.status, 400);
      assert.equal(error.code, 'invalid_parameter');
      assert.equal(error.errors[0].field, 'from');
      assert.equal(error.errors[0].code, code);
    });
  }

  it('CA3 names the to field when it is the invalid one', async () => {
    const error = await rejection(serviceWith(fakeRepository()).history({ from: '2026-01-01' }));
    assert.deepEqual(error.errors, [{ field: 'to', code: 'required' }]);
  });

  it('accepts the limits of the year range and leap days', async () => {
    const service = serviceWith(fakeRepository());
    await service.history({ from: '2000-01-01', to: '2000-01-01' });
    await service.history({ from: '2100-12-31', to: '2100-12-31' });
    await service.history({ from: '2028-02-29', to: '2028-02-29' });
  });
});

describe('RF-043 comparison report service', () => {
  it('CA2 compares the same month of two years with the difference', async () => {
    const repository = fakeRepository();
    let call = 0;
    repository.countByMonth = async (field, range) => {
      repository.calls.countByMonth.push({ field, range });
      call += 1;
      return [{ year: range.from.getUTCFullYear(), month: 10, count: call }];
    };
    const report = await serviceWith(repository).comparison({
      month: '10',
      years: '2025,2026',
    });
    assert.equal(report.month, 10);
    assert.deepEqual(
      report.periods.map(({ year }) => year),
      [2025, 2026],
    );
    for (const event of ['created', 'approved', 'deactivated']) {
      assert.equal(report.difference[event], report.periods[1][event] - report.periods[0][event]);
    }
    const ranges = repository.calls.countByMonth.map(({ range }) => range);
    assert.ok(
      ranges.some(
        ({ from, to }) =>
          from.toISOString() === '2025-10-01T06:00:00.000Z' &&
          to.toISOString() === '2025-11-01T06:00:00.000Z',
      ),
    );
  });

  it('CA2 December ends on January first of the next year', async () => {
    const repository = fakeRepository();
    await serviceWith(repository).comparison({
      month: '12',
      years: '2026,2025',
    });
    assert.deepEqual(repository.calls.countByMonth[0].range, {
      from: new Date('2026-12-01T06:00:00.000Z'),
      to: new Date('2027-01-01T06:00:00.000Z'),
    });
  });

  const invalidQueries = [
    [{ years: '2025,2026' }, 'month', 'required'],
    [{ month: '0', years: '2025,2026' }, 'month', 'out_of_range'],
    [{ month: '13', years: '2025,2026' }, 'month', 'out_of_range'],
    [{ month: 'oct', years: '2025,2026' }, 'month', 'not_integer'],
    [{ month: '1.5', years: '2025,2026' }, 'month', 'not_integer'],
    [{ month: '10' }, 'years', 'required'],
    [{ month: '10', years: '2025' }, 'years', 'invalid_format'],
    [{ month: '10', years: '2024,2025,2026' }, 'years', 'invalid_format'],
    [{ month: '10', years: '25,26' }, 'years', 'invalid_format'],
    [{ month: '10', years: ['2025', '2026'] }, 'years', 'invalid_format'],
    [{ month: '10', years: '2025,2025' }, 'years', 'duplicate_value'],
    [{ month: '10', years: '1999,2026' }, 'years', 'out_of_range'],
    [{ month: '10', years: '2026,2101' }, 'years', 'out_of_range'],
  ];
  for (const [query, field, code] of invalidQueries) {
    it(`CA2 answers 400 ${field}:${code} for ${JSON.stringify(query)}`, async () => {
      const error = await rejection(serviceWith(fakeRepository()).comparison(query));
      assert.equal(error.status, 400);
      assert.equal(error.code, 'invalid_parameter');
      assert.equal(error.errors[0].field, field);
      assert.equal(error.errors[0].code, code);
    });
  }

  it('CA2 accepts months 1 and 12 and the limits of the year range', async () => {
    const service = serviceWith(fakeRepository());
    assert.equal((await service.comparison({ month: '1', years: '2000,2100' })).month, 1);
    assert.equal((await service.comparison({ month: '12', years: '2100,2000' })).month, 12);
  });
});
