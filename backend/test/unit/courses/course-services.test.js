import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { AppError } from '../../../src/lib/errors.js';
import { createCourseAccess } from '../../../src/modules/courses/course-access.js';
import { createCourseAiService } from '../../../src/modules/courses/course-ai.service.js';
import { sanitizeFileName } from '../../../src/modules/courses/course-attachments.service.js';
import { fromDateOnly, toDateOnly } from '../../../src/modules/courses/course-mapping.js';
import { createCourseWorkflowService } from '../../../src/modules/courses/course-workflow.service.js';
import { toCourseResponse } from '../../../src/modules/courses/courses.controller.js';
import { createCoursesService } from '../../../src/modules/courses/courses.service.js';

const schoolId = new ObjectId();
const director = { id: new ObjectId(), role: 'school_director', schoolId };
const curriculum = { id: new ObjectId(), role: 'curriculum_development', schoolId: null };
const NOW = new Date('2026-11-20T15:00:00.000Z');

function buildCourse(overrides = {}) {
  return {
    _id: new ObjectId(),
    schoolId,
    code: 'SOFT-101',
    codeRequested: false,
    codeValidated: true,
    name: 'Programación web',
    status: 'in_development',
    longDescription: 'Descripción larga actual.',
    shortDescription: 'Descripción corta actual.',
    learningMethodologyId: new ObjectId(),
    keywords: [],
    attachments: [],
    statusHistory: [],
    codeHistory: [],
    createdBy: director.id,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** Repositorio doble: guarda un curso en memoria y registra las escrituras. */
function createRepositoryDouble(course, overrides = {}) {
  const calls = [];
  const repository = {
    calls,
    findOne: async (filter) => {
      const inScope = !filter.schoolId || filter.schoolId.equals(course.schoolId);
      return filter._id.equals(course._id) && inScope ? course : null;
    },
    findOtherByCode: async () => null,
    transition: async (id, change) => {
      calls.push(['transition', change]);
      return { ...course, status: change.to, ...change.set };
    },
    update: async (filter, change) => {
      calls.push(['update', change]);
      return { ...course, ...change.set };
    },
    findHighestCodeNumber: async () => null,
    ...overrides,
  };
  return repository;
}

function createWorkflow(course, { repository = {}, catalogs = {}, notifications = {} } = {}) {
  const coursesRepository = createRepositoryDouble(course, repository);
  const notified = [];
  const logged = [];
  const service = createCourseWorkflowService({
    coursesRepository,
    access: createCourseAccess({
      coursesRepository,
      usersService: { findFullNamesByIds: async () => new Map() },
    }),
    catalogs: {
      findSchoolById: async () => ({ _id: schoolId, code: 'SOFT', name: 'Software' }),
      isNoneCertification: async () => true,
      ...catalogs,
    },
    notifications: {
      courseSubmitted: async (data) => notified.push(['submitted', data]),
      courseApproved: async (data) => notified.push(['approved', data]),
      ...notifications,
    },
    logger: { error: (msg, fields) => logged.push({ msg, fields }) },
    clock: () => NOW,
  });
  return { service, coursesRepository, notified, logged };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('RF-033 course approval (service)', () => {
  it('CA1 approves atomically with the status and validated code in the filter', async () => {
    const course = buildCourse();
    const { service, coursesRepository, notified } = createWorkflow(course);
    const approved = await service.approve(course._id, curriculum);
    assert.equal(approved.status, 'approved');
    const [, change] = coursesRepository.calls[0];
    assert.deepEqual(
      { from: change.from, to: change.to, extraFilter: change.extraFilter, set: change.set },
      {
        from: 'in_development',
        to: 'approved',
        extraFilter: { codeValidated: true },
        set: { approvedAt: NOW, approvedBy: curriculum.id },
      },
    );
    await settle();
    assert.deepEqual(
      notified.map(([event, data]) => [event, data.schoolName]),
      [['approved', 'Software']],
    );
  });

  it('RN-10 rejects a course without a validated code', async () => {
    const course = buildCourse({ codeValidated: false });
    const { service, coursesRepository } = createWorkflow(course);
    await assert.rejects(service.approve(course._id, curriculum), { code: 'code_not_validated' });
    assert.deepEqual(coursesRepository.calls, []);
  });

  it('CA3 leaves the course untouched and sends nothing when persistence fails (RNF-025)', async () => {
    const course = buildCourse();
    const { service, notified } = createWorkflow(course, {
      repository: {
        transition: async () => {
          throw new Error('fallo simulado de MongoDB');
        },
      },
    });
    await assert.rejects(service.approve(course._id, curriculum), /fallo simulado/);
    await settle();
    assert.deepEqual(notified, []);
    assert.equal(course.status, 'in_development');
  });

  it('answers 409 when another user changed the status first', async () => {
    const course = buildCourse();
    const { service } = createWorkflow(course, { repository: { transition: async () => null } });
    await assert.rejects(service.approve(course._id, curriculum), {
      status: 409,
      code: 'invalid_transition',
    });
  });

  it('RNF-024 a failing notification is logged and does not change the answer', async () => {
    const course = buildCourse();
    const { service, logged } = createWorkflow(course, {
      catalogs: { findSchoolById: async () => Promise.reject(new Error('sin catálogo')) },
    });
    const approved = await service.approve(course._id, curriculum);
    assert.equal(approved.status, 'approved');
    await settle();
    assert.equal(logged[0].msg, 'notification_failed');
  });
});

describe('RF-032 course code (service)', () => {
  it('CA1 validates the same code without a history entry', async () => {
    const course = buildCourse({ codeValidated: false });
    const { service, coursesRepository } = createWorkflow(course);
    const updated = await service.setCode(course._id, { code: 'SOFT-101' }, curriculum);
    assert.equal(updated.codeValidated, true);
    assert.equal(coursesRepository.calls[0][1].push, undefined);
  });

  it('CA2 records who corrected the code and when', async () => {
    const course = buildCourse({ codeValidated: false });
    const { service, coursesRepository } = createWorkflow(course);
    await service.setCode(course._id, { code: 'SOFT-202' }, curriculum);
    const [, change] = coursesRepository.calls[0];
    assert.deepEqual(change.push, {
      codeHistory: { from: 'SOFT-101', to: 'SOFT-202', by: curriculum.id, at: NOW },
    });
    assert.equal(change.set.searchText, 'soft-202 programacion web');
  });

  it('CA3 proposes 101 for the first code of a school and the next free number afterwards', async () => {
    const course = buildCourse({ code: undefined, codeRequested: true });
    const first = createWorkflow(course);
    assert.deepEqual(await first.service.generateCode(course._id, curriculum), {
      code: 'SOFT-101',
    });
    assert.deepEqual(first.coursesRepository.calls, []); // no persiste (PV-08)
    const next = createWorkflow(course, { repository: { findHighestCodeNumber: async () => 101 } });
    assert.deepEqual(await next.service.generateCode(course._id, curriculum), { code: 'SOFT-102' });
  });
});

describe('RF-028, RF-029 Gemini assistance (service)', () => {
  function createAi(course, generateText, catalogs = {}) {
    const coursesRepository = createRepositoryDouble(course);
    const requests = [];
    const service = createCourseAiService({
      access: createCourseAccess({ coursesRepository, usersService: {} }),
      catalogs: { findItemById: async () => null, ...catalogs },
      gemini: {
        generateText: async (request) => {
          requests.push(request);
          return generateText(request);
        },
      },
    });
    const suggest = (field) =>
      service.suggest({ field, courseId: course._id.toString() }, director);
    return { suggest, requests, coursesRepository };
  }

  it('RF-028 CA1 sends only the course name and its texts, with a separate system instruction', async () => {
    const course = buildCourse();
    const { suggest, requests } = createAi(course, async () => '  Propuesta de Gemini.  ');
    const result = await suggest('longDescription');
    assert.deepEqual(result, {
      field: 'longDescription',
      suggestion: 'Propuesta de Gemini.',
      length: 20,
      limit: null,
    });
    const [{ systemInstruction, prompt }] = requests;
    assert.match(systemInstruction, /Descripción larga/);
    assert.match(systemInstruction, /español/);
    assert.equal(
      prompt,
      'Nombre del curso: <<<Programación web>>>\nTexto actual del campo: <<<Descripción larga actual.>>>',
    );
    // SEC-18: ni identificadores internos ni datos del usuario.
    for (const id of [course._id, course.schoolId, director.id]) {
      assert.ok(!prompt.includes(id.toString()) && !systemInstruction.includes(id.toString()));
    }
  });

  it('RF-029 CA1 states the limit and CA2 returns a longer proposal without trimming it', async () => {
    const tooLong = 'x'.repeat(300);
    const { suggest, requests } = createAi(buildCourse(), async () => tooLong);
    const result = await suggest('shortDescription');
    assert.deepEqual(result, {
      field: 'shortDescription',
      suggestion: tooLong,
      length: 300,
      limit: 250,
    });
    assert.match(requests[0].systemInstruction, /250 caracteres/);
    assert.match(
      requests[0].prompt,
      /Descripción larga del curso: <<<Descripción larga actual.>>>/,
    );
    assert.equal((await suggest('metaDescription')).limit, 155);
  });

  it('PV-11 uses the selected catalog methodology as the current text', async () => {
    const { suggest, requests } = createAi(buildCourse(), async () => 'Propuesta', {
      findItemById: async (catalogKey) =>
        catalogKey === 'learning-methodologies'
          ? { name: 'Aula invertida', description: 'Teoría en casa.' }
          : null,
    });
    const result = await suggest('learningMethodology');
    assert.equal(result.limit, null);
    assert.match(requests[0].prompt, /<<<Aula invertida: Teoría en casa.>>>/);
  });

  it('RN-22 rejects competency and any other field before calling Gemini', async () => {
    const { suggest, requests } = createAi(buildCourse(), async () => 'x');
    for (const field of ['competency', 'name', undefined, { $ne: null }]) {
      await assert.rejects(suggest(field), (error) => {
        assert.equal(error.status, 422);
        assert.equal(error.errors[0].code, 'field_not_allowed');
        return true;
      });
    }
    assert.deepEqual(requests, []);
  });

  it('RNF-023 passes 502, 503 and 504 through and persists nothing', async () => {
    const failures = [
      [502, 'ai_unavailable'],
      [504, 'ai_timeout'],
      [503, 'integration_not_configured'],
    ];
    for (const [status, code] of failures) {
      const { suggest, coursesRepository } = createAi(buildCourse(), async () => {
        throw new AppError(status, code);
      });
      await assert.rejects(suggest('longDescription'), { status, code });
      assert.deepEqual(coursesRepository.calls, []);
    }
    const empty = createAi(buildCourse(), async () => '   ');
    await assert.rejects(empty.suggest('longDescription'), { status: 502, code: 'ai_unavailable' });
  });

  it('RN-06 answers 404 for a course of another school', async () => {
    const { suggest, requests } = createAi(
      buildCourse({ schoolId: new ObjectId() }),
      async () => 'x',
    );
    await assert.rejects(suggest('longDescription'), { status: 404, code: 'not_found' });
    assert.deepEqual(requests, []);
  });
});

describe('course module helpers', () => {
  it('RN-28 sanitizes the original file name', () => {
    assert.equal(sanitizeFileName('programa.pdf'), 'programa.pdf');
    assert.equal(sanitizeFileName('../../etc/passwd.pdf'), 'passwd.pdf');
    assert.equal(sanitizeFileName('C:\\temp\\plan "final"?.docx'), 'plan final.docx');
    assert.equal(sanitizeFileName('salto\r\nde línea.pdf'), 'saltode línea.pdf');
    assert.equal(sanitizeFileName(Buffer.from('diseño.pdf').toString('latin1')), 'diseño.pdf');
    assert.equal(sanitizeFileName('...'), 'adjunto');
    assert.equal(sanitizeFileName(`${'a'.repeat(300)}.pdf`).length, 255);
  });

  it('API-08 stores dates without time as Costa Rica midnight and reads them back', () => {
    assert.equal(fromDateOnly('2027-01-10').toISOString(), '2027-01-10T06:00:00.000Z');
    assert.equal(toDateOnly(fromDateOnly('2027-12-31')), '2027-12-31');
    assert.equal(toDateOnly(null), null);
  });

  it('API-20 and RNF-014 serialize every known field and no personal data', () => {
    const response = toCourseResponse({
      ...buildCourse(),
      searchText: 'x',
      createdByName: 'Ana Mora',
    });
    assert.equal(response.searchText, undefined);
    assert.equal(response._id, undefined);
    assert.equal(response.createdByName, 'Ana Mora');
    assert.equal(response.totalHours, null);
    assert.equal(response.ecommerce, null);
    assert.equal(response.sfiaAreaId, null);
    assert.equal(typeof response.learningMethodologyId, 'string');
    assert.equal(
      toCourseResponse(buildCourse({ classHours: 30, extraClassHours: 15 })).totalHours,
      45,
    );
  });

  it('DB-12 counts usage only for reference fields the course has', async () => {
    const counted = [];
    const service = createCoursesService({
      coursesRepository: {
        countByReference: async (field) => counted.push(field),
        countByCreator: async () => 2,
      },
      access: {},
      catalogs: {},
    });
    assert.equal(await service.countCoursesUsing('topicId', new ObjectId()), 1);
    assert.equal(await service.countCoursesUsing('degreeProgramId', new ObjectId()), 0);
    assert.equal(await service.countCoursesUsing('$where', new ObjectId()), 0);
    assert.deepEqual(counted, ['topicId']);
    assert.equal(await service.countCoursesCreatedBy(new ObjectId()), 2);
  });
});
